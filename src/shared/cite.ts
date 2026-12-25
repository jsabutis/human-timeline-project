// Citations from CSL-JSON: APA, Chicago (bibliography) and MLA as plain text, and BibTeX, RIS and
// CSL-JSON as files. Pure functions with no DOM or Node calls, so the build and the browser share them.
// An access date is passed in as "YYYY-MM-DD". Without one the text leaves the clause out.

export interface Name { family?: string; given?: string; literal?: string }
export interface Item {
  /** Used as the citation key when given. */
  id?: string
  type: string
  title: string
  author?: Name[]
  issued?: { 'date-parts': number[][] }
  accessed?: { 'date-parts': number[][] }
  'container-title'?: string
  volume?: string
  issue?: string
  page?: string
  publisher?: string
  DOI?: string
  URL?: string
}

export type Style = 'apa' | 'chicago' | 'mla'
export const STYLES: readonly (readonly [Style, string])[] = [['apa', 'APA'], ['chicago', 'Chicago'], ['mla', 'MLA']]

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS_MLA = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.']
const ARTICLES = ['article-journal', 'paper-conference']
const BOOKS = ['book']

/** The DOI link when there is one, else the address as held. */
export const linkOf = (i: Item) => i.DOI ? `https://doi.org/${i.DOI}` : i.URL ?? ''

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
/** "45–67" is typed with a hyphen. */
const pages = (p: string | undefined) => clean(p).replace(/\s*[–—-]+\s*/g, '-')
/** Ends a part with a full stop, unless it already ends a sentence. */
const stop = (s: string) => /[.?!]["”']?$/.test(s) ? s : `${s}.`
/** A quoted title, with the full stop inside the marks. */
const quoted = (s: string) => `“${stop(s)}”`
const year = (i: Item) => i.issued?.['date-parts']?.[0]?.[0]

/** A publisher that is also the site is not named twice, and nor is a site that is the author. */
function container(i: Item): string {
  const c = clean(i['container-title']) || clean(i.publisher)
  const by = i.author?.length === 1 ? clean(i.author[0].literal) : ''
  return c === by ? '' : c
}

const initials = (given: string) => given.split(/\s+/).filter(Boolean)
  .map((w) => w.split('-').filter(Boolean).map((p) => `${[...p][0]}.`).join('-')).join(' ')

/** "Family, Given" for the first name of a list. */
const inverted = (n: Name) => n.literal ? clean(n.literal) : [clean(n.family), clean(n.given)].filter(Boolean).join(', ')
const direct = (n: Name) => n.literal ? clean(n.literal) : [clean(n.given), clean(n.family)].filter(Boolean).join(' ')

function apaAuthors(list: Name[]): string {
  const one = (n: Name) => n.literal ? clean(n.literal) : [clean(n.family), initials(clean(n.given))].filter(Boolean).join(', ')
  const names = list.map(one)
  if (names.length === 1) return names[0]
  if (names.length > 20) return `${names.slice(0, 19).join(', ')}, . . . ${names[names.length - 1]}`
  return `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}`
}

function chicagoAuthors(list: Name[]): string {
  if (list.length === 1) return inverted(list[0])
  if (list.length > 6) return `${[inverted(list[0]), ...list.slice(1, 3).map(direct)].join(', ')}, et al`
  const rest = list.slice(1).map(direct)
  return `${[inverted(list[0]), ...rest.slice(0, -1)].join(', ')}, and ${rest[rest.length - 1]}`
}

function mlaAuthors(list: Name[]): string {
  if (list.length === 1) return inverted(list[0])
  if (list.length === 2) return `${inverted(list[0])}, and ${direct(list[1])}`
  return `${inverted(list[0])}, et al`
}

const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return { y, m: m - 1, d }
}

function apa(i: Item, accessed?: string): string {
  const who = i.author?.length ? apaAuthors(i.author) : ''
  const when = `(${year(i) ?? 'n.d.'}).`
  const title = stop(clean(i.title))
  const out = who ? [stop(who), when, title] : [title, when]
  const box = container(i)
  if (ARTICLES.includes(i.type)) {
    const vol = i.volume ? `${i.volume}${i.issue ? `(${i.issue})` : ''}` : ''
    const where = [box, vol, pages(i.page)].filter(Boolean).join(', ')
    if (where) out.push(stop(where))
  } else if (box) out.push(stop(box))
  const url = linkOf(i)
  if (accessed && year(i) === undefined && !i.DOI) {
    const a = day(accessed)
    out.push(`Retrieved ${MONTHS[a.m]} ${a.d}, ${a.y}, from ${url}`)
  } else if (url) out.push(url)
  return out.join(' ')
}

function chicago(i: Item, accessed?: string): string {
  const out: string[] = []
  if (i.author?.length) out.push(stop(chicagoAuthors(i.author)))
  out.push(BOOKS.includes(i.type) ? stop(clean(i.title)) : quoted(clean(i.title)))
  const box = container(i)
  if (ARTICLES.includes(i.type)) {
    let where = [box, i.volume].filter(Boolean).join(' ')
    if (i.issue) where += `, no. ${i.issue}`
    if (year(i)) where += ` (${year(i)})`
    if (i.page) where += `: ${pages(i.page)}`
    if (where.trim()) out.push(stop(where.trim()))
  } else {
    if (box) out.push(stop(box))
    if (year(i)) out.push(`${year(i)}.`)
  }
  if (accessed && !i.DOI) {
    const a = day(accessed)
    out.push(`Accessed ${MONTHS[a.m]} ${a.d}, ${a.y}.`)
  }
  if (linkOf(i)) out.push(`${linkOf(i)}.`)
  return out.join(' ')
}

