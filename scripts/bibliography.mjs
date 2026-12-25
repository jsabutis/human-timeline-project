// Writes data/bibliography.json: one citation (CSL-JSON, without "id") for every source address in
// data/events, data/peoples and data/routes, so that builds need no network. A DOI gets its details
// from Crossref, or from DataCite when Crossref has no record, or from doi.org for the other
// registries (Japan's JaLC). A web page gets a record from the
// title we already hold. Only DOIs the file lacks are fetched; --fresh fetches them all again.
// Run "npm run bibliography" after adding or changing a source.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildEvents, readEvents } from './events.mjs'
import { readPeoples } from './peoples.mjs'
import { readRoutes } from './routes.mjs'
import { decode, get } from './source.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const OUT = path.join(ROOT, 'data/bibliography.json')
const CACHE = path.join(ROOT, '.cache/bibliography')

export const doiOf = (url) => {
  const doi = /^https?:\/\/(?:dx\.)?doi\.org\/(10\.[^#?]+)/.exec(url)?.[1]
  return doi && decodeURIComponent(doi)
}

/** Every cited address, with the title we hold and the entries that cite it. */
export function cited() {
  const out = new Map()
  // Ranking needs these citation details, so read the entries with ranking off.
  for (const [kind, entries] of [['events', readEvents(undefined, { rank: false })], ['peoples', readPeoples(undefined, { rank: false })], ['routes', readRoutes(undefined, { rank: false })]]) {
    for (const e of entries) {
      for (const s of e.sources ?? []) {
        if (!out.has(s.url)) out.set(s.url, { title: s.title, entries: [] })
        out.get(s.url).entries.push({ kind, id: e.id })
      }
    }
  }
  return out
}

/** Titles arrive with tags and entities in them. */
const clean = (s) => decode(decode(String(s ?? '')).replace(/<\/?(title|p|br|sec)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, ''))
  .replace(/\s+/g, ' ').trim()
const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)))
const person = (family, given, literal) => family ? tidy({ family: clean(family), given: clean(given) }) : { literal: clean(literal) }
const dated = (parts) => {
  const kept = (parts ?? []).filter(Number.isInteger)
  return kept.length ? { 'date-parts': [kept] } : undefined
}

const TYPES = { 'journal-article': 'article-journal', 'book-chapter': 'chapter', book: 'book', monograph: 'book', 'edited-book': 'book', 'reference-book': 'book', 'reference-entry': 'entry', 'proceedings-article': 'paper-conference', 'posted-content': 'article', report: 'report', dataset: 'dataset', dissertation: 'thesis' }

const fromCrossref = (w, doi, url) => tidy({
  type: TYPES[w.type] ?? 'article',
  title: clean(w.title?.[0]),
  author: (w.author ?? []).map((a) => person(a.family, a.given, a.name)).filter((a) => a.family || a.literal),
  issued: dated(w.issued?.['date-parts']?.[0]),
  'container-title': clean(w['container-title']?.[0]),
  volume: w.volume,
  issue: w.issue ?? w['journal-issue']?.issue,
  page: w.page ?? w['article-number'],
  publisher: clean(w.publisher),
  DOI: doi,
  URL: url,
})

function fromDataCite(a, doi, url) {
  const box = a.container ?? {}
  return tidy({
    type: a.types?.citeproc ?? 'dataset',
    title: clean(a.titles?.[0]?.title),
    author: (a.creators ?? []).map((c) => person(c.familyName, c.givenName, c.name)).filter((c) => c.family || c.literal),
    issued: dated([Number(a.publicationYear) || undefined]),
    'container-title': clean(box.title),
    volume: box.volume,
    issue: box.issue,
    page: box.firstPage && [box.firstPage, box.lastPage].filter(Boolean).join('-'),
    publisher: clean(a.publisher?.name ?? a.publisher),
    DOI: doi,
    URL: url,
  })
}

/** Asks doi.org for the registry's own citation record. */
async function negotiate(doi) {
  const res = await fetch(`https://doi.org/${encodeURI(doi)}`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; source-check/1.0)', Accept: 'application/vnd.citationstyles.csl+json' }, signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`${res.status} from doi.org`)
  return res.json()
}

