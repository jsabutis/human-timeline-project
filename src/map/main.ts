import gsap from 'gsap'
import '../shared/wipe'
import { TIMELINE_END, formatYear } from '../data/events'
import { moments, type Moment } from '../data/moments'
import { csv, pdf, raster } from './export'
import { contemporaries, continentOf, homeOf, type Living } from './alive'
import { Dots } from './moments'
import { eventsNear } from './nearby'
import { Coast, Finds, Heritage, Ice, LAYERS, Remains, Routes, type CoastFile, type FindsFile, type HeritageFile, type IceFile, type LayerId, type RemainsFile, type RoutesFile, type SiteText } from './layers'
import { Panel, type AreaView, type LayerRow, type LayersView, type MomentView, type RemainsView, type RouteView, type SiteRow, type SiteView, type SpotView } from './panel'
import { Scrubber, STATES_START, clampYear, parseYear } from './scrubber'
import { sheet as svgSheet } from './svg'
import { World, type Base, type Hit, type Layered } from './world'
import { SITE_NAME } from '../shared/site'
import { slugsFor } from '../shared/slugs'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const n = (v: number) => Math.round(v).toLocaleString('en-US')
const START = 500
/** Outlines meet end to end, so one may stop in 1801 BC. For a rough date that reads as 1800 BC. */
const about = (y: number) => {
  const ten = Math.round(y / 10) * 10
  return formatYear(ten && Math.abs(y - ten) === 1 ? ten : y)
}

const world = new World($<HTMLCanvasElement>('world'))
const scrub = new Scrubber($('year'), $<HTMLCanvasElement>('scrub'))
let ready = false

// ── Room for the header and the time control ───────────────────────────────

/** Phones held upright: the buttons take a row under the menu, and the panel is a sheet. */
const sheet = matchMedia('(max-width: 699px) and (min-height: 521px), (max-width: 559px)')

/** The controls move over for the panel on a short screen, so opening and closing it asks too. */
function measure(again = false) {
  const head = document.querySelector('.site-head')!.getBoundingClientRect()
  const time = document.querySelector('.time')!.getBoundingClientRect()
  const top = Math.round(head.bottom + (sheet.matches ? 8 : 4)), bottom = Math.round(innerHeight - time.top + 6)
  if (!again && top === world.frame.top && bottom === world.frame.bottom) return
  world.frame = { top, bottom }
  world.resize()
}
addEventListener('resize', () => {
  measure(true)
  if (mode === 'closed') return
  panel.layout()
  stopGlide()
  uncoverTo(...hidden())
})
measure()

// ── Year, caption and the list for screen readers ──────────────────────────

const yearEl = $('dial-year'), nameEl = $('cap-name'), noteEl = $('cap-note'), aliveEl = $('alive')

/** Each sentence keeps its own line, so no line is left with a stray word. */
function note(...lines: string[]) {
  noteEl.replaceChildren(...lines.map((t) => { const s = document.createElement('span'); s.textContent = t; return s }))
}

// The panel speaks for the picked area, so the caption is left to the pointer.
function caption() {
  if (!ready) return
  const { routes } = world.pointed
  // The pointer may rest on a mark while the year moves to before that site was built.
  const sites = world.pointed.sites.filter((k) => world.heritage!.stands(k, scrub.year))
  const bones = world.pointed.remains.filter((k) => world.remains!.living(scrub.year).includes(k))
  const first = sites.find((k) => k !== world.site), path = routes.find((k) => k !== world.route), bone = bones.find((k) => k !== world.remain)
  if (first !== undefined && world.heritage) {
    nameEl.hidden = false
    if (sites.length > 1) {
      nameEl.textContent = `${sites.length} World Heritage sites`
      note('Press here to list them all.')
    } else {
      nameEl.textContent = world.heritage.sites[first][1]
      note(`${KINDS[world.heritage.sites[first][4]]} World Heritage site`, ...places(world.heritage.countries(first), 1))
    }
    return
  }
  if (path !== undefined && world.routes) {
    const r = world.routes.list[path]
    nameEl.hidden = false
    nameEl.textContent = r.name
    note(routeSpan(path), 'The path is a rough sketch.')
    return
  }
  if (bone !== undefined && world.remains) {
    const m = world.remains.list[bone]
    nameEl.hidden = false
    nameEl.textContent = bones.length > 1 ? `${bones.length} human remains` : m.label
    note(bones.length > 1 ? 'Press here to list them all.' : `${m.one} remains from ${m.site}.`)
    return
  }
  const i = world.hovered !== world.selected ? world.hovered : -1
  nameEl.hidden = i < 0
  if (i >= 0) {
    const [entity, from, to, area, , , , disputed] = world.record(i)
    const e = world.entity(i)
    nameEl.textContent = e.name
    if (world.isPeople(i)) {
      // Disputed years keep their own span, apart from the better known ones.
      const [first, last] = disputed ? [from, to] : lives.get(entity)!
      const sure = disputed ? 'Dates and outline are disputed.' : e.certainty === 'good' ? 'Our own outline, simply drawn.' : 'Dates and outline are approximate.'
      note(`About ${about(first)} to ${last >= TIMELINE_END ? 'today' : about(last)}`, sure)
      return
    }
    const span = lives.get(entity)!
    note(`On record ${formatYear(span[0])} to ${formatYear(span[1])}`, from === to ? `${n(area)} square km in this year` : `${n(area)} square km at this time`)
    return
  }
  note(...summary(mode === 'area'))
}

