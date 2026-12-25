// The record pages, one for every event, people and route, as HTML and as citation files.
// Runs at build time through vite.config.ts, which reads the data. Nothing here touches the disk.
// @ts-expect-error a plain script, shared with the command line
import { claimOf, decide, disagree, rankOf } from '../../scripts/source-rank.mjs'
import { agoText, formatYear, splitTitle, TIMELINE_START, whenText, type Remains, type When } from '../data/events'
import { bibtex, cite, cslJson, linkOf, ris, STYLES, type Item } from '../shared/cite'
import { esc, renderHead, renderHeader } from '../shared/render'
import { citeHtml } from './cite-html'
import { recordPath, SITE_NAME, SITE_URL, type RecordKind } from '../shared/site'
import { slugsFor } from '../shared/slugs'

interface Source { title: string; url: string; says?: string; read?: keyof typeof READ_WORDS; gives?: (number | null)[] }

/** As claimOf() in source-rank.mjs gives it. */
type Claim = { point?: number; start?: number; end?: number } | null

/** What an entry of data/ may say about its sources. */
interface Sourced { sources: Source[]; reading?: { title: string; url: string }[]; choice?: string; estimate?: boolean }
type Certainty = When['certainty']

/** One line of data/kinds.json: a group that remains belong to. */
export interface Kind { name: string; one: string; formal: string; people?: string }

export interface Data {
  events: (Partial<Sourced> & { id: string; year: number; when?: When; label: string; desc: string; checked?: string; remains?: Remains })[]
  peoples: (Sourced & { id: string; name: string; desc: string; certainty: Certainty; phases: { from: number; to: number }[] })[]
  routes: (Sourced & { id: string; name: string; desc: string; certainty: Certainty; kind: 'people' | 'forced' | 'trade'; from: number; to: number })[]
  /** data/bibliography.json: one citation for every source address. */
  bibliography: Record<string, Item>
  /** The names of the states on the map, which come before the peoples in its addresses. */
  states: string[]
  /** data/kinds.json: the groups remains belong to, by id. */
  kinds: Record<string, Kind>
}

export interface Page {
  /** As in the address: "/events/<id>/". */
  path: string
  head: string
  header: string
  main: string
  /** Citation files that sit beside the page, by file name. */
  files: Record<string, string>
}

// ── The kind of a source ───────────────────────────────────────────────────
// scripts/source-rank.mjs decides it, so the labels here cannot drift from the checks. It says
// what a source is and never scores it.

/** The kinds a source can be, in the order the record page shows them. */
export const KINDS = ['Papers and scholarly books', 'Original documents', 'Museums and public bodies', 'Reference works', 'News and general reference']

/** A wiki or a retracted paper gets a kind outside KINDS, since neither is evidence. */
export const kindOf = (url: string, item: Item): string => rankOf(url, item).kind

const READ_WORDS = { abstract: 'We read the abstract only.', full: 'We read the full text.', page: 'We read the page itself.' }

// ── Words ──────────────────────────────────────────────────────────────────

const HOW_SURE: Record<RecordKind, Record<Certainty, string>> = {
  events: {
    good: 'The sources give good support for this date.',
    approximate: 'This date is approximate and should be read as an estimate.',
    disputed: 'Researchers still argue about the date of this entry.',
  },
  peoples: {
    good: 'The sources give good support for these years and lands.',
    approximate: 'The years and lands of this people are approximate.',
    disputed: 'Researchers still argue about the years or lands of this people.',
  },
  routes: {
    good: 'The sources give good support for this movement and its years.',
    approximate: 'The years and path of this movement are approximate.',
    disputed: 'Researchers still argue about this movement, its path or its years.',
  },
}

const ROUTE_KINDS = { people: 'Movement of people', forced: 'Forced movement of people', trade: 'Trade and travel route' }

const today = 2026
const until = (y: number) => y >= today ? 'today' : formatYear(y)
const span = (from: number, to: number) => from === to ? formatYear(from) : `${formatYear(from)} to ${until(to)}`

/** Phases that touch or overlap read as one span. 1 BC runs on into 1 AD. */
function spans(phases: { from: number; to: number }[]): [number, number][] {
  const out: [number, number][] = []
  for (const { from, to } of [...phases].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1]
    if (last && (from <= last[1] + 1 || (last[1] === -1 && from === 1))) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  }
  return out
}

const dayWords = (iso: string) => new Date(`${iso}T00:00:00Z`)
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

