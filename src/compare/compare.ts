// The compare page: the picker, the address, the chart, its table and the two files.
import '../shared/wipe'
import { sortedEvents, formatYear } from '../data/events'
import { wellKnown } from '../data/moments'
import { csv } from '../shared/csv'
import { keepLines, setLines } from '../shared/lines'
import { recordPath, SITE_URL } from '../shared/site'
import { draw, sheet, type ChartEvent } from './chart'
import { MAX, mapPath, ofContinent, rangeWords, search, sentence, type Entry, type Spans } from './spans'

/** What the page opens on: six that were all on record at once, on four continents, states and a people. */
const EXAMPLE = ['roman-empire', 'parthian-empire', 'han-dynasty', 'kingdom-of-axum', 'teotihuacan', 'hopewell']
const CONTINENTS = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania']
const slug = (c: string) => c.toLowerCase().replace(' ', '-')
/** A list longer than this shows its first matches only. */
const LISTED = 30

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = $<HTMLInputElement>('cp-find'), list = $('cp-list'), chips = $('cp-chips')
const region = $<HTMLSelectElement>('cp-region'), message = $('cp-message'), say = $('cp-say'), about = $('cp-about')
const chart = document.querySelector<SVGSVGElement>('#cp-chart')!

const events: ChartEvent[] = sortedEvents.filter((e) => e.sources.length).map((e) => ({ id: e.id, year: e.year, label: e.label, major: e.tier === 'major' }))
let data: Spans
let byId = new Map<string, Entry>()
/** What is drawn: a continent's rows, or the picks. */
let picked: Entry[] = []
let continent: string | null = null

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...kids)
  return node
}
const kindWords = (e: Entry) => (e.kind === 'people' ? 'People' : 'State')

function note(words: string) {
  message.replaceChildren()
  if (words) {
    const p = el('p', {}, words)
    message.append(p)
    setLines(p)
  }
}

// ── The address ───────────────────────────────────────────────────────────

function readAddress() {
  const q = new URLSearchParams(location.search)
  continent = CONTINENTS.find((c) => slug(c) === q.get('region')) ?? null
  let words = ''
  if (q.has('region') && !continent) words = `We know no continent called "${q.get('region')}", so the example is shown.`
  if (continent) picked = ofContinent(data.entries, continent, wellKnown).shown
  else {
    const who = q.get('who')
    const asked = who === null ? EXAMPLE : [...new Set(who.split(',').filter(Boolean))]
    const known = asked.flatMap((id) => byId.get(id) ?? [])
    const unknown = asked.filter((id) => !byId.has(id))
    picked = known.slice(0, MAX)
    if (who !== null && unknown.length) words = `Nothing here is called "${unknown.join('" or "')}" in the address. It may be mistyped or renamed, so search for it by name.`
    else if (known.length > MAX) words = `The address names more than six, so only the first six are shown.`
  }
  note(words)
}

function choose(ids: string[] | null, next: string | null = null) {
  const query = next ? `?region=${slug(next)}` : ids ? `?who=${ids.join(',')}` : ''
  history.pushState(null, '', location.pathname + query)
  readAddress()
  render()
}

// ── The picker ────────────────────────────────────────────────────────────

let found: Entry[] = []
let active = -1

function mark(i: number) {
  active = i
  ;[...list.children].forEach((o, k) => o.setAttribute('aria-selected', String(k === i)))
  const on = list.children[i]
  if (on) { input.setAttribute('aria-activedescendant', on.id); on.scrollIntoView({ block: 'nearest' }) }
  else input.removeAttribute('aria-activedescendant')
}

function shut() {
  list.hidden = true
  input.setAttribute('aria-expanded', 'false')
  mark(-1)
}

function suggest() {
  const all = search(data.entries, input.value)
  found = all.slice(0, LISTED)
  list.replaceChildren(...found.map((e, i) => {
    const chosen = !continent && picked.includes(e)
    const li = el('li', { id: `cp-o${i}` },
      el('span', { className: 'cp-o-name' }, e.name),
      el('span', { className: 'cp-o-more' }, `${kindWords(e)}, ${e.continent}, ${rangeWords([e.spans[0][0], e.spans.at(-1)![1]])}${chosen ? ', picked' : ''}`))
    li.setAttribute('role', 'option')
    li.addEventListener('click', () => add(e))
    return li
  }))
  list.hidden = !found.length
  input.setAttribute('aria-expanded', String(!!found.length))
  $('cp-count').textContent = !input.value.trim() ? '' : !all.length ? 'No state or people has that name.'
    : all.length > LISTED ? `${all.length} names match, and the first ${LISTED} are listed.` : `${all.length} ${all.length === 1 ? 'name matches' : 'names match'}.`
  mark(found.length ? 0 : -1)
}

function add(e: Entry) {
  const now = continent ? [] : picked.map((p) => p.id)
  if (now.includes(e.id)) { note(`${e.name} is already one of the picked names.`); return }
  if (now.length >= MAX) { note('Six is the most that fit. Remove one to add another.'); shut(); return }
  input.value = ''
  $('cp-count').textContent = ''
  shut()
  choose([...now, e.id])
}

