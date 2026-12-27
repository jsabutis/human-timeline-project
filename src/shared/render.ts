// Build-time HTML for every page (runs in Node through vite.config.ts).
import {
  sortedEvents, agoText, formatYear, splitTitle, whenText, TIMELINE_START, TIMELINE_END, WRITING_YEAR,
  type Remains, type Source, type TimelineEvent,
} from '../data/events'
import before from '../data/before.json' with { type: 'json' }
import bibliography from '../../data/bibliography.json' with { type: 'json' }
import { isDisputed } from '../pages/filter'
import { citeStyles, kindOf, type Kind } from '../record/render'
import { split } from './wiki'
import type { Item } from './cite'
import { counts } from './counts'
import { recordPath, SITE_NAME, SITE_REPO, SITE_SHORT, SITE_URL, TURNSTILE_SITE_KEY } from './site'

/** Placeholder until the site has a domain. */

const TOTAL = TIMELINE_END - TIMELINE_START
const n = (v: number) => Math.round(v).toLocaleString('en-US')
const pct = (v: number) => `${((v / TOTAL) * 100).toFixed(1)}%`
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** Rounded to the nearest thousand years, for prose. */
const about = (y: number) => formatYear(Math.round(y / 1000) * 1000)
const are = (v: number) => `${n(v)} ${v === 1 ? 'is' : 'are'}`
const listed = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

type Page = 'line' | 'map' | 'events' | 'method' | 'research' | 'compare' | 'dates' | 'submit' | 'notfound'

const META: Record<Page, { title: string; desc: string; path: string }> = {
  line: {
    title: `${SITE_NAME}: ${n(TOTAL)} years on one ruler`,
    desc: `${n(TOTAL)} years and ${sortedEvents.length} events on one precision ruler, with a map of who lived where. See how little of it is written, then read any moment.`,
    path: '/line/',
  },
  map: {
    title: `Map of peoples through time | ${SITE_NAME}`,
    desc: 'A true-scale world map of states from 3400 BC to today, and of peoples without state borders. Move through time and see who lived beside whom.',
    path: '/',
  },
  events: {
    title: `Index of ${sortedEvents.length + before.length} events | ${SITE_NAME}`,
    desc: `Every event, from Lucy and nine other finds older than the line to today, with the ruler's events grouped into seven eras and their share of the line.`,
    path: '/events/',
  },
  method: {
    title: `How to read the ruler and the map | ${SITE_NAME}`,
    desc: 'The scales, the keys and what the map edges mean, where dates and borders are uncertain, and where every event and border comes from.',
    path: '/method/',
  },
  research: {
    title: `Research: downloads and citation | ${SITE_NAME}`,
    desc: 'Download the events, peoples, routes and bibliography behind the ruler and the map, read what each field means, and cite the dataset.',
    path: '/research/',
  },
  compare: { title: `Compare states and peoples through time | ${SITE_NAME}`, desc: 'Pick states and peoples, or a continent, and see which overlapped, as bars on one line of years with events above.', path: '/research/compare/' },
  dates: { title: `Date converter and radiocarbon calibration | ${SITE_NAME}`, desc: 'Convert between BC and AD, BP, years ago and b2k, and calibrate a single radiocarbon age with the IntCal20 curve, in your browser.', path: '/research/dates/' },
  submit: { title: `Submit a correction or an addition | ${SITE_NAME}`, desc: 'Report a wrong date or claim, or tell us about a people, place or event that is missing. No account is needed.', path: '/submit/' },
  notfound: {
    title: `Off the line | ${SITE_NAME}`,
    desc: 'This page does not exist on the ruler.',
    path: '/404.html',
  },
}

export function renderMeta(page: string): string {
  const m = META[page as Page]
  const url = SITE_URL + m.path
  const ld = page === 'map'
    ? { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, alternateName: SITE_SHORT, url, description: m.desc }
    : page === 'research'
    ? { '@context': 'https://schema.org', '@type': 'Dataset', name: `${SITE_NAME} dataset`, url, description: m.desc, license: CC_BY[1], creator: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL + '/' }, isAccessibleForFree: true }
    : { '@context': 'https://schema.org', '@type': page === 'events' ? 'CollectionPage' : 'WebPage', name: m.title, url, description: m.desc, isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: SITE_URL + '/' } }
  return renderHead({ title: m.title, desc: m.desc, url, ld, noindex: page === 'notfound' })
}

