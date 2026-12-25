// Finds and reads sources for data/events, so that every quote comes from a page that was opened.
//
//   read <url> [--find "regex"] ...   print a page, or only the passages that match
//   find "words"                      papers in Crossref, Europe PMC and OpenAlex, with DOIs
//   cites <doi>                       later papers that cite one, newest first, to catch newer dating
//   links "Wikipedia title"           what an article cites, papers first
//   unesco "words"                    World Heritage descriptions, from public/map-data
//
// Pages are kept in .cache/sources. A site that refuses a script is reported and left alone.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const CACHE = path.join(ROOT, '.cache/sources')
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; source-check/1.0)', Accept: 'text/html,application/json,*/*' }
const MAX = 1_500_000 // characters kept from one page

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', deg: '°', times: '×', eacute: 'é', uuml: 'ü', ouml: 'ö', aacute: 'á', oacute: 'ó', iacute: 'í', ntilde: 'ñ', ccedil: 'ç' }
export const decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m
})
const strip = (html) => decode(html
  .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<\/?(p|div|li|h\d|br|tr|td|th|section|article|title|sec|abstract)\b[^>]*>/gi, '\n')
  .replace(/<\/?(sup|sub|i|b|em|strong|a|span|italic|bold|xref|u|cite|abbr|mark|small)\b[^>]*>/gi, '')
  .replace(/<[^>]+>/g, ' '))
  .replace(/[^\S\n]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim()

/** One request at a time to each site, with a short wait between. */
const queue = new Map()
export async function get(url, as = 'text') {
  const { host } = new URL(url)
  const turn = (queue.get(host) ?? Promise.resolve()).then(async () => {
    for (let i = 0; ; i++) {
      const res = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(25_000) })
      if (res.status === 429 && i < 4 && /wikipedia|openalex|crossref|datacite|ebi\.ac\.uk/.test(host)) { await new Promise((r) => setTimeout(r, 2500 * (i + 1))); continue }
      if (!res.ok) throw new Error(`${res.status} from ${host}`)
      if (as === 'json') return res.json()
      if (/pdf/.test(res.headers.get('content-type') ?? '')) {
        return { pdf: execFileSync('pdftotext', ['-q', '-', '-'], { input: Buffer.from(await res.arrayBuffer()), maxBuffer: 1 << 28 }).toString('utf8') }
      }
      return res.text()
    }
  })
  queue.set(host, turn.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 250))))
  return turn
}

/** OpenAlex stores an abstract as word positions. */
const abstractOf = (index) => {
  const words = []
  for (const [w, at] of Object.entries(index ?? {})) for (const i of at) words[i] = w
  return words.join(' ')
}

async function readDoi(doi) {
  const enc = encodeURIComponent(doi)
  const [pmc, alex, cross] = await Promise.all([
    get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:%22${enc}%22&format=json&resultType=core`, 'json').catch(() => null),
    get(`https://api.openalex.org/works/doi:${enc}`, 'json').catch(() => null),
    get(`https://api.crossref.org/works/${enc}`, 'json').catch(() => null),
  ])
  const hit = pmc?.resultList?.result?.find((r) => r.doi?.toLowerCase() === doi.toLowerCase())
  const work = cross?.message
  const title = strip(work?.title?.[0] ?? hit?.title ?? alex?.title ?? '')
  if (!title) throw new Error('no record of this DOI')
  const who = work?.author?.map((a) => a.family ?? a.name).filter(Boolean) ?? []
  const head = `${title}\n${who.slice(0, 3).join(', ')}${who.length > 3 ? ' and others' : ''} (${work?.issued?.['date-parts']?.[0]?.[0] ?? alex?.publication_year ?? '?'}), ${strip(work?.['container-title']?.[0] ?? alex?.primary_location?.source?.display_name ?? '')}`
  const parts = [hit?.abstractText, abstractOf(alex?.abstract_inverted_index), work?.abstract].filter(Boolean).map(strip)
  if (hit?.pmcid && hit.isOpenAccess === 'Y') {
    const full = await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/${hit.pmcid}/fullTextXML`).catch(() => '')
    if (full) parts.push(strip(full.replace(/<ref-list[\s\S]*?<\/ref-list>/g, ' ')))
  }
  // The publisher's own page, when it lets a script in.
  if (parts.join('').length < 4000) {
    const page = await get(`https://doi.org/${doi}`).catch(() => '')
    if (page) parts.push(page.pdf ?? strip(page))
  }
  if (!parts.length) throw new Error(`only the title could be read: ${head}`)
  return `${head}\n${parts.join('\n')}`
}