/** What the year holds, in a line or two. */
function summary(brief = false) {
  const peoples = world.living.filter((k) => world.isPeople(k)).length
  const states = world.living.length - peoples
  const drawn = peoples === 1 ? 'one people' : `${peoples} peoples`
  const counted = `${states} ${states === 1 ? 'state' : 'states'}`
  if (scrub.year < STATES_START) return [peoples ? `${drawn[0].toUpperCase()}${drawn.slice(1)} drawn in this year.` : 'People lived here all the same.', ...ground()]
  if (scrub.year > world.lastYear) return [`${counted}, with borders as of ${world.lastYear}.`, peoples ? `${drawn} drawn from our sources.` : 'Blank means no record, not nobody.']
  const said = peoples ? `${counted} and ${drawn} this year.` : `${counted} on record in this year.`
  return brief ? [said] : [said, 'Blank means no record, not nobody.']
}

/** What the sheet shows of coast and ice in the years before states. */
function ground() {
  const { coast, ice } = world, y = scrub.year
  if (!world.shown.coast || !coast || !ice || y >= -6000) return ['No state borders before 3400 BC.']
  if (y < ice.first) return [`Coast held as of ${about(coast.first)}.`, `Ice is unmapped before ${about(ice.first)}.`]
  if (y < coast.first) return [`Coast held as of ${about(coast.first)}.`]
  return ['Coast and ice as of this time.']
}

const lives = new Map<number, [number, number]>()
let settle = 0
function settled() {
  writeHash()
  refresh()
  aliveEl.replaceChildren(...world.living.map((i) => {
    const li = document.createElement('li')
    const e = world.entity(i), r = world.record(i)
    li.textContent = world.isPeople(i)
      ? `${e.name}, a people, ${r[7] ? 'disputed' : e.certainty === 'good' ? 'simply drawn' : 'approximate'} outline. ${e.desc}`
      : `${e.name}, ${n(r[3])} square km`
    return li
  }), ...(world.shown.routes ? world.routes?.living(scrub.year) ?? [] : []).map((i) => {
    const li = document.createElement('li'), r = world.routes!.list[i]
    li.textContent = `Movement: ${r.name}. ${r.desc}`
    return li
  }), ...(world.shown.finds ? world.remains?.living(scrub.year) ?? [] : []).map((i) => {
    const li = document.createElement('li'), m = world.remains!.list[i]
    li.textContent = `Human remains: ${m.label}, ${m.one}. ${m.site}.`
    return li
  }))
}

function show(year: number) {
  yearEl.textContent = formatYear(year)
  world.setYear(year)
  // The picked area is gone in this year, so its facts go too.
  if (mode === 'area' && world.selected < 0) close()
  if (mode === 'spot') close()
  if (mode === 'site' && !world.heritage!.stands(world.site, year)) close()
  if (mode === 'route' && !world.routes!.living(year).includes(world.route)) close()
  if (mode === 'remains' && !world.remains!.living(year).includes(world.remain)) close()
  if (moment && moment.year !== year) { moment = null; if (mode === 'moment') refresh() }
  dots.mark(year, moment)
  caption()
  clearTimeout(settle)
  settle = window.setTimeout(settled, 300)
}
scrub.onYear = show
world.onHover = caption
world.onPick = (hit) => {
  const marks = hit.sites.length + hit.routes.length + hit.remains.length
  if (marks > 1) showSpot(hit)
  else if (hit.sites.length) pickSite(hit.sites[0])
  else if (hit.routes.length) pickRoute(hit.routes[0])
  else if (hit.remains.length) pickRemains(hit.remains[0])
  else if (hit.area < 0) close()
  else pick(hit.area)
}

// ── The panel: one picked area, or a moment ──────────────────────────────

type Mode = 'closed' | 'area' | 'moment' | 'site' | 'route' | 'remains' | 'spot' | 'layers'
let mode: Mode = 'closed'
/** The moment whose panel is open. */
let moment: Moment | null = null
const map = $('map'), panelEl = $('panel')
let opener: HTMLElement = map
const panel = new Panel(panelEl, reduced, {
  pick: (i) => { pick(i); panel.focusTitle() },
  moment: (m) => { pickMoment(m); panel.focusTitle() },
  site: (i) => { visitSite(i); panel.focusTitle() },
  route: (i) => { visitRoute(i); panel.focusTitle() },
  remains: (i) => { visitRemains(i); panel.focusTitle() },
  layer: switchLayer,
  find: (query) => [...(world.remains?.find(query).map(remainsRow) ?? []), ...(world.heritage?.find(query).map(siteRow) ?? [])],
})

let slugs: string[] = []
function makeSlugs() {
  slugs = slugsFor(world.entities.map((e) => e.name))
}
const slugAt = (i: number) => slugs[world.record(i)[0]]