input.addEventListener('input', suggest)
input.addEventListener('keydown', (ev) => {
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault()
    if (list.hidden) { suggest(); return }
    mark((active + (ev.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length)
  } else if (ev.key === 'Enter') {
    ev.preventDefault()
    if (!list.hidden && found[active]) add(found[active])
  } else if (ev.key === 'Escape') {
    ev.preventDefault()
    if (list.hidden) { input.value = ''; $('cp-count').textContent = '' } else shut()
  }
})
input.addEventListener('blur', shut)
// A press on the list must not take the focus off the box, or the list shuts before the click.
list.addEventListener('mousedown', (ev) => ev.preventDefault())

region.addEventListener('change', () => choose(region.value ? null : [], CONTINENTS.find((c) => slug(c) === region.value) ?? null))
$('cp-example').addEventListener('click', () => choose(null))
$('cp-clear').addEventListener('click', () => { choose([]); input.focus() })

// ── What is shown ─────────────────────────────────────────────────────────

function table() {
  const cell = <K extends 'th' | 'td'>(tag: K, role: string, ...kids: (Node | string)[]) => {
    const node = el(tag, {}, ...kids)
    node.setAttribute('role', role)
    return node
  }
  const line = (...kids: (Node | string)[]) => el('span', { className: 'cp-line' }, ...kids)
  $('cp-rows').replaceChildren(...picked.map((e) => {
    const name = cell('th', 'rowheader',
      el('a', { href: mapPath(e), ariaLabel: `${e.name} on the map` }, e.name),
      line(`${kindWords(e)}, ${e.continent}`),
      line(e.certainty === 'disputed' ? 'Disputed' : e.certainty === 'approximate' ? 'Approximate' : e.certainty ? 'Simply drawn' : 'From Cliopatria'),
      ...(e.record ? [el('a', { href: recordPath('peoples', e.record), ariaLabel: `Record page of ${e.name}` }, 'Record page')] : []))
    name.scope = 'row'
    const tr = el('tr', {}, name, cell('td', 'cell', ...e.spans.map(([a, b, d]) => line(`${rangeWords([a, b])}${d ? ', disputed' : ''}`))))
    tr.setAttribute('role', 'row')
    return tr
  }))
}

function paint() {
  const width = Math.floor($('cp-frame').clientWidth)
  if (!picked.length || !width) return
  const d = draw(picked, events, width)
  chart.setAttribute('width', String(width))
  chart.setAttribute('height', String(d.height))
  chart.setAttribute('viewBox', `0 0 ${width} ${d.height}`)
  chart.innerHTML = d.body
  // The list holds every event of these years, whatever room the chart had to name them.
  $('cp-events').replaceChildren(...events.filter((e) => e.year >= d.from && e.year <= d.to).map((e) => el('li', {}, el('a', { href: recordPath('events', e.id) }, el('span', { className: 'cp-year' }, formatYear(e.year)), ' ', el('span', {}, e.label)))))
}

function render() {
  region.value = continent ? slug(continent) : ''
  chips.replaceChildren(...(continent ? [] : picked.map((e) => {
    const button = el('button', { type: 'button', className: 'btn cp-chip', ariaLabel: `Remove ${e.name}` }, el('span', {}, e.name), el('span', { className: 'cp-x', ariaHidden: 'true' }))
    button.addEventListener('click', () => { choose(picked.filter((p) => p !== e).map((p) => p.id)); input.focus() })
    return el('li', {}, button)
  })))
  if (continent) {
    const { total } = ofContinent(data.entries, continent, wellKnown)
    about.textContent = `${continent} has ${total} states and peoples here. These ${picked.length} are the names the map puts first, then the longest on record. ${total - picked.length} are not shown, and you can pick any of them by name.`
  } else about.textContent = ''
  say.textContent = sentence(picked)
  setLines(say)
  if (about.textContent) setLines(about)
  $('cp-results').hidden = !picked.length
  $<HTMLButtonElement>('cp-clear').disabled = !picked.length
  table()
  paint()
}

function save(name: string, type: string, body: string) {
  const a = el('a', { href: URL.createObjectURL(new Blob([body], { type: `${type};charset=utf-8` })), download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
const address = () => SITE_URL + location.pathname + (continent ? `?region=${slug(continent)}` : `?who=${picked.map((e) => e.id).join(',')}`)
$('cp-csv').addEventListener('click', () => save('timeline-compare.csv', 'text/csv', csv(
  ['name', 'id', 'kind', 'continent', 'from', 'to', 'certainty', 'map', 'record'],
  picked.flatMap((e) => e.spans.map(([from, to, disputed]) => [
    e.name, e.id, e.kind, e.continent, from, to, disputed ? 'disputed' : e.certainty ?? 'cliopatria',
    SITE_URL + mapPath(e), e.record ? SITE_URL + recordPath('peoples', e.record) : '',
  ])),
)))
$('cp-svg').addEventListener('click', () => save('timeline-compare.svg', 'image/svg+xml',
  sheet(picked, events, Math.max(720, Math.floor($('cp-frame').clientWidth) + 48), sentence(picked), address())))

async function load() {
  const retry = $('cp-retry')
  retry.hidden = true
  say.textContent = 'Loading the years of every state and people.'
  try {
    const res = await fetch('/map-data/spans.json')
    if (!res.ok) throw new Error(`${res.status} spans`)
    data = await res.json()
    byId = new Map(data.entries.map((e) => [e.id, e]))
    await document.fonts.ready
    $('cp-tool').hidden = false
    readAddress()
    render()
    let width = innerWidth
    addEventListener('resize', () => {
      if (innerWidth === width) return
      width = innerWidth
      paint()
      setLines(say)
    })
    addEventListener('popstate', () => { shut(); readAddress(); render() })
  } catch (err) {
    console.error(err)
    say.textContent = 'The years could not be loaded just now.'
    retry.hidden = false
  }
}
$('cp-retry').addEventListener('click', load)
keepLines('.m-lede, .m-text p, .cp-help, .site-foot p')
void load()