/** The head of any page. Record pages (src/record) use it too. "<" in JSON-LD is escaped, so no text can close the script. */
export function renderHead({ title, desc, url, ld, noindex = false }: { title: string; desc: string; url: string; ld: object; noindex?: boolean }): string {
  return `<meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}" />
    ${noindex ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${url}" />`}
    <meta name="theme-color" content="#fafaf8" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(desc)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${SITE_URL}/og.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="preload" href="/fonts/instrument-400_700-normal.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/fonts/plex-mono-500-normal.woff2" as="font" type="font/woff2" crossorigin />
    <script>if(sessionStorage.getItem('wipe')&&!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('wipe-in');sessionStorage.removeItem('wipe')</script>
    <script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`
}

export function renderHeader(page: string): string {
  const link = (href: string, label: string, key: Page) =>
    `<li class="nav-${key}"><a href="${href}"${key === page ? ' aria-current="page"' : ''}><span>${label}</span></a></li>`
  return `<header class="site-head">
      <a class="brand" href="/">
        <abbr class="brand-name brand-short">${SITE_SHORT}</abbr>
        <span class="brand-name brand-full">${SITE_NAME}</span>
        <span>100,000 BC to today</span>
      </a>
      <nav aria-label="Main">
        <ul class="nav">
          ${link('/', 'Map', 'map')}
          ${link('/line/', 'Line', 'line')}
          ${link('/events/', 'Index', 'events')}
          ${link('/research/', 'Research', 'research')}
          ${link('/method/', 'Method', 'method')}
          ${link('/submit/', 'Submit', 'submit')}
        </ul>
      </nav>
    </header>`
}

// ── Index page ──────────────────────────────────────────────────────────────

export const ERAS = [
  { id: 'deep-past', name: 'The deep past', from: TIMELINE_START, to: -12000, note: 'Ochre, shell beads, hand stencils and the long walk out of Africa. Most of the line is here.' },
  { id: 'first-towns', name: 'First farms and towns', from: -12000, to: WRITING_YEAR, note: 'The ice retreats, people settle, and stone circles rise before anyone writes a word.' },
  { id: 'first-states', name: 'The first states', from: WRITING_YEAR, to: -500, note: 'Cuneiform starts as accounts of goods. Within a few centuries it records kings, laws and wars.' },
  { id: 'classical', name: 'The classical world', from: -500, to: 500, note: 'Athens, the Han, Maurya and Rome: a thousand years that fill about one percent of the line.' },
  { id: 'middle', name: 'The middle centuries', from: 500, to: 1500, note: 'Caliphates rise, crusaders march, the Mongols ride west, and the press starts printing.' },
  { id: 'early-modern', name: 'Early modern', from: 1500, to: 1800, note: 'Oceans crossed, empires built on them, and the first scientific societies.' },
  { id: 'modern', name: 'The last two centuries', from: 1800, to: TIMELINE_END + 1, note: 'Industry, world wars, the bomb, the moon and the network you are reading this on.' },
] as const

function miniRuler(from: number, to: number): string {
  const a = ((from - TIMELINE_START) / TOTAL) * 100
  const w = Math.max(0.35, ((to - from) / TOTAL) * 100)
  return `<svg class="mini" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <line x1="0" y1="9.5" x2="100" y2="9.5" />
      <rect x="${Math.min(a, 100 - w).toFixed(3)}" y="3" width="${w.toFixed(3)}" height="6.5" />
    </svg>`
}

/** The site, then the page, as in the ruler's panel. */
function sourceLink(s: Source): string {
  const { site, page } = splitTitle(s.title)
  return `<li><a href="${esc(s.url)}"><span class="source">${site ? `<span class="source-site">${esc(site)}</span> ` : ''}<span class="source-page">${esc(page)}</span></span></a></li>`
}

/** What the filter cannot read from the row itself (src/pages/search.ts). */
function rowData(ev: TimelineEvent): string {
  const works = bibliography as unknown as Record<string, Item>
  const paper = ev.sources.some(s => kindOf(s.url, works[s.url] ?? { type: 'webpage', title: s.title }) === 'Papers and scholarly books')
  const { from, to } = ev.when ?? {}
  return `data-id="${ev.id}" data-year="${ev.year}"${from !== undefined && to !== undefined ? ` data-from="${from}" data-to="${to}"` : ''}${paper ? ' data-paper' : ''}${isDisputed(ev) ? ' data-disputed' : ''}`
}

const check = (name: string, label: string) => `<label class="find-check"><input type="checkbox" name="${name}" /> <span>${label}</span></label>`

const yearField = (name: string, label: string) => `<div class="find-field">
          <label for="find-${name}">${label}</label>
          <input id="find-${name}" name="${name}" type="text" autocomplete="off" spellcheck="false" aria-describedby="find-years find-${name}-error" />
          <p class="find-error" id="find-${name}-error"></p>
        </div>`

/** Hidden until the script runs, since none of it works without. */
const findForm = `
    <form class="find" role="search" aria-labelledby="find-h" hidden>
      <h2 id="find-h">Find events</h2>
      <div class="find-body">
        <div class="find-fields">
          <div class="find-field find-q">
            <label for="find-q">Search names, text and source titles</label>
            <input id="find-q" name="q" type="search" autocomplete="off" spellcheck="false" />
          </div>
          ${yearField('from', 'From year')}
          ${yearField('to', 'To year')}
        </div>
        <p class="find-help" id="find-years">Type years as 500, 500 AD, 10000 BC or -10000. A date range matches when any part of it falls within your years.</p>
        <fieldset class="find-checks">
          <legend class="sr-only">Show only</legend>
          ${check('major', 'Major events only')}
          ${check('paper', 'Cites a paper')}
          ${check('disputed', 'Disputed or debated')}
          ${check('remains', 'Remains')}
        </fieldset>
        <p class="find-help">"Disputed or debated" means the date is marked as disputed, or the entry's own text says something is disputed or debated. "Remains" shows entries about named human remains, and search also reads their group, site and dating method.</p>
        <div class="find-bar">
          <p id="find-count"></p>
          <button type="button" class="btn find-clear" hidden>Clear</button>
        </div>
        <div class="find-export" role="group" aria-labelledby="find-export-h">
          <p id="find-export-h">Export these results</p>
          <button type="button" class="btn" data-export="csv">CSV<span class="sr-only">, the events as a table</span></button>
          <button type="button" class="btn" data-export="bib">BibTeX<span class="sr-only">, the sources of these events</span></button>
          <button type="button" class="btn" data-export="ris">RIS<span class="sr-only">, the sources of these events</span></button>
        </div>
        <p class="find-help">CSV lists the events shown. BibTeX and RIS list their sources, each one once.</p>
        <p class="find-error" id="find-export-note" role="status"></p>
        <p class="sr-only" id="find-said" role="status"></p>
      </div>
    </form>
    <div class="find-none" hidden>
      <p>No events match. Try fewer words, wider years or fewer choices.</p>
      <button type="button" class="btn">Clear the search and filters</button>
    </div>`

/** Finds older than the line. They have records and sit in the index, but they are not on the ruler or the map. */
const early = before as unknown as TimelineEvent[]

export function renderEvents(full: Record<string, Remains> = {}, kinds: Record<string, Kind> = {}): string {
  /** What search reads of a remains record and the filter tests: its group, its site and how it was dated. */
  const remainsData = (ev: TimelineEvent) => {
    const r = full[ev.id]
    return r ? ` data-remains data-find="${esc([kinds[r.kind].name, kinds[r.kind].formal, r.site, whenText(ev)].join(' '))}"` : ''
  }

  const bar = ERAS.map(e => {
    const w = ((Math.min(e.to, TIMELINE_END) - e.from) / TOTAL) * 100
    return `<span class="eras-seg" style="--w:${w.toFixed(3)}"></span>`
  }).join('')

  const legend = (early.length ? [`<li><a href="#before-the-line"><span class="k">00</span><span class="v">Before the line</span><span class="p"></span><span class="c">${early.length} events</span></a></li>`] : []).concat(ERAS.map((e, i) => {
    const list = sortedEvents.filter(ev => ev.year >= e.from && ev.year < e.to)
    return `<li><a href="#${e.id}"><span class="k">${String(i + 1).padStart(2, '0')}</span><span class="v">${esc(e.name)}</span><span class="p">${pct(Math.min(e.to, TIMELINE_END) - e.from)}</span><span class="c">${list.length} events</span></a></li>`
  })).join('')

  /** One short row each, oldest first: how long ago, the name, and the way to the record. The record holds the rest. */
  const beforeRows = early.map(ev => `
        <li class="row row-early" ${rowData(ev)}${remainsData(ev)}${split(ev.sources).sources.length ? ' data-sourced' : ''}>
          <span class="row-year">${agoText(ev.year)}</span>
          <span class="row-name">${esc(ev.label)}</span>
          <a class="row-rec" href="${recordPath('events', ev.id)}">Record<span class="sr-only">: ${esc(ev.label)}</span></a>
        </li>`).join('')
  const beforeSection = early.length ? `
    <section class="era era-before" id="before-the-line" aria-labelledby="before-the-line-h">
      <header class="era-head">
        <h2 id="before-the-line-h">Before the line</h2>
        <p class="era-span">All older than ${formatYear(TIMELINE_START)}<br />Not on the ruler or the map</p>
        <p class="era-note">Fossils and footprints from before the line starts. Each has a full record with its sources and a citation.</p>
      </header>
      <ol class="rows">${beforeRows}
      </ol>
    </section>` : ''

  const sections = ERAS.map(e => {
    const list = sortedEvents.filter(ev => ev.year >= e.from && ev.year < e.to)
    const to = Math.min(e.to, TIMELINE_END)
    const rows = list.map(ev => {
      const { sources, further } = split(ev.sources, ev.reading)
      return `
        <li class="row${ev.tier === 'major' ? ' is-major' : ''}" ${rowData(ev)}${remainsData(ev)}>
          <a class="row-link" href="/line/#e=${ev.id}">
            <span class="row-year">${formatYear(ev.year)}</span>
            <span class="row-name">${esc(ev.label)}</span>
            <span class="row-go">Find on the line</span>
          </a>
          ${ev.when ? `<p class="row-when">${esc(whenText(ev))}</p>` : ''}
          <p class="row-desc">${esc(ev.desc)}</p>
          ${sources.length ? `<ul class="sources row-src" aria-label="Sources for ${esc(ev.label)}">${sources.map(sourceLink).join('')}</ul>` : ''}
          ${further.length ? `<p class="row-further">Further reading</p><ul class="sources row-read" aria-label="Further reading for ${esc(ev.label)}">${further.map(sourceLink).join('')}</ul>` : ''}
          ${ev.sources.length ? `<a class="row-rec" href="${recordPath('events', ev.id)}">Record and citation<span class="sr-only">: ${esc(ev.label)}</span></a>` : ''}
        </li>`
    }).join('')
    return `
    <section class="era" id="${e.id}" aria-labelledby="${e.id}-h">
      <header class="era-head">
        <h2 id="${e.id}-h">${esc(e.name)}</h2>
        <p class="era-span">${formatYear(e.from)} to ${to === TIMELINE_END ? 'today' : formatYear(to)}<br />${n(to - e.from)} years, ${pct(to - e.from)} of the line</p>
        ${miniRuler(e.from, to)}
        <p class="era-note">${esc(e.note)}</p>
      </header>
      <ol class="rows">${rows}
      </ol>
    </section>`
  }).join('')

  return `
    <section class="ix-hero" aria-labelledby="ix-h">
      <h1 id="ix-h"><span class="ix-num">${sortedEvents.length + early.length}</span> <span class="ix-word">events</span></h1>
      <p class="ix-lede">${early.length ? 'Every entry, oldest first, each with its sources: finds older than the line, then seven eras.' : 'Every entry on the ruler, oldest first, in seven eras, each with its sources.'} The bar below is the whole line drawn to scale. The last five eras share its thin right edge.</p>
      <div class="eras" aria-hidden="true">${bar}</div>
      <ol class="eras-legend">${legend}</ol>
    </section>
    ${findForm}${beforeSection}
    ${sections}`
}

// ── Method page ────────────────────────────────────────────────────────────

const CC_BY = ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'] as const

/** The sources behind the events, each link counted once. */
const cited = { links: new Set(sortedEvents.flatMap(e => split(e.sources).sources.map(s => s.url))).size }

/** What the map is built from: name, link, license and its text, then our use of it. */
function sourceList(): string {
  const c = counts()
  const rows: [name: string, url: string, license: readonly [string, string], use: string][] = [
    ['Cliopatria, from Seshat', 'https://github.com/Seshat-Global-History-Databank/cliopatria', CC_BY,
      'Borders of states, with the shapes simplified. The <a href="https://doi.org/10.1038/s41597-025-04516-9">Cliopatria paper</a> tells how they were drawn.'],
    ['Natural Earth', 'https://www.naturalearthdata.com/', ['Public domain', 'https://www.naturalearthdata.com/about/terms-of-use/'],
      "Today's land and lakes, its rivers and the borders of its countries."],
    ['De Groeve and others, 2022', 'https://doi.org/10.21942/uva.20029304.v1', CC_BY,
      `The coasts of the last ${n(Math.round((TIMELINE_END - c.coastFrom) / 1000) * 1000)} years, which we traced into outlines.`],
    ['PaleoMIST 1.0', 'https://doi.org/10.1594/PANGAEA.905800', CC_BY,
      'The ice sheets as they grew and shrank, with the outlines made simpler.'],
    ['p3k14c', 'https://doi.org/10.1038/s41597-022-01118-7', CC_BY,
      'Radiocarbon dates from old sites, which we group into the dots for finds.'],
    ['IntCal20', 'https://doi.org/10.1017/RDC.2020.41', CC_BY,
      'The curve we use to turn each radiocarbon age into a calendar year.'],
    ['UNESCO World Heritage List', 'https://data.unesco.org/explore/dataset/whc001/', ['CC BY-SA 4.0, share alike', 'https://creativecommons.org/licenses/by-sa/4.0/'],
      'The names, places and descriptions of the sites, with tags and dashes taken out.'],
    ['Wikidata', 'https://www.wikidata.org/', ['CC0', 'https://creativecommons.org/publicdomain/zero/1.0/'],
      'We use it to match World Heritage sites to their Wikipedia articles.'],
  ]
  return rows.map(([name, url, [license, text], use]) => `
        <div><dt><a href="${url}">${name}</a></dt><dd class="lic"><a href="${text}">${license}</a></dd><dd>${use}</dd></div>`).join('')
}

export function renderMethod(): string {
  const c = counts()
  const written = TIMELINE_END - WRITING_YEAR
  const majors = sortedEvents.filter(e => e.tier === 'major').length
  return `
    <section class="m-hero" aria-labelledby="m-h">
      <h1 id="m-h">The ruler and the map</h1>
      <p class="m-lede">The line is a scale, not a story. Every millimeter of it stands for the same number of years, so the parts of history we know best take up almost none of it. The map shows who lived where in the year you choose.</p>
    </section>

    <section class="m-figures" aria-labelledby="fig-h">
      <h2 id="fig-h" class="sr-only">The ruler and the map in numbers</h2>
      <dl>
        <div><dt>Years on the line</dt><dd>${n(TOTAL)}</dd></div>
        <div><dt>Since writing</dt><dd>${pct(written)}</dd></div>
        <div><dt>Events marked</dt><dd>${sortedEvents.length}</dd></div>
        <div><dt>Marked as major</dt><dd>${majors}</dd></div>
        <div><dt>States mapped</dt><dd>${n(c.states)}</dd></div>
        <div><dt>Peoples mapped</dt><dd>${n(c.peoples)}</dd></div>
        <div><dt>Movements</dt><dd>${n(c.movements)}</dd></div>
        <div><dt>Heritage sites</dt><dd>${n(c.sites)}</dd></div>
      </dl>
    </section>

    <section class="m-block" aria-labelledby="read-h">
      <h2 id="read-h">Reading the ruler</h2>
      <div class="m-text">
        <p>The page opens on this year, with one year spread across about a hundred pixels, and pulls back until all ${n(TOTAL)} years fit the screen. The red needle in the middle always points at one year, and the large figure under it names that year.</p>
        <p>Tall black stems are major events. Gray stems are minor ones. When names would collide, the ruler hides the later one until you zoom in far enough to give it room. Nothing is dropped from the data.</p>
        <p>Below the line, two brackets split the ruler at ${formatYear(WRITING_YEAR)}, the date usually given for the first cuneiform. Everything after it, every king and war and machine, sits in the last ${pct(written)} of the line.</p>
      </div>
    </section>

    <section class="m-block" aria-labelledby="keys-h">
      <h2 id="keys-h">Keys and gestures</h2>
      <dl class="keys">
        <div><dt><kbd>&larr;</kbd> <kbd>&rarr;</kbd></dt><dd>Move along the line</dd></div>
        <div><dt><kbd>+</kbd> <kbd>&minus;</kbd></dt><dd>Zoom in and out around the needle</dd></div>
        <div><dt><kbd>[</kbd> <kbd>]</kbd></dt><dd>Step to the previous or next event</dd></div>
        <div><dt><kbd>0</kbd></dt><dd>Show the whole line again</dd></div>
        <div><dt><kbd>Home</kbd> <kbd>End</kbd></dt><dd>Jump to the oldest event or to today</dd></div>
        <div><dt>Drag, scroll</dt><dd>Travel with a drag; a mouse wheel zooms at the pointer</dd></div>
        <div><dt>Swipe, pinch</dt><dd>The same on a phone; tap a name to read it</dd></div>
      </dl>
    </section>

    <section class="m-block" aria-labelledby="dates-h">
      <h2 id="dates-h">About the dates</h2>
      <div class="m-text">
        <p>Dates before about 3000 BC come from radiocarbon, uranium series and luminescence methods. Most are ranges, often thousands of years wide, and a stem marks only one point in them. Treat every stem in the deep past as a best estimate.</p>
        <p>Pick an early event and a red bar shows its dates. A hatched bar is one date somewhere inside a range, and a solid bar is something that lasted. A bar that fades to the left is a minimum age, so the real one may be older. A soft mark means about that year, and no bar means the age is unknown. We copy each range from a source and never work one out ourselves.</p>
        <p>There is no year zero. The ruler counts 1 BC straight into 1 AD, as historians do. A few entries describe ideas that are still argued over. Their text says so.</p>
      </div>
    </section>

    <section class="m-block" id="events" aria-labelledby="ev-h">
      <h2 id="ev-h">Where events come from</h2>
      <div class="m-text">
        <p>Every event but "Today" names its sources, ${n(cited.links)} pages and papers in all. The links sit under each entry on the line and in the <a href="/events/">index</a>. Every event, people and movement also has its own record page, with full citations to copy.</p>
        <p>Where a source states a date, we keep the passage that says it. You can open that passage on the record page. An AI model, Claude, did this reading, and no historian has reviewed it. Open the source yourself before you cite a date from here.</p>
        <p>Words such as "oldest" and "first" mean the oldest known when the source was written, and a new find can change them.</p>
      </div>
    </section>

    <section class="m-block" id="ranks" aria-labelledby="ranks-h">
      <h2 id="ranks-h">Which source wins</h2>
      <div class="m-text">
        <p>When sources give different dates, we sort them into four ranks, and the best one that gives a date sets it. A lower rank cannot change that date, widen it or make it disputed.</p>
      </div>
      <dl class="keys">
        <div><dt>First</dt><dd>Peer reviewed papers and scholarly books, and an original document for what it records</dd></div>
        <div><dt>Second</dt><dd>Museums, public bodies and signed scholarly reference works</dd></div>
        <div><dt>Third</dt><dd>News, general reference, research not yet peer reviewed and sites we have not reviewed</dd></div>
        <div><dt>No rank</dt><dd>Wikipedia, other open wikis and retracted papers, which are never evidence</dd></div>
      </dl>
      <div class="m-text">
        <p>Journals count as equals. Between two of the same rank we prefer the one that studied the question, then the stronger evidence, then the newer work. If they still disagree, we show the full range or say which one we follow and why.</p>
        <p>We call a date disputed only when the best sources we have disagree with each other, or when one of them says that it is argued over. News and general reference cannot make a date disputed.</p>
        <p>Wikipedia helps us find sources, so it appears only under "Further reading". Some World Heritage years still come from it, as told under movements and sites below.</p>
        <p>Many papers are behind a paywall, so we could read only the abstract, the short summary at the start. Each record page says what we read. Where no source we could read gives a date, the entry says that the year is our own estimate.</p>
      </div>
    </section>

    <section class="m-block" id="map" aria-labelledby="map-h">
      <h2 id="map-h">Reading the map</h2>
      <div class="m-text">
        <p>The <a href="/">map</a> shows states and peoples together, in one year at a time. It uses the Equal Earth projection, so every area is true and Africa is about 14 times the size of Greenland. Shapes still bend near the edges, as on any flat map.</p>
        <p>The bar along the bottom has three stretches, each with its own even scale: ${formatYear(TIMELINE_START)} to ${formatYear(-10000)}, then on to ${formatYear(c.statesFrom)}, then to today. One scale for all of it would squeeze every state into the last ${pct(TIMELINE_END - c.statesFrom)} of the bar. Drag along it, press Play or type a year.</p>
        <p>Color shows the region and tradition, while shade only keeps neighbors apart, so go by the names. Press a state or a people to open its panel. There, "Alive at the same time" lists one state or people on each other continent that has one on record, with the distance between.</p>
        <p>The Layers menu turns coasts, finds, movements and World Heritage sites off and on, and can add today's borders. The Export menu saves the view on screen with its year and credits as an SVG drawing, a PNG or JPEG image or a PDF page, and lists who is shown as a CSV table.</p>
      </div>
    </section>

    <section class="m-block" aria-labelledby="mapkeys-h">
      <h2 id="mapkeys-h">Keys on the map</h2>
      <dl class="keys">
        <div><dt><kbd>&larr;</kbd> <kbd>&rarr;</kbd> <kbd>&uarr;</kbd> <kbd>&darr;</kbd></dt><dd>On the map, move around</dd></div>
        <div><dt><kbd>+</kbd> <kbd>&minus;</kbd></dt><dd>On the map, zoom in and out</dd></div>
        <div><dt><kbd>0</kbd></dt><dd>On the map, show the whole world</dd></div>
        <div><dt><kbd>&larr;</kbd> <kbd>&rarr;</kbd></dt><dd>On the year bar, go back or on one year, or ten with Shift</dd></div>
        <div><dt><kbd>Page Down</kbd> <kbd>Page Up</kbd></dt><dd>On the year bar, go back or on 100 years</dd></div>
        <div><dt><kbd>Home</kbd> <kbd>End</kbd></dt><dd>On the year bar, jump to the first or last year</dd></div>
        <div><dt><kbd>Space</kbd></dt><dd>On the map or year bar, play or pause</dd></div>
        <div><dt><kbd>Esc</kbd></dt><dd>Close the side panel</dd></div>
      </dl>
    </section>

    <section class="m-block" aria-labelledby="edges-h">
      <h2 id="edges-h">What the edges mean</h2>
      <dl class="keys">
        <div><dt>Crisp line</dt><dd>A state, with borders from Cliopatria</dd></div>
        <div><dt>Soft dotted edge</dt><dd>A people without state borders, in our own rough outline</dd></div>
        <div><dt>Lighter tint</dt><dd>A people whose land lies inside the borders of a state</dd></div>
        <div><dt>Hatching</dt><dd>Slanted lines and a dashed edge mean the years are disputed</dd></div>
        <div><dt>Blank land</dt><dd>No record here, which never means that nobody lived there</dd></div>
      </dl>
    </section>

    <section class="m-block" aria-labelledby="layers-h">
      <h2 id="layers-h">Coasts, ice and finds</h2>
      <div class="m-text">
        <p>The sea stood much lower while the ice was large, so Beringia, Sahul and Doggerland show as sand colored land. Coasts change every ${n(c.coastStep)} years, back to about ${about(c.coastFrom)}. Earlier years keep that oldest coast, which is not what the sea really did.</p>
        <p>The coasts come from today's sea floor and a sea level curve, so land once pressed down by ice is not corrected. Ice sheets change every ${n(c.iceStep)} years from about ${about(c.iceFrom)}, and none is drawn before that. Only North America, Eurasia, Patagonia and Antarctica have them, without small mountain glaciers.</p>
        <p>Each find dot is a place with something radiocarbon dated to around the year shown. In all there are ${n(c.dates)} dates at ${n(c.places)} places, one dot for each 0.1 degree, about 11 km. Europe and North America are covered far more densely, so few dots does not mean few people.</p>
        <p>The larger ink squares are ${n(c.remains)} named human remains, each with its own record. A square shows from the start of its date range and stays for a tenth of its age, so Play never skips it. Its place is the published site rounded to 0.1 degree. Remains whose site no source publishes, often at the wish of a descendant community, have a record but no square.</p>
      </div>
    </section>

    <section class="m-block" aria-labelledby="moves-h">
      <h2 id="moves-h">Movements and sites</h2>
      <div class="m-text">
        <p>The map draws ${n(c.movements)} movements of people as lines that grow with the years. Of these, ${are(c.migrations)} migrations, ${are(c.forced)} forced movement, such as the Atlantic slave trade, and ${are(c.trade)} trade. Dashes mark forced movement and dots mark trade.</p>
        <p>It also marks ${n(c.sites)} UNESCO World Heritage sites, up to the 2026 listings. Filled diamonds are cultural sites, rings are natural ones and open diamonds are both. Picking a mark shows all of that site's parts, with a Wikipedia link where there is one.</p>
        <p>A site that people made appears in the year it was built, carved or first lived in, and stays from then on. Natural sites are shown in every year. The year is the start of the earliest date in UNESCO's own description, so "12th century" becomes 1100 AD. Where UNESCO gives no usable date we took one from Wikipedia, for ${n(c.sitesWikipedia)} sites. For ${n(c.sitesGuessed)} more, neither gave a year, so the date is our own estimate and the panel says so.</p>
      </div>
    </section>

    <section class="m-block" id="sure" aria-labelledby="sure-h">
      <h2 id="sure-h">How sure we are</h2>
      <div class="m-text">
        <p>Borders before about 1650 are one interpretation of the evidence. Cliopatria's borders stop in ${c.statesTo}, so any later year repeats them.</p>
        <p>The outlines of peoples are ours, drawn from the published descriptions each one cites. Many first and last years are rounded or disputed. We often read papers as summaries, not in full, so check the sources listed in each panel.</p>
        <p>Movement lines are our own sketches of what their sources describe. Researchers still argue over ${n(c.disputed.length)} of them: ${listed(c.disputed.map(esc))}.</p>
        <p>Some find spots are blurred to protect the sites, and radiocarbon stops near 50,000 years ago. We turned lab ages into calendar years with the IntCal20 curve, also for southern and sea samples, so those can be off by decades to centuries. Early dates still argued over are left in.</p>
        <p>For Indigenous territories today, go to <a href="https://native-land.ca">Native Land</a>. We link to it and take no data from it.</p>
      </div>
    </section>

    <section class="m-block" id="sources" aria-labelledby="src-h">
      <h2 id="src-h">Sources and licenses</h2>
      <dl class="keys srcs">${sourceList()}
      </dl>
    </section>

    <section class="m-block m-colophon" aria-labelledby="col-h">
      <h2 id="col-h">Colophon</h2>
      <div class="m-text">
        <p>Set in Instrument Sans and IBM Plex Mono. The ruler and the map are each drawn on a canvas, one frame at a time, by a single clock. No images, no tracking and no cookies.</p>
      </div>
    </section>`
}

// ── Research page ──────────────────────────────────────────────────────────

/** The tools that work today, one line each. Add a tool only once its page exists. */
const TOOLS: [href: string, name: string, text: string][] = [
  ['/research/compare/', 'Compare', 'See which states and peoples overlapped, as bars on one line of years, and save the chart or its table.'],
  ['/events/', 'Index search', 'Search names, text and source titles, narrow by years, and export the matching events or their sources.'],
  ['/events/', 'Record pages', 'Every event, people and route has its own page with sources, citations and a fixed address. Open one from the index.'],
  ['/research/dates/', 'Dates', 'Convert between BC and AD, BP, years ago and b2k, and calibrate a radiocarbon age with IntCal20.'],
]

const FILES: Record<string, string> = {
  'events.csv': 'Every event as a table: year, date range, name, text, source links and record address.',
  'events.json': 'The same events as JSON, with each source as a title and a link.',
  'sources.csv': 'One row for each source of each event, people and route, with its kind and DOI.',
  'peoples.geojson': 'Our outlines of peoples, one feature for each phase, with its years and certainty.',
  'routes.geojson': 'Our sketched lines of movements, with the year of each point.',
  'bibliography.bib': 'Every cited work once, for BibTeX and LaTeX.',
  'bibliography.ris': 'Every cited work once, for Zotero, EndNote and Mendeley.',
  'bibliography.json': 'Every cited work once, as CSL JSON.',
  'remains.csv': 'Every record of named human remains as a table: group, site, place, year found, what was found, how it was dated and where it is now.',
  'remains.geojson': 'The same remains as points for GIS, one for each with a published place, blurred to 0.1 degree, about 11 km.',
}

/** Column or property, then what it holds. */
const FIELD_GUIDE: [files: string, rows: [string, string][]][] = [
  ['events.csv and events.json', [
    ['id', 'The name of the entry in addresses. It stays the same when a date is corrected.'],
    ['year', 'The year the ruler marks, as a whole number. Negative years are BC, and there is no year 0, so -1 is followed by 1.'],
    ['when_kind', 'Only some events, most of them early, have this and the other when fields. In the JSON they sit together under when. The five kinds are listed below.'],
    ['when_from', 'The earliest year, for the kinds range and span. Empty for the others.'],
    ['when_to', 'The latest year, for range and span. For a minimum, the youngest year it can be.'],
    ['when_method', 'How it was dated: radiocarbon, uranium-series, luminescence, argon, spin-resonance, layers, style, genetic, written-record or unstated.'],
    ['when_certainty', 'One of good, approximate or disputed, as we read the sources.'],
    ['label', 'The name shown on the ruler.'],
    ['tier', 'Either major or minor, which is how large the ruler draws it.'],
    ['text', 'Our own description, in two to four sentences.'],
    ['source_titles, source_links', 'The sources in the same order, parted by a bar. The JSON has a sources list instead.'],
    ['choice', 'Where the best sources disagree and we follow one, a sentence saying which and why.'],
    ['estimate', 'Says yes where no source we could read gives the date, so the year is ours.'],
    ['record', 'The address of the record page for the entry.'],
  ]],
  ['The five values of when_kind', [
    ['range', 'One date that lies somewhere between from and to. It says how unsure the date is.'],
    ['span', 'Something that lasted from the first year to the second, such as a culture. It is not doubt about a date.'],
    ['minimum', 'At least as old as the year in to. It may be much older.'],
    ['about', 'One year, marked as approximate, with no published range.'],
    ['unknown', 'Nobody has established the age. The year is only where we place it on the ruler.'],
  ]],
  ['sources.csv', [
    ['entry_kind', 'One of events, peoples or routes.'],
    ['entry_id, entry_name', 'Which entry cites the source.'],
    ['source_kind', 'One of the five kinds listed below. It says what a source is and does not score it.'],
    ['title', 'The title as we hold it, often the site and then the page.'],
    ['doi', 'The DOI, where we know one. Empty otherwise.'],
    ['link', 'The address we read.'],
    ['gives_from, gives_to', 'The years this source states for the entry. Both are the same for a single year, and one is empty when it states only a start or an end.'],
    ['read', 'What we read: abstract, full for the full text, or page for a web page. Empty where not yet recorded.'],
    ['sets_date', 'Says yes for the source that set the date of the entry, and no otherwise.'],
    ['record', 'The address of the record page for the entry.'],
  ]],
  ['The five values of source_kind', [
    ['Papers and scholarly books', 'Peer reviewed papers, and scholarly books and chapters.'],
    ['Original documents', 'A treaty, law or record from the time, cited for what it records.'],
    ['Museums and public bodies', 'Museums, heritage agencies, archives and bodies such as UNESCO.'],
    ['Reference works', 'Signed scholarly works of reference, such as the Stanford Encyclopedia of Philosophy.'],
    ['News and general reference', 'Journalism, general encyclopedias, research not yet peer reviewed and sites we have not reviewed.'],
  ]],
  ['peoples.geojson', [
    ['coordinates', 'Longitude and latitude. These are our own hand-drawn outlines, rough and not clipped to the coast, so many cover some sea. One that crosses 180 degrees is cut in two.'],
    ['id, name', 'The people. One with several phases has several features.'],
    ['from, to', 'The first and last year of the phase, both included.'],
    ['certainty', 'One of good, approximate or disputed, for that phase.'],
    ['record', 'The address of the record page for the people.'],
  ]],
  ['routes.geojson', [
    ['coordinates', 'Our own rough sketch of each movement, one or more lines. A line that crosses 180 degrees is cut there.'],
    ['years', 'The year the movement reached each point, in the same order as the coordinates. At a cut the year is estimated between its neighbors.'],
    ['kind', 'One of people, forced or trade.'],
    ['from, to', 'The first and last year of the movement.'],
    ['id, name, certainty, record', 'As for peoples.'],
  ]],
  ['remains.csv and remains.geojson', [
    ['id, label, year', 'As in events.csv. The GeoJSON holds only the records with a published place, as points.'],
    ['years_ago', 'For the ten records before the line only: the age in years before today. Their year is stored as years ago less 2,000.'],
    ['kind, group, formal', 'The group the remains belong to: our short id, its plain name and its formal name, such as neanderthal, Neanderthals, Homo neanderthalensis.'],
    ['by', 'How the sources tie the remains to the group: dna, protein, form (the shape of the bones) or context (the tools or the layer).'],
    ['site, lon, lat', 'The site in words, and its published place rounded to 0.1 degree, about 11 km. Empty where no source publishes the place, often at the wish of a descendant community.'],
    ['found', 'The year the remains themselves were found. Empty where the sources give only a span of digging.'],
    ['part, dated, with', 'What was found; whether the remains themselves (direct) or the layer around them (layer) were dated; and what was found with them.'],
    ['now, people', 'Where the remains are held, or when and to whom they were returned, never a reburial place; and a people on the map that the sources tie them to.'],
    ['record_url', 'The address of the record page.'],
  ]],
  ['The bibliography files', [
    ['id', 'A short key for each work, from its author, year and first word. The key can change when sources are added.'],
    ['fields', 'Authors, title, journal, volume, pages and DOI where we have them. Web pages often have a title and address only.'],
  ]],
]

const bytes = (v: number) => v < 1024 * 1024 ? `${Math.max(1, Math.round(v / 1024))} KB` : `${(v / 1024 / 1024).toFixed(1)} MB`

export interface Download { name: string; bytes: number; count: number; unit: string }

/** The sizes and counts are read from the files the build writes. */
export function renderResearch(files: Download[]): string {
  const url = SITE_URL + META.research.path
  const self: Item = { id: 'htp-dataset', type: 'dataset', title: `${SITE_NAME} dataset of events, peoples and routes`, author: [{ literal: SITE_NAME }], 'container-title': SITE_NAME, URL: url }
  const block = (id: string, title: string, body: string) => `
    <section class="m-block" id="${id}" aria-labelledby="${id}-h">
      <h2 id="${id}-h">${title}</h2>${body}
    </section>`
  const prose = (...ps: string[]) => `
      <div class="m-text">
        ${ps.map(p => `<p>${p}</p>`).join('\n        ')}
      </div>`

  return `
    <section class="m-hero" aria-labelledby="res-h">
      <h1 id="res-h">Research</h1>
      <p class="m-lede">Find an entry, check what it rests on, cite it and take the data with you. Everything here is free and needs no account.</p>
    </section>
${block('use', 'What it is for', prose(
    'The ruler and the map are for looking. This page is for students, teachers and historians who want to check an entry, quote it properly or work with the data in their own tools.',
    'An AI model, Claude, read the sources, and no historian has reviewed the entries. Open the original source before you rely on a date or a claim.'))}
${block('tools', 'Tools', `
      <ul class="tools-list">${TOOLS.map(([href, name, text]) => `
        <li><a href="${href}">${name}</a><p class="dl-text">${text}</p></li>`).join('')}
      </ul>`)}
${block('downloads', 'Downloads', `
      <ul class="tools-list">${files.map(f => `
        <li><a href="/research/data/${f.name}" download>${f.name}</a><p class="dl-text">${FILES[f.name]}<span class="dl-size">${n(f.count)} ${f.unit}, ${bytes(f.bytes)}</span></p></li>`).join('')}
      </ul>`)}
${block('fields', 'Field guide', `
      <div class="fields">${FIELD_GUIDE.map(([name, rows]) => `
        <h3>${name}</h3>
        <dl class="keys">${rows.map(([k, v]) => `
          <div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}
        </dl>`).join('')}
      </div>`)}
${block('cite', 'Cite the dataset', `
      <div class="r-body">
        <p class="r-advice">To state a fact, cite the original source. Cite the dataset when you use our compilation, and give the date you downloaded it.</p>${citeStyles(self, url)}
        <p class="sr-only" role="status" id="copied"></p>
      </div>`)}
${block('terms', 'Terms', prose(
    `You may copy, change and share our events, peoples and routes data under the <a href="${CC_BY[1]}">${CC_BY[0]}</a> license, as long as you credit ${SITE_NAME} and say what you changed.`,
    'Quoted passages belong to their authors and publishers. They are shown on record pages only and are not in the downloads.',
    'State borders are not repackaged here. Get them from <a href="https://github.com/Seshat-Global-History-Databank/cliopatria">Cliopatria</a>, which shares them under CC BY 4.0.',
    'World Heritage names and descriptions are not included either. Get them from <a href="https://data.unesco.org/explore/dataset/whc001/">UNESCO</a>, under CC BY-SA 4.0.',
    'The data comes as it is, with no promise that it is complete or free of errors.'))}
    <script type="application/json" id="self">${JSON.stringify(self).replace(/</g, '\\u003c')}</script>`
}

export function renderSubmit(): string {
  const field = (id: string, label: string, control: string, help = '', cls = '') => `
          <div class="s-field${cls}">
            <label for="s-${id}">${label}</label>
            ${control}${help ? `
            <p class="s-help" id="s-${id}-help">${help}</p>` : ''}
          </div>`

  return `
    <section class="m-hero" aria-labelledby="s-h">
      <h1 id="s-h">Submit</h1>
      <p class="m-lede">Report a wrong date or claim, or tell us about a people, place or event that is missing. You do not need an account.</p>
    </section>

    <section class="m-block" aria-labelledby="form-h">
      <h2 id="form-h">Your message</h2>
      <div class="s-body">
        <form class="s-form" id="submit-form" method="post" action="/api/submit">${field('kind', 'What is it about?', `<select id="s-kind" name="kind">
              <option value="wrong">A wrong date or claim</option>
              <option value="missing">Something is missing</option>
              <option value="other">Something else</option>
            </select>`)}${field('entry', 'Which entry? (optional)', `<input id="s-entry" name="entry" type="text" maxlength="300" aria-describedby="s-entry-help" />`, 'Give its name, or paste the address of its page.')}${field('message', 'What should we know?', `<textarea id="s-message" name="message" required minlength="2" maxlength="5000" rows="6"></textarea>`)}${field('source', 'Your source', `<textarea id="s-source" name="source" required maxlength="2000" rows="3" aria-describedby="s-source-help"></textarea>`, 'A link or a full citation that we can check. A wiki alone is not enough.')}${field('name', 'Your name (optional)', `<input id="s-name" name="name" type="text" maxlength="120" autocomplete="name" />`, '', ' s-half')}${field('email', 'Your email (optional)', `<input id="s-email" name="email" type="email" maxlength="254" autocomplete="email" aria-describedby="s-email-help" />`, 'Only used if we have a question for you.', ' s-half')}
          <div class="s-trap" aria-hidden="true"><label>Leave this empty <input name="website" type="text" tabindex="-1" autocomplete="off" /></label></div>
          <div class="cf-turnstile" data-sitekey="${TURNSTILE_SITE_KEY}" data-theme="light" data-size="flexible"></div>
          <button type="submit" class="btn">Send</button>
          <p class="s-status" role="status"></p>
          <noscript><p class="s-status is-error">This form needs JavaScript to run in your browser.</p></noscript>
        </form>
        <p class="s-help">Your message is emailed to the person who keeps the site and is not published. Cloudflare Turnstile checks that you are not a bot. If you use GitHub, you can also <a href="${SITE_REPO}/issues/new?template=fix.yml">open an issue there</a>.</p>
      </div>
    </section>
    <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`
}

export function renderFooter(): string {
  return `<footer class="site-foot">
      <p class="foot-name">${SITE_NAME}</p>
      <p class="foot-note">The ruler runs from ${formatYear(TIMELINE_START)} to ${formatYear(TIMELINE_END)}, every year the same width.</p>
      <ul class="foot-links">
        <li><a href="/">Map</a></li>
        <li><a href="/line/">Line</a></li>
        <li><a href="/events/">Index</a></li>
        <li><a href="/research/">Research</a></li>
        <li><a href="/method/">Method</a></li>
        <li><a href="/submit/">Submit</a></li>
        <li><a href="#top">Back to top</a></li>
      </ul>
    </footer>`
}