function mla(i: Item, accessed?: string): string {
  const out: string[] = []
  if (i.author?.length) out.push(stop(mlaAuthors(i.author)))
  out.push(BOOKS.includes(i.type) ? stop(clean(i.title)) : quoted(clean(i.title)))
  const p = pages(i.page)
  const where = [
    container(i),
    i.volume && `vol. ${i.volume}`,
    i.issue && `no. ${i.issue}`,
    year(i),
    p && (p.includes('-') ? `pp. ${p}` : `p. ${p}`),
    linkOf(i),
  ].filter(Boolean).join(', ')
  if (where) out.push(stop(where))
  if (accessed && !i.DOI) {
    const a = day(accessed)
    out.push(`Accessed ${a.d} ${MONTHS_MLA[a.m]} ${a.y}.`)
  }
  return out.join(' ')
}

export const cite = (item: Item, style: Style, accessed?: string): string =>
  ({ apa, chicago, mla })[style](item, accessed)

// ── Files ──────────────────────────────────────────────────────────────────

const ascii = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '').toLowerCase()

/** One key per item, never repeated: the id, or family name, year and first word. */
export function keys(items: Item[]): string[] {
  const used = new Set<string>()
  return items.map((i) => {
    const n = i.author?.[0]
    const base = i.id
      ?? (`${ascii(n?.family ?? n?.literal ?? '')}${year(i) ?? ''}${ascii(clean(i.title).split(' ')[0])}` || 'source')
    let key = base
    for (let k = 1; used.has(key); k++) key = `${base}-${k}`
    used.add(key)
    return key
  })
}

const TEX: Record<string, string> = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', _: '\\_', '%': '\\%',
  '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
}
export const tex = (s: string) => s.replace(/[\\{}$&#_%~^]/g, (c) => TEX[c])

const BIB_TYPES: Record<string, string> = { 'article-journal': 'article', 'paper-conference': 'inproceedings', book: 'book', chapter: 'incollection' }

export function bibtex(items: Item[], accessed?: string): string {
  const key = keys(items)
  return items.map((i, n) => {
    const type = BIB_TYPES[i.type] ?? 'misc'
    const author = i.author?.map((a) => a.literal ? `{${tex(clean(a.literal))}}` : tex(inverted(a))).join(' and ')
    const box = type === 'article' ? 'journal' : type === 'incollection' || type === 'inproceedings' ? 'booktitle' : 'howpublished'
    const fields: [string, string | undefined][] = [
      ['author', author],
      ['title', `{${tex(clean(i.title))}}`],
      [box, i['container-title'] && tex(clean(i['container-title']))],
      ['year', year(i)?.toString()],
      ['volume', i.volume && tex(i.volume)],
      ['number', i.issue && tex(i.issue)],
      ['pages', i.page && tex(pages(i.page).replace('-', '--'))],
      ['publisher', i.publisher && tex(clean(i.publisher))],
      // Addresses are read as written, so only braces and spaces are encoded.
      ['doi', i.DOI && i.DOI.replace(/[{}\s]/g, encodeURIComponent)],
      ['url', linkOf(i).replace(/[{}\s]/g, encodeURIComponent) || undefined],
      ['urldate', accessed],
    ]
    return `@${type}{${key[n]},\n${fields.filter(([, v]) => v).map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}\n`
  }).join('\n')
}

const RIS_TYPES: Record<string, string> = { 'article-journal': 'JOUR', 'paper-conference': 'CPAPER', book: 'BOOK', chapter: 'CHAP', webpage: 'ELEC', 'entry-encyclopedia': 'ENCYC' }

export function ris(items: Item[], accessed?: string): string {
  return items.map((i) => {
    const [from, to] = pages(i.page).split('-')
    const rows: [string, string | undefined][] = [
      ['TY', RIS_TYPES[i.type] ?? 'GEN'],
      // A comma after a literal name keeps it from being split into family and given.
      ...(i.author ?? []).map((a): [string, string] => ['AU', a.literal ? `${clean(a.literal)},` : inverted(a)]),
      ['TI', clean(i.title)],
      ['T2', clean(i['container-title']) || undefined],
      ['PY', year(i)?.toString()],
      ['VL', i.volume],
      ['IS', i.issue],
      ['SP', from || undefined],
      ['EP', to],
      ['PB', clean(i.publisher) || undefined],
      ['DO', i.DOI],
      ['UR', linkOf(i) || undefined],
      ['Y2', accessed?.replace(/-/g, '/')],
    ]
    return `${rows.filter(([, v]) => v).map(([k, v]) => `${k}  - ${clean(v)}`).join('\r\n')}\r\nER  - \r\n`
  }).join('\r\n')
}

export function cslJson(items: Item[], accessed?: string): string {
  const key = keys(items)
  const at = accessed ? { accessed: { 'date-parts': [accessed.split('-').map(Number)] } } : {}
  return `${JSON.stringify(items.map((i, n) => ({ ...i, id: key[n], ...at })), null, 2)}\n`
}