const firstSentence = (s: string) => /^.+?[.?!](?=\s[A-Z0-9]|$)/.exec(s)?.[0] ?? s

/** About how wide a name sets in the heading face, in ems. Errs wide, so the line always fits. */
const ems = (s: string) => [...s].reduce((w, c) => w + (/[ijlI.,:'’]/.test(c) ? 0.27 : /[frt ()-]/.test(c) ? 0.36 : /[mwMW]/.test(c) ? 0.86 : /[A-Z]/.test(c) ? 0.67 : 0.56), 0)

/** The three citations with their Copy buttons, which record.ts fills. The research page uses them too. */
export const citeStyles = (self: Item, url: string) => STYLES.map(([style, label]) => `
        <div class="style" data-style="${style}">
          <h3>${label}</h3>
          <p class="cite-text">${citeHtml(cite(self, style), url)}</p>
          <button type="button" class="btn copy" hidden>Copy<span class="sr-only"> ${label} citation</span></button>
        </div>`).join('')

// ── The remains ────────────────────────────────────────────────────────────

/** How the link between remains and their group was made, in plain words. Index and downloads use the same words. */
export const BY_WORDS: Record<Remains['by'], string> = { dna: 'DNA', protein: 'protein', form: 'the shape of the bones', context: 'the tools or layer' }
const DATED_WORDS: Record<NonNullable<Remains['dated']>, string> = { direct: 'The remains themselves', layer: 'The layer they lay in' }

const degrees = (v: number, plus: string, minus: string) => `${Math.abs(v).toFixed(1)} ${v < 0 ? minus : plus}`
/** "51.4 N, 83.2 E, to about 11 km": one decimal of a degree is the blur every published place has. */
export const placeText = ([lon, lat]: [number, number]) => `${degrees(lat, 'N', 'S')}, ${degrees(lon, 'E', 'W')}, to about 11 km`

/** How many records of the same group, and no more, the Related row names. */
const RELATED_GROUP = 6

/**
 * "The remains": one row for each field the sources give, and always Place. Related names the records
 * from the same site, then the nearest in time of the same group, then the group's own people record.
 */
function remainsBlock(e: Data['events'][number], data: Data): string {
  const r = e.remains!
  const kind = data.kinds[r.kind]
  const row = (label: string, value: string, cls = '') => `
          <div><dt>${label}</dt><dd${cls ? ` class="${cls}"` : ''}>${value}</dd></div>`

  const others = data.events.filter((o) => o.remains && o.id !== e.id)
  const mates = others.filter((o) => o.remains!.site === r.site)
  const group = others
    .filter((o) => o.remains!.kind === r.kind && !mates.includes(o))
    .sort((a, b) => Math.abs(a.year - e.year) - Math.abs(b.year - e.year) || (a.id < b.id ? -1 : 1))
    .slice(0, RELATED_GROUP)
    .sort((a, b) => a.year - b.year || (a.id < b.id ? -1 : 1))
  const peopleIds = [...new Set([kind.people, r.people].filter((id): id is string => !!id))]
  const related = [
    ...[...mates, ...group].map((o) => [recordPath('events', o.id), o.label] as const),
    ...peopleIds.map((id) => [recordPath('peoples', id), data.peoples.find((p) => p.id === id)!.name] as const),
  ]

  return `
      <section class="m-block" id="remains" aria-labelledby="rem-h">
        <h2 id="rem-h">The remains</h2>
        <dl class="keys r-remains">${
    row('Group', esc(`${kind.name}, linked by ${BY_WORDS[r.by]}`))
    + row('Found', esc(r.found ? `${r.found}, ${r.site}` : r.site))
    + row('Place', r.at ? placeText(r.at) : 'Not published')
    + (r.part ? row('What', esc(r.part)) : '')
    + (r.dated ? row('Dated', DATED_WORDS[r.dated]) : '')
    + (r.with ? row('Found with', esc(r.with)) : '')
    + (r.now ? row('Now held', esc(r.now)) : '')
    + (related.length ? row('Related', `<ul class="r-related">${related.map(([href, name]) => `<li><a href="${href}">${esc(name)}</a></li>`).join('')}</ul>`, 'r-rel') : '')
  }
        </dl>
      </section>`
}

// ── One page ───────────────────────────────────────────────────────────────

/** What differs between an event, a people and a route. */
interface Entry {
  kind: RecordKind
  id: string
  name: string
  /** The word over the name. */
  type: string
  title: string
  date: string
  dateLabel: string
  certainty?: Certainty
  /** Nobody has established the age, so the page says that and not how sure a date is. */
  ageUnknown?: boolean
  checked?: string
  desc: string
  note?: string
  links: [href: string, label: string][]
  /** The remains block, ready to place between the hero and the sources. */
  remains?: string
  /** Where remains were found, for the page's JSON-LD. */
  place?: { name: string; at?: [number, number] }
  /** The entry as data/ holds it, and what it claims, for the order of its sources. */
  raw: Sourced
  claim: Claim
}

function sourceHtml(s: Source, item: Item, note: string): string {
  const url = linkOf(item)
  const { site } = splitTitle(s.title)
  const quote = s.says
    ? `<details class="passage">
              <summary>Passage used</summary>
              <blockquote cite="${esc(s.url)}"><p>${esc(s.says)}</p></blockquote>
              <p class="passage-by">Quoted from ${esc(site || item['container-title'] || 'the source linked above')}. The words belong to their author or publisher.</p>
            </details>`
    : ''
  return `<li>
            <p class="ref">${citeHtml(cite(item, 'apa'), url, true)}</p>
            ${note ? `<p class="r-read">${note}</p>` : ''}
            ${quote}
          </li>`
}

// ── When sources differ ────────────────────────────────────────────────────

type Given = (number | null)[]
const yearsOf = (g: Given) => g.filter((v) => v !== null)
function givesWords([a, b]: Given): string {
  if (b === undefined) return formatYear(a!)
  if (a === null) return `an end of ${formatYear(b!)}`
  if (b === null) return `a start of ${formatYear(a)}`
  return `${formatYear(a)} to ${formatYear(b)}`
}

/** "Nature: Dating the Norte Chico (2004)" is Nature, 2004. A title without a colon is its own name. */
function nameOf(s: Source, item: Item) {
  const { site, page } = splitTitle(s.title)
  const year = item.issued?.['date-parts']?.[0]?.[0] ?? /\((\d{4})\)$/.exec(s.title)?.[1]
  return { name: site.replace(/, \d{4}$/, '') || page, year }
}

/** Why the date is what it is, where that needs saying. Made only from what the entry holds. */
function differ(e: Entry, sets: Source | null, all: { s: Source; item: Item }[]): string {
  if (e.raw.estimate) return 'No source we could read gives this date, so the years are our own estimate.'
  const others = sets ? all.filter(({ s }) => s !== sets && s.gives && disagree(s, sets)) : []
  const said = others.map(({ s, item }) => `${nameOf(s, item).name} gives ${givesWords(s.gives!)}.`)
  if (e.raw.choice) return [...said, e.raw.choice].join(' ')
  if (!said.length) return ''
  // An entry whose years take in both says so, and follows neither alone.
  const claim = e.claim!
  const [from, to] = claim.point === undefined ? [claim.start!, claim.end!] : [claim.point, claim.point]
  const inside = (g: Given) => yearsOf(g).every((y) => y >= from - 1 && y <= to + 1)
  const { name, year } = nameOf(sets!, all.find(({ s }) => s === sets)!.item)
  if (inside(sets!.gives!) && others.every(({ s }) => inside(s.gives!))) return [...said, `${name} gives ${givesWords(sets!.gives!)}.`, 'We show the full range.'].join(' ')
  const paper = all.find(({ s }) => s === sets)!.item.type === 'article-journal'
  return [...said, paper ? `We follow the ${name} paper${year ? ` from ${year}` : ''}.` : `We follow ${name}${year ? ` from ${year}` : ''}.`].join(' ')
}

function page(e: Entry, bibliography: Data['bibliography']): Page {
  const path = recordPath(e.kind, e.id)
  const url = SITE_URL + path
  // The entry as a thing to cite. The project wrote it, so it is both author and site, and it is named once.
  const self: Item = { id: `htp-${e.kind}-${e.id}`, type: 'webpage', title: e.name, author: [{ literal: SITE_NAME }], 'container-title': SITE_NAME, URL: url }
  const itemOf = (s: Source): Item => bibliography[s.url] ?? { type: 'webpage', title: splitTitle(s.title).page, URL: s.url }
  const decided = decide(e.claim, e.raw.sources, bibliography, { estimate: e.raw.estimate === true })
  const sets = decided.sets as Source | null
  const ordered = (decided.sources as Source[]).map((s) => ({ s, item: itemOf(s), kind: kindOf(s.url, itemOf(s)) }))
  const sources = ordered.filter((x) => KINDS.includes(x.kind))
  // Wikis, retracted papers and the reading list, each address once.
  const further = [...ordered.filter((x) => !KINDS.includes(x.kind)).map((x) => x.s), ...(e.raw.reading ?? [])]
    .filter((r, i, all) => all.findIndex((o) => o.url === r.url) === i)

  const desc = `${e.date}. ${firstSentence(e.desc)}`
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: e.name,
    url,
    description: e.desc,
    inLanguage: 'en',
    author: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_URL}/` },
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_URL}/` },
    ...(e.checked ? { lastReviewed: e.checked } : {}),
    ...(e.place ? { contentLocation: { '@type': 'Place', name: e.place.name, ...(e.place.at ? { geo: { '@type': 'GeoCoordinates', latitude: e.place.at[1], longitude: e.place.at[0] } } : {}) } } : {}),
    citation: sources.map(({ item }) => ({ '@type': 'CreativeWork', name: item.title, url: linkOf(item) })),
  }
  // Highwire and Dublin Core tags, which Zotero and other reference managers read.
  const meta = [
    ['citation_title', e.name], ['citation_author', SITE_NAME], ['citation_public_url', url], ['citation_language', 'en'],
    ['DC.title', e.name], ['DC.creator', SITE_NAME], ['DC.publisher', SITE_NAME], ['DC.identifier', url], ['DC.type', 'Text'], ['DC.language', 'en'],
    ...(e.checked ? [['DC.date', e.checked]] : []),
  ].map(([name, content]) => `<meta name="${name}" content="${esc(content)}" />`).join('\n    ')

  const readOf = (x: { s: Source }) => (x.s.read ? READ_WORDS[x.s.read] : '')
  const group = (title: string, list: typeof sources, note: (x: (typeof sources)[number]) => string) => (list.length
    ? `<div class="kind">
        <h3>${title}</h3>
        <ul class="refs">${list.map((x) => sourceHtml(x.s, x.item, note(x))).join('')}</ul>
      </div>`
    : '')
  const why = differ(e, sets, sources)
  const groups = (why ? `<p class="r-differ">${esc(why)}</p>` : '')
    + (sources.length ? '' : '<p class="r-advice">We have not yet listed a source for this entry.</p>')
    + group('Sets the date', sources.filter((x) => x.s === sets), (x) => `${x.kind}. ${readOf(x)}`)
    + KINDS.map((kind) => group(kind, sources.filter((x) => x.kind === kind && x.s !== sets), readOf)).join('')
  const reading = further.length
    ? `
      <section class="m-block" id="reading" aria-labelledby="read-h">
        <h2 id="read-h">Further reading</h2>
        <div class="r-body">
          <p class="r-advice">These pages are for background reading. We do not use them as evidence.</p>
          <ul class="refs">${further.map((r) => `<li class="ref"><a href="${esc(r.url)}">${esc(r.title)}</a></li>`).join('')}</ul>
        </div>
      </section>`
    : ''

  const styles = citeStyles(self, url)

  const file = (ext: string, label: string) => `<li><a class="btn" href="${e.id}.${ext}" download>${label}</a></li>`

  const main = `
    <article>
      <header class="r-hero">
        <p class="r-type">${esc(e.type)}</p>
        <h1 style="--em:${ems(e.name).toFixed(2)}">${esc(e.name)}</h1>
        <dl class="facts">
          <div><dt>${e.dateLabel}</dt><dd class="r-date">${esc(e.date)}</dd></div>
          ${e.certainty ? `<div><dt>How sure</dt><dd>${e.ageUnknown ? 'Nobody has established how old this entry is.' : HOW_SURE[e.kind][e.certainty]}</dd></div>` : ''}
          ${e.checked ? `<div><dt>Sources read</dt><dd><time datetime="${e.checked}">${dayWords(e.checked)}</time></dd></div>` : ''}
        </dl>
        <div class="r-text">
          <p>${esc(e.desc)}</p>
          ${e.note ? `<p class="r-note">${esc(e.note)}</p>` : ''}
          ${e.links.length ? `<ul class="r-links">${e.links.map(([href, label]) => `<li><a class="btn" href="${esc(href)}">${label}</a></li>`).join('')}</ul>` : ''}
        </div>
      </header>
${e.remains ?? ''}

      <section class="m-block" id="sources" aria-labelledby="src-h">
        <h2 id="src-h">Sources</h2>
        <div class="r-body">${groups}
        </div>
      </section>${reading}

      <section class="m-block" id="cite" aria-labelledby="cite-h">
        <h2 id="cite-h">Cite this entry</h2>
        <div class="r-body">
          <p class="r-advice">An AI model read the sources, and no historian has reviewed this entry. To state a fact, cite the original source. Cite this page when you use our compilation.</p>${styles}
          <p class="sr-only" role="status" id="copied"></p>
          <ul class="files" aria-label="Citation files for this entry">${file('bib', 'BibTeX')}${file('ris', 'RIS')}${file('json', 'CSL JSON')}</ul>
          <p class="r-advice"><a href="https://github.com/jsabutis/human-timeline-project/issues/new?template=fix.yml">Suggest a fix for this entry on GitHub</a></p>
        </div>
      </section>
    </article>
    <script type="application/json" id="self">${JSON.stringify(self).replace(/</g, '\\u003c')}</script>`

  return {
    path,
    head: `${renderHead({ title: `${e.title} | ${SITE_NAME}`, desc, url, ld })}\n    ${meta}`,
    header: renderHeader(e.kind === 'events' ? 'events' : ''),
    main,
    files: { [`${e.id}.bib`]: bibtex([self]), [`${e.id}.ris`]: ris([self]), [`${e.id}.json`]: cslJson([self]) },
  }
}