function writeHash() {
  const who = mode === 'area' && world.selected >= 0 ? `&who=${slugAt(world.selected)}`
    : mode === 'site' ? `&site=${world.heritage!.sites[world.site][0]}`
      : mode === 'route' ? `&route=${world.routes!.list[world.route].id}`
        : mode === 'remains' ? `&e=${world.remains!.list[world.remain].id}` : ''
  history.replaceState(null, '', `#y=${scrub.year}${who}`)
}

/** The first and last year shown for a record. Disputed years keep their own span. */
function span(i: number): [number, number] {
  const [entity, from, to, , , , , disputed] = world.record(i)
  return disputed ? [from, to] : lives.get(entity)!
}
const until = (y: number) => (y >= TIMELINE_END ? 'today' : about(y))

const living = (i: number): Living => {
  const [, , , area, x, y, , , sea] = world.record(i)
  return { i, name: world.entity(i).name, x, y, area, people: world.isPeople(i), sea: sea === 1 }
}

function areaView(i: number): AreaView {
  const [, , , area, x, y, , disputed] = world.record(i)
  const e = world.entity(i), people = world.isPeople(i), year = scrub.year
  const { w, h } = world.size
  const [first, last] = span(i)
  const facts = [
    people ? `About ${about(first)} to ${until(last)}` : `On record ${formatYear(first)} to ${formatYear(last)}`,
    continentOf(...homeOf(e.name, x, y, w, h, year)),
    ...(people ? [] : [`${n(area)} square km in ${formatYear(Math.min(year, world.lastYear))}`]),
  ]
  const sure = people
    ? disputed ? 'Dates and outline are disputed.' : e.certainty === 'good' ? 'Our own outline, simply drawn.' : 'Dates and outline are approximate.'
    : year > world.lastYear ? `Borders are shown as of ${world.lastYear}.`
      : year < 1650 ? 'Borders before about 1650 are one interpretation.' : 'Borders follow one reading of the records.'
  const sources = people ? e.sources ?? [] : [
    ...(e.wiki ? [{ title: `Wikipedia: ${e.wiki}`, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(e.wiki.replaceAll(' ', '_'))}` }] : []),
    { title: 'Borders: Cliopatria, CC BY 4.0', url: 'https://github.com/Seshat-Global-History-Databank/cliopatria' },
  ]
  const others = contemporaries(living(i), world.living.map(living), w, h, year)
  const here = world.landmates(i).map((k) => ({ i: k, name: world.entity(k).name }))
  return { kind: 'area', year, people, name: e.name, id: e.id, facts, desc: e.desc ?? '', sure, here, others, sources, reading: e.reading }
}

const dots = new Dots($('moments'), $('moment-tip'), scrub, moments, (m) => {
  if (!ready) return
  openMenu(null)
  if (moment === m) { close(true); return }
  pickMoment(m)
  // Going from dot to dot, closing returns to the last one pressed.
  opener = document.activeElement as HTMLElement
  panel.focusTitle()
})

function pickMoment(m: Moment) {
  scrub.toggle(false)
  scrub.set(m.year)
  open('moment')
  moment = m
  dots.mark(m.year, m)
  mark({})
  panel.show(momentView())
  caption()
  writeHash()
  stopGlide()
  uncoverTo(...hidden())
}

function momentView(): MomentView {
  // Largest first, as the eye finds them on the map.
  const listed = (people: boolean) => world.living
    .filter((i) => world.isPeople(i) === people)
    .sort((a, b) => world.record(b)[3] - world.record(a)[3])
    .map((i) => ({ i, name: world.entity(i).name }))
  const year = scrub.year
  const who = (moment?.names ?? []).flatMap((name) => {
    const i = world.living.find((k) => world.entity(k).name === name)
    return i === undefined ? [] : [{ i, name }]
  })
  return {
    kind: 'moment', year, moment, who,
    before: moments.findLast((m) => m.year < year) ?? null, after: moments.find((m) => m.year > year) ?? null,
    events: eventsNear(year), peoples: listed(true), states: listed(false),
  }
}

function refresh() {
  if (mode === 'area' && world.selected >= 0) panel.show(areaView(world.selected))
  else if (mode === 'moment') panel.show(momentView())
  else if (mode === 'site') panel.show(siteView(world.site))
  else if (mode === 'route') panel.show(routeView(world.route))
  else if (mode === 'remains') panel.show(remainsView(world.remain))
  else if (mode === 'layers') panel.show(layersView())
}

// ── World Heritage sites and movement routes ───────────────────────────────

const KINDS = ['Cultural', 'Natural', 'Mixed']

/** Country names, one to a line, with the rest of a long list counted. */
function places(names: string[], max = 3) {
  if (names.length <= max) return names
  const rest = names.length - (max - 1)
  return max === 1 ? [`In ${names.length} countries`] : [...names.slice(0, max - 1), `and ${rest} more countries`]
}

const siteRow = (i: number): SiteRow => {
  const s = world.heritage!.sites[i]
  return { i, id: s[0], name: s[1], meta: `${KINDS[s[4]]}, ${places(world.heritage!.countries(i), 1)[0]}` }
}

let texts: Record<string, SiteText> | null = null
let asked: Promise<void> | null = null
let textFailed = false
/** The descriptions weigh more than the map's marks, so they load when a site is first opened. */
function loadTexts() {
  asked ??= getLayer<{ text: Record<string, SiteText> }>('heritage-text').then((f) => { texts = f.text; textFailed = false }).catch((err) => {
    console.error(err)
    textFailed = true
    asked = null
  }).then(() => {
    if (mode !== 'site') return
    world.pickSite(world.site, partsOf(world.site))
    refresh()
  })
}
const partsOf = (i: number) => texts?.[world.heritage!.sites[i][0]]?.[3] ?? []

/** When people made it. Round years come from a century or a period, so they read as rough. */
function builtIn(from: number | null, basis?: 0 | 1 | string) {
  if (from === null) return 'Natural, so shown in every year'
  const rough = from % 50 === 0 || Math.abs(from) === 1
  return basis === 1 ? `About ${formatYear(from)}, our own estimate` : `Dates from ${rough ? 'about ' : ''}${formatYear(from)}`
}

function siteView(i: number): SiteView {
  const [id, name, x, y, kind, listed, danger, , from] = world.heritage!.sites[i]
  const text = texts?.[id]
  const [sx, sy] = world.toScreen(x, y)
  const area = world.hit(sx, sy)
  return {
    kind: 'site', id, name, year: scrub.year,
    facts: [
      builtIn(from, text?.[5]),
      `${KINDS[kind]} site, listed in ${listed}`,
      ...places(world.heritage!.countries(i)),
      ...(text && text[4] > 1 ? [`${text[4]} separate places`] : []),
      ...(danger ? ['World Heritage in Danger'] : []),
      ...(text?.[1] ? [`Criteria ${text[1]}`] : []),
    ],
    desc: text?.[0] ?? '',
    note: text ? (text[0] ? 'UNESCO text, CC BY-SA 4.0, lightly edited.' : 'UNESCO has not yet written a short description.')
      : textFailed ? 'The description could not be loaded just now.' : 'Loading the description of this site.',
    here: area >= 0 ? [{ i: area, name: world.entity(area).name }] : [],
    sources: [
      { title: `UNESCO World Heritage List: Site ${id}`, url: `https://whc.unesco.org/en/list/${id}` },
      // The year may rest on another article than the one about the whole site.
      ...[...new Set([text?.[2], text?.[5]])].filter((t): t is string => typeof t === 'string' && t !== '')
        .map((t) => ({ title: `Wikipedia: ${t}`, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replaceAll(' ', '_'))}` })),
    ],
  }
}

function routeSpan(i: number) {
  const { from, to } = world.routes!.list[i]
  return `${from < 1000 ? 'About ' : ''}${about(from)} to ${about(to)}`
}
function routeView(i: number): RouteView {
  const r = world.routes!.list[i]
  return {
    kind: 'route', id: r.id, name: r.name, desc: r.desc, sources: r.sources, reading: r.reading,
    facts: [routeSpan(i), { people: 'People on the move', forced: 'Forced movement of people', trade: 'Trade and travel' }[r.kind]],
    sure: r.certainty === 'disputed' ? 'Researchers disagree on the dates and the path.' : r.certainty === 'good' ? 'The dates are well supported, and the path is a rough sketch.' : 'The dates and the path are both approximate.',
  }
}

const NOTES: Record<LayerId, [name: string, note: string]> = {
  heritage: ['World Heritage sites', 'Filled marks are cultural, round ones natural, and open diamonds are both. Each appears in the year it was built or first used, and natural ones are always shown. On a small map, close neighbors share one mark.'],
  routes: ['Movements of people', 'Our own rough lines, which grow as the years pass. Dashes mean forced movement, and dots mean trade.'],
  finds: ['Dated finds', 'Places with something radiocarbon dated to these years. Some positions are blurred to protect the sites, and the method stops near 50,000 years ago. Larger black squares are named human remains, and each opens in a panel.'],
  coast: ['Old coasts and ice', 'Coasts move every 500 years back to about 24,000 BC, and ice every 2,500 years. Older coasts are held at that line.'],
  modern: ['Modern borders', 'Countries of today, drawn faintly to help you find your way.'],
}
const CREDITS: Partial<Record<LayerId, { title: string; url: string }[]>> = {
  heritage: [{ title: 'UNESCO, CC BY-SA 4.0', url: 'https://data.unesco.org/explore/dataset/whc001/' }],
  finds: [{ title: 'p3k14c, CC BY 4.0', url: 'https://doi.org/10.1038/s41597-022-01118-7' }],
  coast: [{ title: 'Coasts: De Groeve, CC BY 4.0', url: 'https://doi.org/10.21942/uva.20029304.v1' }, { title: 'Ice: PaleoMIST, CC BY 4.0', url: 'https://doi.org/10.1594/PANGAEA.905800' }],
}

function layersView(): LayersView {
  return {
    kind: 'layers', count: (world.heritage?.sites.length ?? 0) + (world.remains?.list.length ?? 0),
    layers: LAYERS.map((id): LayerRow => ({ id, name: NOTES[id][0], note: NOTES[id][1], on: world.shown[id], state: states[id], credits: CREDITS[id] ?? [] })),
    routes: world.routes?.list.map((r, i) => ({ i, name: r.name, meta: routeSpan(i) })) ?? [],
  }
}

function switchLayer(id: LayerId, on: boolean) {
  world.shown[id] = on
  world.refresh()
  caption()
  settled()
}

/** A picked site or route has to be seen, so its layer comes on with it. */
function need(id: LayerId) {
  if (world.shown[id]) return
  world.shown[id] = true
  world.refresh()
}

/** Leaves whatever was picked before, so only one thing is marked at a time. */
function mark({ area = -1, site = -1, route = -1, remains = -1 }) {
  world.select(area)
  world.pickSite(site, site >= 0 ? partsOf(site) : [])
  world.pickRoute(route)
  world.pickRemains(remains)
}

/** A site chosen from a list is brought closer. One pressed on the map stays where it is. */
function pickSite(i: number, closer = false) {
  need('heritage')
  open('site')
  loadTexts()
  mark({ site: i })
  panel.show(siteView(i))
  caption()
  writeHash()
  const [, , x, y] = world.heritage!.sites[i]
  uncoverPoint(x, y, closer ? 4 : 1)
}

/** From a list or an address, a site opens in a year when it stands. */
function visitSite(i: number) {
  if (!world.heritage!.stands(i, scrub.year)) {
    scrub.toggle(false)
    scrub.set(world.heritage!.sites[i][8]!)
  }
  pickSite(i, true)
}

function pickRoute(i: number) {
  need('routes')
  open('route')
  mark({ route: i })
  panel.show(routeView(i))
  caption()
  writeHash()
  stopGlide()
  uncoverTo(...hidden())
}

/** From a list, a route opens in the year its line is whole. */
function visitRoute(i: number) {
  const r = world.routes!.list[i]
  if (!world.routes!.living(scrub.year).includes(i)) {
    scrub.toggle(false)
    scrub.set(Math.min(r.to, Math.max(...r.lines.map((l) => l[l.length - 1]))) || 1)
  }
  pickRoute(i)
}

const remainsRow = (i: number): SiteRow => {
  const m = world.remains!.list[i]
  return { i, id: m.id, name: m.label, meta: m.site, remains: true }
}

function remainsView(i: number): RemainsView {
  const m = world.remains!.list[i]
  return {
    kind: 'remains', id: m.id, name: m.label, one: m.one, year: scrub.year, when: m.when,
    where: `${m.site}.${m.found ? ` Found ${m.found}.` : ''}`, desc: m.desc,
    here: world.peoplesAt(m.x, m.y).map((k) => ({ i: k, name: world.entity(k).name })),
    sources: m.sources, reading: m.reading,
  }
}

/** A mark pressed on the map stays where it is. One chosen from a list is brought closer. */
function pickRemains(i: number, closer = false) {
  need('finds')
  open('remains')
  mark({ remains: i })
  panel.show(remainsView(i))
  caption()
  writeHash()
  const { x, y } = world.remains!.list[i]
  uncoverPoint(x, y, closer ? 4 : 1)
}

/** From a list or an address, remains open in a year when their mark shows. */
function visitRemains(i: number) {
  if (!world.remains!.living(scrub.year).includes(i)) {
    scrub.toggle(false)
    scrub.set(world.remains!.list[i].year)
  }
  pickRemains(i, true)
}

function showSpot(hit: Hit) {
  open('spot')
  mark({})
  const view: SpotView = {
    kind: 'spot', year: scrub.year,
    areas: hit.area >= 0 ? [{ i: hit.area, name: world.entity(hit.area).name }] : [],
    routes: hit.routes.map((i) => ({ i, name: world.routes!.list[i].name })),
    sites: hit.sites.map(siteRow), remains: hit.remains.map(remainsRow),
  }
  panel.show(view)
  caption()
  writeHash()
  stopGlide()
  uncoverTo(...hidden())
}

function open(next: Exclude<Mode, 'closed'>) {
  if (mode === 'closed') {
    const active = document.activeElement as HTMLElement | null
    opener = active && active !== document.body && !panelEl.contains(active) ? active : map
  }
  mode = next
  document.body.classList.add('has-panel')
  measure()
  moment = null
  dots.mark(scrub.year, null)
}

function pick(i: number) {
  open('area')
  mark({ area: i })
  panel.show(areaView(i))
  caption()
  writeHash()
  uncover(i)
}

function showLayers() {
  open('layers')
  mark({})
  panel.show(layersView())
  caption()
  writeHash()
  stopGlide()
  uncoverTo(...hidden())
}

/** Focus goes back where it came from when the reader closes, or was inside. */
function close(asked = false) {
  if (mode === 'closed') return
  const back = asked || panelEl.contains(document.activeElement)
  mode = 'closed'
  mark({})
  panel.hide()
  document.body.classList.remove('has-panel')
  measure()
  moment = null
  dots.mark(scrub.year, null)
  if (back) opener.focus({ preventScroll: true })
  stopGlide()
  uncoverTo(0, 0)
  caption()
  if (ready) writeHash()
}

$('panel-close').addEventListener('click', () => close(true))
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  const menu = menus.find((m) => !m.list.hidden)
  if (menu) { e.preventDefault(); openMenu(null); menu.btn.focus(); return }
  if (mode === 'closed') return
  e.preventDefault()
  close(true)
})

// ── Keeping the picked area clear of the panel ─────────────────────────────

let glide: gsap.core.Tween | null = null
function stopGlide() { glide?.kill(); glide = null }
for (const type of ['pointerdown', 'wheel']) $('world').addEventListener(type, stopGlide, { passive: true })

/** How much of the map frame the panel hides, at the right and at the foot. */
function hidden(): [right: number, bottom: number] {
  const p = panelEl.getBoundingClientRect()
  return sheet.matches ? [0, Math.max(0, innerHeight - world.frame.bottom - p.top + 8)] : [Math.max(0, innerWidth - p.left + 12), 0]
}

function tween(step: (t: number) => void) {
  if (reduced) { step(1); return }
  const p = { t: 0 }
  glide = gsap.to(p, { t: 1, duration: 0.8, ease: 'expo.inOut', onUpdate: () => step(p.t) })
}

/** Lets the map slide that much further, easing back when room is given up. */
function uncoverTo(right: number, bottom: number) {
  const from = { ...world.covered }
  if (right >= from.right && bottom >= from.bottom) { world.setCover(right, bottom); return }
  tween((t) => world.setCover(from.right + (right - from.right) * t, from.bottom + (bottom - from.bottom) * t))
}

/** Moves the map only when the picked area is off screen or under the panel. */
function uncover(i: number) {
  stopGlide()
  const [right, bottom] = hidden()
  world.setCover(right, bottom)
  const p = panelEl.getBoundingClientRect()
  const x1 = sheet.matches ? innerWidth : p.left - 12, y0 = world.frame.top
  const y1 = sheet.matches ? p.top - 8 : innerHeight - world.frame.bottom
  const { box: [left, top, far, low], x, y } = world.onScreen(i)
  const seen = x > 24 && x < x1 - 24 && y > y0 + 24 && y < y1 - 24
  const under = left < p.right && far > p.left && top < p.bottom && low > p.top
  if (seen && !under) return
  /** Brings the whole area to the middle where it fits, else its name. */
  const shift = (a: number, b: number, at: number, lo: number, hi: number) => (lo + hi) / 2 - (b - a > hi - lo ? at : (a + b) / 2)
  const dx = shift(left, far, x, 0, x1), dy = shift(top, low, y, y0, y1)
  let done = 0
  tween((t) => { world.panBy(dx * (t - done), dy * (t - done)); done = t })
}

/** Brings one point of the map into the clear, and closer when asked. */
function uncoverPoint(x: number, y: number, zoom: number) {
  stopGlide()
  const [right, bottom] = hidden()
  world.setCover(right, bottom)
  const x1 = innerWidth - right, y0 = world.frame.top, y1 = innerHeight - world.frame.bottom - bottom
  const [sx, sy] = world.toScreen(x, y)
  const grow = Math.max(1, zoom / world.view.zoom)
  if (grow === 1 && sx > 30 && sx < x1 - 30 && sy > y0 + 30 && sy < y1 - 30) return
  let done = 0
  tween((t) => {
    const [px, py] = world.toScreen(x, y)
    world.zoomAt(Math.exp(Math.log(grow) * (t - done)), px, py)
    const [qx, qy] = world.toScreen(x, y), left = done < 1 ? (t - done) / (1 - done) : 1
    world.panBy((x1 / 2 - qx) * left, ((y0 + y1) / 2 - qy) * left)
    done = t
  })
}

// ── Controls ───────────────────────────────────────────────────────────────

const play = $('btn-play')
scrub.onPlay = (on) => { play.textContent = on ? 'Pause' : 'Play' }
play.addEventListener('click', () => scrub.toggle())

function zoom(factor: number) {
  if (reduced) { world.zoomAt(factor); return }
  const p = { z: 0 }
  let last = 0
  gsap.to(p, { z: Math.log(factor), duration: 0.5, ease: 'expo.out', onUpdate: () => { world.zoomAt(Math.exp(p.z - last)); last = p.z } })
}
$('btn-in').addEventListener('click', () => zoom(1.8))
$('btn-out').addEventListener('click', () => zoom(1 / 1.8))
$('btn-fit').addEventListener('click', () => world.fit())
$('map').addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  const step = 90
  const keys: Record<string, () => void> = {
    ArrowLeft: () => world.panBy(step, 0), ArrowRight: () => world.panBy(-step, 0),
    ArrowUp: () => world.panBy(0, step), ArrowDown: () => world.panBy(0, -step),
    '+': () => zoom(1.6), '=': () => zoom(1.6), '-': () => zoom(1 / 1.6), '0': () => world.fit(),
    ' ': () => scrub.toggle(),
  }
  const fn = keys[e.key]
  if (fn) { e.preventDefault(); fn() }
})

// ── Saving the view as a drawing ───────────────────────────────────────────

/** Credits for what the drawing shows, as the licenses of the data ask. */
function drawnFrom() {
  const { shown, heritage, routes, finds, remains, coast, ice } = world, y = scrub.year
  const states = world.living.some((i) => !world.isPeople(i)), peoples = world.living.some((i) => world.isPeople(i))
  return [
    ...(states ? ['State borders: Cliopatria (Seshat), CC BY 4.0, shapes simplified'] : []),
    ...(peoples ? [`Dotted outlines of peoples: ${SITE_NAME}, approximate`] : []),
    'Land, lakes and rivers: Natural Earth',
    ...(shown.routes && routes?.living(y).length ? [`Movements: ${SITE_NAME}, rough sketches`] : []),
    ...(shown.heritage && heritage ? ['World Heritage sites: UNESCO, CC BY-SA 4.0'] : []),
    ...(shown.finds && finds?.at(y) ? ['Dated finds: p3k14c, CC BY 4.0'] : []),
    ...(shown.finds && remains?.living(y).length ? [`Human remains: ${SITE_NAME}, places rounded to about 11 km`] : []),
    ...(shown.coast && coast?.drawn(y) ? ['Old coasts: De Groeve and others 2022, CC BY 4.0'] : []),
    ...(shown.coast && ice && ice.step(y) >= 0 ? ['Ice: PaleoMIST 1.0, CC BY 4.0'] : []),
  ]
}

function drawing() {
  const year = formatYear(scrub.year), pen = document.createElement('canvas').getContext('2d')!
  return svgSheet({
    title: `Map of peoples, ${year}`,
    desc: `States and peoples of the world in ${year}, each area at its true size. From the ${SITE_NAME}.`,
    year, notes: summary(), credits: drawnFrom(), ...world.svg(),
  }, (text, size) => { pen.font = `400 ${size}px 'Instrument', sans-serif`; return pen.measureText(text).width })
}

/** Who is on the map, with the credit each license asks for beside the row it covers. */
function table() {
  return csv([
    ['name', 'kind', 'year', 'square km', 'source'],
    ...world.living.map((i) => {
      const people = world.isPeople(i)
      return [world.entity(i).name, people ? 'people' : 'state', formatYear(scrub.year), people ? '' : world.record(i)[3], people ? `${SITE_NAME}, approximate outline` : 'Cliopatria (Seshat), CC BY 4.0']
    }),
  ])
}

type Format = 'svg' | 'png' | 'jpeg' | 'pdf' | 'csv'
const exportBtn = $('btn-export'), exportTip = exportBtn.parentElement!
let saidFor = 0
async function save(format: Format) {
  if (!ready) return
  const year = formatYear(scrub.year).toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const said = (text: string) => {
    exportTip.dataset.tip = $('export-said').textContent = text
    exportTip.classList.add('is-said')
    clearTimeout(saidFor)
    saidFor = window.setTimeout(() => {
      exportTip.dataset.tip = 'Export'
      exportTip.classList.remove('is-said')
    }, 1800)
  }
  try {
    const file = format === 'csv' ? table()
      : format === 'svg' ? new Blob([drawing()], { type: 'image/svg+xml' })
        : format === 'pdf' ? await pdf(drawing())
          : (await raster(drawing(), `image/${format}`)).blob
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = `map-of-peoples-${year}.${format === 'jpeg' ? 'jpg' : format}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
    said('Saved')
  } catch (err) {
    console.error(err)
    said('Not saved')
  }
}

// ── Menus under the tabs ───────────────────────────────────────────────────

const menus = (['layers', 'export'] as const).map((name) => ({ btn: $(`btn-${name}`), list: $(`menu-${name}`) }))
const boxes = [...document.querySelectorAll<HTMLInputElement>('[data-layer]')]
function syncBoxes() {
  for (const box of boxes) {
    const id = box.dataset.layer as LayerId
    box.checked = world.shown[id]
    box.disabled = !ready || states[id] !== 'ready'
  }
}
function openMenu(which: HTMLElement | null) {
  for (const { btn, list } of menus) {
    list.hidden = list !== which
    btn.setAttribute('aria-expanded', String(list === which))
  }
  if (which) syncBoxes()
}
for (const { btn, list } of menus) btn.addEventListener('click', () => { if (ready) openMenu(list.hidden ? list : null) })
for (const box of boxes) box.addEventListener('change', () => {
  switchLayer(box.dataset.layer as LayerId, box.checked)
  if (mode === 'layers') refresh()
})
for (const item of document.querySelectorAll<HTMLElement>('[data-format]')) item.addEventListener('click', () => {
  openMenu(null)
  exportBtn.focus()
  void save(item.dataset.format as Format)
})
$('btn-about').addEventListener('click', () => {
  openMenu(null)
  $('btn-layers').focus()
  showLayers()
  panel.focusTitle()
})
const tools = document.querySelector<HTMLElement>('.tools')!
addEventListener('pointerdown', (e) => { if (!tools.contains(e.target as Node)) openMenu(null) })
tools.addEventListener('focusout', (e) => {
  if (e.relatedTarget && !tools.contains(e.relatedTarget as Node)) openMenu(null)
})

const input = $<HTMLInputElement>('jump-year'), error = $('jump-error')
const clearError = () => { error.textContent = ''; input.removeAttribute('aria-invalid') }
input.addEventListener('input', clearError)
$('jump').addEventListener('submit', (e) => {
  e.preventDefault()
  const year = parseYear(input.value)
  if (year === null) {
    error.textContent = 'Type a year like 500 AD'
    input.setAttribute('aria-invalid', 'true')
    return
  }
  clearError()
  scrub.toggle(false)
  scrub.set(year)
})

// ── URL and data ───────────────────────────────────────────────────────────

function readHash() {
  const p = new URLSearchParams(location.hash.slice(1))
  const y = Number(p.get('y'))
  return { year: Number.isFinite(y) && y !== 0 ? clampYear(y) : null, who: p.get('who'), site: p.get('site'), route: p.get('route'), e: p.get('e') }
}
/** Picks what the address names, if it is on the map in the year shown. */
function pickNamed({ who, site, route, e }: ReturnType<typeof readHash>) {
  if (e !== null && world.remains) {
    const r = world.remains.byId(e)
    if (r >= 0) { visitRemains(r); return }
  }
  if (site !== null && world.heritage) {
    const s = world.heritage.byId(Number(site))
    if (s >= 0) { visitSite(s); return }
  }
  if (route !== null && world.routes) {
    const r = world.routes.list.findIndex((x) => x.id === route)
    if (r >= 0) { visitRoute(r); return }
  }
  const i = who === null ? -1 : world.living.find((k) => slugAt(k) === who) ?? -1
  if (i >= 0) pick(i)
  else if (mode === 'area' || mode === 'site' || mode === 'route' || mode === 'remains') close()
}
addEventListener('hashchange', () => {
  if (!ready) return
  // Read both first: changing the year rewrites the address when a pick ends.
  const asked = readHash()
  if (asked.year !== null) scrub.set(asked.year)
  pickNamed(asked)
  writeHash()
})

async function getLayer<T>(name: string): Promise<T> {
  const res = await fetch(`/map-data/${name}.json`)
  if (!res.ok) throw new Error(`${res.status} ${name}`)
  return res.json()
}

const states: Record<LayerId, LayerRow['state']> = { heritage: 'loading', routes: 'loading', finds: 'loading', coast: 'loading', modern: 'ready' }
/** The map opens on its states and peoples. The other layers follow, and any one may fail alone. */
async function loadLayers() {
  const jobs: [LayerId, () => Promise<void>][] = [
    ['coast', async () => {
      const [coast, ice] = await Promise.all([getLayer<CoastFile>('coast'), getLayer<IceFile>('ice')])
      world.coast = new Coast(coast)
      world.ice = new Ice(ice)
    }],
    ['heritage', async () => { world.heritage = new Heritage(await getLayer<HeritageFile>('heritage')) }],
    ['routes', async () => { world.routes = new Routes(await getLayer<RoutesFile>('routes')) }],
    ['finds', async () => {
      world.finds = new Finds(await getLayer<FindsFile>('finds'))
      // The named remains are a small file on the same switch. If it fails, the dots stay.
      world.remains = await getLayer<RemainsFile>('remains').then((f) => new Remains(f), (err) => { console.error(err); return null })
    }],
  ]
  await Promise.all(jobs.map(async ([id, get]) => {
    try { await get(); states[id] = 'ready' } catch (err) { console.error(err); states[id] = 'failed' }
    world.refresh()
    caption()
    if (mode === 'layers') refresh()
    syncBoxes()
  }))
}

const retry = $('btn-retry')
async function load() {
  retry.hidden = true
  note('Loading the map and its borders.')
  try {
    const [base, borders, peoples] = await Promise.all([getLayer<Base>('base'), getLayer<Layered>('states'), getLayer<Layered>('peoples')])
    world.load(base, borders, peoples)
    lives.clear()
    for (const [e, from, to, , , , , disputed] of world.records()) {
      if (disputed) continue
      const l = lives.get(e)
      if (l) { l[0] = Math.min(l[0], from); l[1] = Math.max(l[1], to) } else lives.set(e, [from, to])
    }
    const counts: { year: number; n: number }[] = []
    for (let y = STATES_START; y <= world.lastYear; y += 25) counts.push({ year: y || 1, n: borders.records.filter((r) => r[1] <= (y || 1) && r[2] >= (y || 1)).length })
    scrub.setCounts(counts)
    ready = true
    makeSlugs()
    const asked = readHash()
    const y = asked.year ?? START
    scrub.set(y)
    show(y)
    await document.fonts.ready
    if (asked.who !== null) pickNamed(asked)
    await loadLayers()
    settled()
    // An address that names a site or a route waits for its layer. A pick made meanwhile wins.
    if (mode === 'closed' && (asked.site !== null || asked.route !== null || asked.e !== null)) pickNamed(asked)
  } catch (err) {
    console.error(err)
    note('The map could not be loaded just now.')
    retry.hidden = false
  }
}
retry.addEventListener('click', load)
void document.fonts.ready.then(() => { measure(true); world.redraw(); scrub.redraw() })
void load()