let heritage
function readHeritage(id) {
  heritage ??= {
    text: JSON.parse(fs.readFileSync(path.join(ROOT, 'public/map-data/heritage-text.json'), 'utf8')).text,
    names: new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'public/map-data/heritage.json'), 'utf8')).sites.map((s) => [String(s[0]), s[1]])),
  }
  return id ? [heritage.names.get(id), ...[heritage.text[id] ?? []].flat()].filter((v) => typeof v === 'string').join('\n') : heritage
}

/** The text of a page. Throws when the site refuses or the page is gone. */
export async function readSource(url, { fresh = false } = {}) {
  fs.mkdirSync(CACHE, { recursive: true })
  const file = path.join(CACHE, `${createHash('sha256').update(url).digest('hex').slice(0, 24)}.txt`)
  if (!fresh && fs.existsSync(file)) return fs.readFileSync(file, 'utf8')
  let text
  const doi = /^https?:\/\/(?:dx\.)?doi\.org\/(10\..+)$/.exec(url)?.[1]
  const wiki = /^https:\/\/([a-z-]+)\.wikipedia\.org\/wiki\/([^#?]+)/.exec(url)
  const whc = /^https:\/\/whc\.unesco\.org\/en\/list\/(\d+)\/?$/.exec(url)?.[1]
  if (doi) text = await readDoi(decodeURIComponent(doi))
  else if (wiki) {
    const r = await get(`https://${wiki[1]}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=${wiki[2]}`, 'json')
    const page = Object.values(r.query?.pages ?? {})[0]
    if (!page?.extract) throw new Error('no such Wikipedia article')
    text = `${page.title}\n${page.extract}`
  } else if (whc) {
    text = readHeritage(whc)
    if (!text) throw new Error('not in the World Heritage data')
  } else {
    const page = await get(url)
    text = page.pdf ?? strip(page)
  }
  if (text.length < 200 && !whc) throw new Error('the page came back almost empty')
  text = text.slice(0, MAX)
  fs.writeFileSync(file, text)
  return text
}

/** Same letters whatever the quote marks, dashes, accents spacing or case. */
export const plain = (s) => s.normalize('NFKC').toLowerCase()
  .replace(/[‘’ʼ`´]/g, "'").replace(/[“”«»]/g, '"').replace(/[‐‑‒–—−]/g, '-').replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim()

/** True when every part of the quote is on the page, in order. "..." marks words left out. */
export function quoted(page, says) {
  const hay = plain(page).replace(/ ([,.;:)])/g, '$1')
  let at = 0
  for (const part of says.split(/\s*(?:\.\.\.|…)\s*/).map((p) => plain(p).replace(/ ([,.;:)])/g, '$1')).filter(Boolean)) {
    const i = hay.indexOf(part, at)
    if (i < 0) return false
    at = i + part.length
  }
  return true
}

/** Parts of a quote that begin or end inside a word on the page, as "has sur" does in "has survived". */
export function cutWords(page, says) {
  const hay = plain(page).replace(/ ([,.;:)])/g, '$1')
  const letter = (c) => /\p{L}/u.test(c ?? '')
  return says.split(/\s*(?:\.\.\.|…)\s*/).filter(Boolean).filter((raw) => {
    const part = plain(raw).replace(/ ([,.;:)])/g, '$1')
    let found = false
    for (let i = hay.indexOf(part); i >= 0; i = hay.indexOf(part, i + 1)) {
      found = true
      const starts = letter(part[0]) && letter(hay[i - 1]), ends = letter(part.at(-1)) && letter(hay[i + part.length])
      if (!starts && !ends) return false
    }
    return found
  })
}

function passages(text, pattern, reach = 230, max = 5) {
  const spans = []
  for (const m of text.matchAll(new RegExp(pattern, 'gi'))) {
    const from = Math.max(0, m.index - reach)
    const to = Math.min(text.length, m.index + m[0].length + reach)
    const last = spans.at(-1)
    if (last && from <= last[1]) last[1] = to
    else if (spans.length < max) spans.push([from, to])
    else break
  }
  return spans.map(([a, b]) => `  > ${text.slice(a, Math.min(b, a + 1100)).replace(/\s+/g, ' ').trim()}`)
}

async function read(args) {
  const jobs = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--find') { if (jobs.length) jobs.at(-1).find = args[++i] } else jobs.push({ url: args[i] })
  }
  const pages = await Promise.all(jobs.map((j) => readSource(j.url).catch((e) => e)))
  jobs.forEach((j, i) => {
    const page = pages[i]
    console.log(`\n== ${j.url}`)
    if (page instanceof Error) return console.log(`  NOT READ: ${page.message}`)
    console.log(`  ${page.split('\n').slice(0, /doi\.org/.test(j.url) ? 2 : 1).join(' | ').slice(0, 260)} [${page.length} characters]`)
    if (!j.find) return console.log(page.slice(0, 1800))
    const hits = passages(page, j.find)
    console.log(hits.length ? hits.join('\n') : `  no match for /${j.find}/`)
  })
}

const OPENALEX = 'https://api.openalex.org/works'
const EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search'
const row = (doi, year, title, note) => console.log(`${doi}  ${year}  ${strip(title ?? '').replace(/\s+/g, ' ').slice(0, 130)}  [${note}]`)
const link = (doi) => `https://doi.org/${doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, '').toLowerCase()}`
const fromEpmc = (r) => ({ doi: r.doi && link(r.doi), year: r.pubYear, title: r.title, note: r.isOpenAccess === 'Y' ? 'full text' : 'abstract' })
const fromAlex = (w) => ({ doi: w.doi && link(w.doi), year: w.publication_year, title: w.title, note: `cited ${w.cited_by_count}` })

async function find(q) {
  const enc = encodeURIComponent(q)
  const services = {
    Crossref: get(`https://api.crossref.org/works?query.bibliographic=${enc}&rows=8&select=DOI,title,issued,is-referenced-by-count,abstract`, 'json')
      .then((r) => r.message.items.map((w) => ({ doi: link(w.DOI), year: w.issued?.['date-parts']?.[0]?.[0] ?? '?', title: w.title?.[0], note: `cited ${w['is-referenced-by-count']}, ${w.abstract ? 'abstract' : 'no abstract'}` }))),
    'Europe PMC': get(`${EPMC}?query=${enc}&format=json&pageSize=5&resultType=core`, 'json').then((r) => r.resultList.result.map(fromEpmc)),
    OpenAlex: get(`${OPENALEX}?search=${enc}&per-page=8&select=doi,title,publication_year,cited_by_count`, 'json').then((r) => r.results.map(fromAlex)),
  }
  const answers = await Promise.allSettled(Object.values(services))
  const seen = new Set()
  for (const a of answers) {
    for (const w of a.value ?? []) {
      if (!w.doi || seen.has(w.doi)) continue
      seen.add(w.doi)
      row(w.doi, w.year, w.title, w.note)
    }
  }
  const silent = Object.keys(services).flatMap((name, i) => (answers[i].status === 'rejected' ? [`${name} (${answers[i].reason.message})`] : []))
  if (silent.length) console.log(`did not answer: ${silent.join(', ')}`)
}

async function citingInOpenAlex(doi) {
  const work = await get(`${OPENALEX}/doi:${encodeURIComponent(doi)}?select=id`, 'json')
  const r = await get(`${OPENALEX}?filter=cites:${work.id.split('/').pop()}&sort=publication_date:desc&per-page=25&select=doi,title,publication_year,cited_by_count`, 'json')
  return { total: r.meta.count, list: r.results.map(fromAlex) }
}

async function citingInEpmc(doi) {
  const own = await get(`${EPMC}?query=DOI:%22${encodeURIComponent(doi)}%22&format=json&resultType=lite`, 'json')
  const hit = own.resultList.result.find((r) => r.doi?.toLowerCase() === doi.toLowerCase())
  if (!hit) throw new Error('it has no record of this paper')
  const r = await get(`${EPMC}?query=${encodeURIComponent(`CITES:${hit.id}_${hit.source} sort_date:y`)}&format=json&pageSize=25&resultType=lite`, 'json')
  return { total: r.hitCount, list: r.resultList.result.map(fromEpmc) }
}

async function cites(arg) {
  const doi = link(arg ?? '').slice('https://doi.org/'.length)
  if (!doi.startsWith('10.')) throw new Error('give a DOI, as in: cites 10.1126/science.aap7778')
  const silent = []
  for (const [name, ask] of [['OpenAlex', citingInOpenAlex], ['Europe PMC', citingInEpmc]]) {
    try {
      const { total, list } = await ask(doi)
      console.log(`${total} later papers in ${name}, newest first${total > list.length ? `, showing ${list.length}` : ''}`)
      for (const w of list) row(w.doi ?? '(no DOI)', w.year, w.title, w.note)
      break
    } catch (e) {
      silent.push(`${name} (${e.message})`)
    }
  }
  if (silent.length) console.log(`did not answer: ${silent.join(', ')}`)
  if (silent.length === 2) process.exitCode = 1
}

async function links(title) {
  const base = 'https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1'
  const urls = new Set()
  let more = ''
  for (let i = 0; i < 4; i++) {
    const r = await get(`${base}&prop=extlinks&ellimit=500&titles=${encodeURIComponent(title)}${more}`, 'json')
    for (const l of Object.values(r.query?.pages ?? {})[0]?.extlinks ?? []) urls.add(l['*'] ?? l.url)
    if (!r.continue?.eloffset) break
    more = `&eloffset=${r.continue.eloffset}`
  }
  const skip = /worldcat|books\.google|archive\.org|jstor\.org|web\.archive|search\?|wikidata|wikimedia|viaf|id\.loc|d-nb|isni|britannica|worldhistory\.org|metmuseum|britishmuseum|whc\.unesco|semanticscholar|adsabs|hdl\.handle|geohack|toolforge/
  const all = [...urls].filter((u) => !skip.test(u))
  const doi = all.filter((u) => /doi\.org/.test(u))
  console.log([...doi.slice(0, 40), ...all.filter((u) => !/doi\.org/.test(u)).slice(0, 40)].join('\n') || 'none')
}

function unesco(q) {
  const { text, names } = readHeritage()
  const re = new RegExp(q, 'i')
  const hits = [...names].filter(([, name]) => re.test(name))
  const deep = hits.length ? hits : [...names].filter(([id]) => re.test([text[id] ?? []].flat().join(' ')))
  for (const [id, name] of deep.slice(0, 5)) console.log(`\n== https://whc.unesco.org/en/list/${id}\n  ${name}\n${readHeritage(id).split('\n').slice(1).join(' ').slice(0, 1500)}`)
  if (!deep.length) console.log('none')
}

if (process.argv[1] === import.meta.filename) {
  const [cmd, ...args] = process.argv.slice(2)
  const run = { read, find: (a) => find(a.join(' ')), cites: (a) => cites(a[0]), links: (a) => links(a.join(' ')), unesco: (a) => unesco(a.join(' ')) }[cmd]
  if (!run) { console.error('Use read, find, cites, links or unesco. See the top of scripts/source.mjs.'); process.exit(1) }
  await run(args)
}