// ── Every page ─────────────────────────────────────────────────────────────

export function records(data: Data): Page[] {
  const { events, peoples, routes, bibliography } = data
  const who = slugsFor([...data.states, ...peoples.map((p) => p.name)]).slice(data.states.length)

  // Two events may share a name, so those titles carry the year.
  const named = events.map((e) => e.label)
  const eventEntries: Entry[] = events.filter((e) => e.id !== 'today-2026').map((e) => ({
    kind: 'events',
    id: e.id,
    name: e.label,
    type: e.remains ? 'Human remains' : 'Event',
    title: named.indexOf(e.label) === named.lastIndexOf(e.label) ? e.label : `${e.label}, ${e.when?.kind === 'unknown' ? 'age unknown' : e.year < TIMELINE_START ? agoText(e.year) : formatYear(e.year)}`,
    date: whenText(e),
    dateLabel: 'Date',
    certainty: e.when?.certainty,
    ageUnknown: e.when?.kind === 'unknown',
    checked: e.checked,
    desc: e.desc,
    // A record before the line is on neither the ruler nor the map, so it has no way to either.
    // A mark on the map opens with its record, which the address names.
    links: e.year < TIMELINE_START ? [] : [
      [`/line/#e=${e.id}`, 'Find on the line'],
      [e.remains?.at ? `/#y=${e.year}&e=${e.id}` : `/#y=${e.year}`, e.when?.kind === 'unknown' ? 'Map where it is placed' : 'Map in that year'],
    ],
    remains: e.remains && remainsBlock(e, data),
    place: e.remains && { name: e.remains.site, at: e.remains.at },
    raw: { ...e, sources: e.sources ?? [] },
    claim: claimOf('events', e),
  }))

  const peopleEntries: Entry[] = peoples.map((p, i) => {
    // The map opens in the middle of the longest phase, where the people is sure to be on it.
    const long = p.phases.reduce((a, b) => b.to - b.from > a.to - a.from ? b : a)
    const year = Math.round((long.from + long.to) / 2) || 1
    return {
      kind: 'peoples',
      id: p.id,
      name: p.name,
      type: 'People',
      title: `${p.name}, a people`,
      date: spans(p.phases).map(([from, to]) => span(from, to)).join('; '),
      dateLabel: 'Years on the map',
      certainty: p.certainty,
      desc: p.desc,
      note: 'The outline on the map is our own rough drawing, made from what these sources describe.',
      links: [[`/#y=${year}&who=${who[i]}`, 'See on the map']],
      raw: p,
      claim: claimOf('peoples', p),
    }
  })

  const routeEntries: Entry[] = routes.map((r) => ({
    kind: 'routes',
    id: r.id,
    name: r.name,
    type: ROUTE_KINDS[r.kind],
    title: `${r.name}, a route`,
    date: span(r.from, r.to),
    dateLabel: 'Years',
    certainty: r.certainty,
    desc: r.desc,
    note: 'The line on the map is our own rough sketch, made from what these sources describe.',
    links: [[`/#y=${r.to}&route=${r.id}`, 'See on the map']],
    raw: r,
    claim: { start: r.from, end: r.to },
  }))

  return [...eventEntries, ...peopleEntries, ...routeEntries].map((e) => page(e, bibliography))
}