const fromCsl = (w, doi, url) => tidy({
  type: w.type ?? (w['container-title'] ? 'article-journal' : 'document'),
  title: clean(w.title),
  // A name that was not split into two parts stays whole.
  author: (w.author ?? []).map((a) => person(a.family, a.given, a.literal ?? a.name ?? a.given)).filter((a) => a.family || a.literal),
  issued: dated(w.issued?.['date-parts']?.[0]?.map(Number)),
  'container-title': clean(w['container-title']),
  volume: w.volume,
  issue: w.issue,
  page: w.page,
  publisher: clean(w.publisher),
  DOI: doi,
  URL: url,
})

const pause = () => new Promise((r) => setTimeout(r, 400))

/** The raw reply is kept in .cache/bibliography. */
export async function record(doi, url, fresh) {
  fs.mkdirSync(CACHE, { recursive: true })
  const file = path.join(CACHE, `${createHash('sha256').update(doi).digest('hex').slice(0, 24)}.json`)
  let reply
  if (!fresh && fs.existsSync(file)) reply = JSON.parse(fs.readFileSync(file, 'utf8'))
  else {
    await pause()
    try {
      reply = { from: 'crossref', body: await get(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, 'json') }
    } catch (e) {
      if (!e.message.startsWith('404 ')) throw e
      await pause()
      try {
        reply = { from: 'datacite', body: await get(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`, 'json') }
      } catch (other) {
        if (!other.message.startsWith('404 ')) throw other
        await pause()
        reply = { from: 'doi.org', body: await negotiate(doi) }
      }
    }
    fs.writeFileSync(file, JSON.stringify(reply))
  }
  const item = reply.from === 'crossref' ? fromCrossref(reply.body.message, doi, url)
    : reply.from === 'datacite' ? fromDataCite(reply.body.data.attributes, doi, url)
    : fromCsl(reply.body, doi, url)
  if (!item.title) throw new Error(`the ${reply.from} record has no title`)
  return item
}

/** "Nature: Narrative cave art (2024)" is the page, the site and the year. */
function webPage(title, url, splitTitle) {
  const { site, page } = splitTitle(title)
  const [, name = site, year] = /^(.*), (\d{4})$/.exec(site) ?? []
  const wiki = /^https:\/\/([a-z-]+\.)?wikipedia\.org\//.test(url)
  return tidy({ type: wiki ? 'entry-encyclopedia' : 'webpage', title: clean(page), issued: year && dated([Number(year)]), 'container-title': clean(name), URL: url })
}

if (process.argv[1] === import.meta.filename) {
  const fresh = process.argv.includes('--fresh')
  // events.ts reads the generated events.json, so write it before loading splitTitle.
  buildEvents({ rank: false })
  const { splitTitle } = await import(pathToFileURL(path.join(ROOT, 'src/data/events.ts')).href)
  fs.mkdirSync(CACHE, { recursive: true })
  const before = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : ''
  const held = before ? JSON.parse(before) : {}
  const sources = cited()
  const out = {}
  const failed = []
  let fetched = 0
  for (const url of [...sources.keys()].sort()) {
    const doi = doiOf(url)
    if (!doi) out[url] = webPage(sources.get(url).title, url, splitTitle)
    else if (!fresh && held[url]) out[url] = held[url]
    else {
      try { out[url] = await record(doi, url, fresh); fetched++ } catch (e) { failed.push(`${url} (${e.message})`) }
    }
  }
  const after = `{\n${Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`
  if (after !== before) fs.writeFileSync(OUT, after)
  const dropped = Object.keys(held).filter((k) => !sources.has(k)).length
  console.log(`${Object.keys(out).length} of ${sources.size} sources in data/bibliography.json: ${fetched} DOIs looked up, ${dropped} dropped, ${after === before ? 'no change' : 'file written'}.`)
  if (failed.length) {
    console.error(`no record for:\n  ${failed.join('\n  ')}`)
    process.exit(1)
  }
}
