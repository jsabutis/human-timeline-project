import gsap from 'gsap'
import { setCites, setLines } from '../shared/lines'
import '../shared/wipe'
import { Timeline, MAX_PPY } from './timeline'
import {
  sortedEvents, formatYear, splitTitle, whenText, type Source, type TimelineEvent, TIMELINE_END, TIMELINE_START,
} from '../data/events'
import { fixPath, recordPath } from '../shared/site'
import { split } from '../shared/wiki'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

const tl = new Timeline($<HTMLCanvasElement>('ruler'))
tl.pulse = !reduced
tl.momentum = !reduced

// ── Readout and scale: one driver, every view change ───────────────────────

const yearEl = $('readout-year')
const agoEl = $('readout-ago')
const spanEl = $('stat-span')
const scaleEl = $('stat-scale')
const n = (v: number) => Math.round(v).toLocaleString('en-US')

/** There is no year 0, so a BC year is one closer. Dates before 3000 BC are never exact: hundreds will do. */
function agoText(year: number) {
  const exact = Math.round(TIMELINE_END - (year < 0 ? year + 1 : year))
  const a = year < -3000 ? Math.round(exact / 100) * 100 : exact
  return a <= 0 ? 'this year' : a === 1 ? '1 year ago' : `${n(a)} years ago`
}

let hashTimer = 0
tl.onChange = () => {
  const y = tl.centerYear
  // round the dial to the finest unit the scale can resolve
  const step = tl.ppy >= 4 ? 1 : tl.ppy >= 0.4 ? 10 : tl.ppy >= 0.04 ? 100 : 1000
  const shown = Math.round(y / step) * step
  yearEl.textContent = formatYear(shown)
  agoEl.textContent = agoText(shown)
  spanEl.textContent = `${n(Math.min(tl.span, 102026))} years`
  scaleEl.textContent = tl.ppy >= 1 ? `1 year = ${n(tl.ppy)} px` : `1 px = ${n(1 / tl.ppy)} years`
  clearTimeout(hashTimer)
  hashTimer = window.setTimeout(writeHash, 400)
}

// ── Panel ───────────────────────────────────────────────────────────────────

const panel = $('panel')
const panelBody = $('panel-body')
// One line for human remains. It takes the style of the how-sure line and sits under the name,
// where a scrolling panel still shows it. The title's gap above it already serves, so only the gap below is set.
$('panel-title').after(Object.assign(document.createElement('p'), { id: 'panel-remains', className: 'panel-how', hidden: true }))
let pinned: TimelineEvent | null = null

/** Each link reads as the site, then the page. */
function sourceItem(s: Source) {
  const { site, page } = splitTitle(s.title)
  const li = document.createElement('li')
  const a = document.createElement('a')
  a.href = s.url
  const cite = Object.assign(document.createElement('span'), { className: 'source' })
  if (site) cite.append(Object.assign(document.createElement('span'), { className: 'source-site', textContent: site }), ' ')
  cite.append(Object.assign(document.createElement('span'), { className: 'source-page', textContent: page }))
  a.append(cite)
  li.append(a)
  return li
}

function showSources(ev: TimelineEvent) {
  const { sources, further } = split(ev.sources, ev.reading)
  $('panel-sources').hidden = !sources.length && !further.length
  $('panel-source-head').hidden = !sources.length
  $('panel-reading-head').hidden = !further.length
  $('panel-source-list').replaceChildren(...sources.map(sourceItem))
  $('panel-reading-list').replaceChildren(...further.map(sourceItem))
}

/** What the words of a date leave out: whether it is doubt or duration, and how sure it is. */
function howSure({ when }: TimelineEvent) {
  if (!when || when.kind === 'unknown') return ''
  const says = {
    range: 'This is one date, somewhere between those two years.',
    span: 'It lasted through all of those years.',
    minimum: 'It may well be much older than that.',
    about: '',
  }[when.kind]
  const sure = {
    good: '',
    approximate: 'This date is approximate and should be read as an estimate.',
    disputed: 'Researchers still argue about the date of this entry.',
  }[when.certainty]
  const off = when.from! < TIMELINE_START ? 'Its bar runs off the start of this line.' : ''
  return [says, sure, off].filter(Boolean).join(' ')
}

/** How long ago, hedged as the date is. An unknown age gets none. */
function panelAgo(ev: TimelineEvent) {
  const kind = ev.when?.kind
  const text = agoText(kind === 'minimum' ? ev.when!.to! : ev.year)
  return kind === 'unknown' ? '' : kind === 'minimum' ? `at least ${text}` : kind === 'about' ? `about ${text}` : text
}

/** setLines keeps the first words an element had, so each new text gets a new element. */
function write(id: string, text: string) {
  const e = $(id).cloneNode(false) as HTMLElement
  e.textContent = text
  $(id).replaceWith(e)
  return e
}

function showPanel(ev: TimelineEvent | null) {
  if (!ev) {
    document.body.classList.remove('has-panel')
    if (panel.hidden) return
    if (reduced) { panel.hidden = true; return }
    gsap.fromTo(panel, { clipPath: 'inset(0% 0 0 0)' }, {
      clipPath: 'inset(100% 0 0 0)', duration: 0.35, ease: 'expo.in',
      onComplete: () => { panel.hidden = true },
    })
    return
  }
  document.body.classList.add('has-panel')
  const year = write('panel-year', whenText(ev))
  $('panel-ago').textContent = panelAgo(ev)
  // words for a date take a line of their own, with how long ago under them
  year.parentElement!.classList.toggle('in-words', !!ev.when)
  const how = write('panel-how', howSure(ev))
  how.hidden = !how.textContent
  const title = write('panel-title', ev.label)
  const desc = write('panel-desc', ev.desc)
  const r = ev.remains
  const found = write('panel-remains', r ? `${r.one}. ${r.site}.${r.found ? ` Found ${r.found}.` : ''}` : '')
  found.hidden = !r
  // Today has no page of its own
  $('panel-record').hidden = !ev.sources.length
  $<HTMLAnchorElement>('panel-record').href = recordPath('events', ev.id)
  showSources(ev)
  $<HTMLAnchorElement>('panel-map').href = `/#y=${ev.year}`
  $<HTMLAnchorElement>('panel-fix').href = fixPath(ev.label)
  $('panel-count').textContent = `Event ${sortedEvents.indexOf(ev) + 1} of ${sortedEvents.length}`
  if (panel.hidden) panel.hidden = false, panel.dataset.fresh = '1'
  setLines(year, how, title, desc, found)
  setCites(...panel.querySelectorAll<HTMLElement>('.source'))
  panelBody.scrollTop = 0
  // a long description scrolls, so the keyboard needs to reach it
  const more = panelBody.scrollHeight > panelBody.clientHeight
  panel.classList.toggle('has-more', more)
  const count = split(ev.sources).sources.length
  $('panel-cite').hidden = !more || !count
  $('panel-cite').textContent = count === 1 ? '1 source' : `${count} sources`
  if (more) panelBody.tabIndex = 0
  else panelBody.removeAttribute('tabindex')
  if (panel.dataset.fresh) {
    delete panel.dataset.fresh
    if (!reduced) {
      // the clip is cleared afterwards so it cannot cut off a focus ring
      gsap.fromTo(panel, { clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)', duration: 0.6, ease: 'expo.out', clearProps: 'clipPath' })
      gsap.fromTo(panel.children, { y: 10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, stagger: 0.04, ease: 'expo.out' })
    }
  }
}

function pin(ev: TimelineEvent | null, fly = false) {
  pinned = ev
  tl.selected = ev
  tl.invalidate()
  showPanel(ev)
  if (ev && fly) {
    const v = tl.viewFor(ev)
    tl.flyTo(v.center, v.ppy)
  }
  writeHash()
}

tl.onHover = ev => {
  if (matchMedia('(hover: hover)').matches) showPanel(ev ?? pinned)
}
tl.onPick = ev => pin(ev, false)
$('panel-cite').addEventListener('click', () => {
  $('panel-sources').scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
  panel.querySelector<HTMLElement>('.panel-sources a')?.focus({ preventScroll: true })
})
$('panel-close').addEventListener('click', () => { pin(null); $('line').focus() })

// ── Stepping between events ────────────────────────────────────────────────

function step(dir: 1 | -1) {
  const ref = pinned?.year ?? tl.centerYear
  const list = dir > 0 ? sortedEvents : [...sortedEvents].reverse()
  const idx = pinned ? list.indexOf(pinned) : -1
  const next = pinned
    ? list[idx + 1]
    : list.find(e => (dir > 0 ? e.year > ref + 0.5 / tl.ppy : e.year < ref - 0.5 / tl.ppy))
  if (next) pin(next, true)
}

// ── Controls + keyboard ────────────────────────────────────────────────────

const zoomBy = (f: number) => {
  const target = Math.max(tl.minPPY, Math.min(MAX_PPY, tl.ppy * f))
  if (reduced) { tl.zoomTo(target); return }
  const p = { z: Math.log(tl.ppy) }
  gsap.killTweensOf(tl)
  gsap.to(p, { z: Math.log(target), duration: 0.6, ease: 'expo.out', onUpdate: () => tl.zoomTo(Math.exp(p.z)) })
}
const fit = () => tl.flyTo(tl.xToYear(tl.width / 2), tl.minPPY, { duration: 1.1 })

$('btn-prev').addEventListener('click', () => step(-1))
$('btn-next').addEventListener('click', () => step(1))
$('btn-in').addEventListener('click', () => zoomBy(2))
$('btn-out').addEventListener('click', () => zoomBy(0.5))
$('btn-fit').addEventListener('click', () => { tl.ppy > tl.minPPY * 1.001 && fit() })

const line = $('line')
line.addEventListener('keydown', e => {
  if (tl.locked || e.metaKey || e.ctrlKey || e.altKey) return
  const w = tl.width
  const map: Record<string, () => void> = {
    ArrowLeft: () => tl.panBy(-w * 0.2),
    ArrowRight: () => tl.panBy(w * 0.2),
    '+': () => zoomBy(1.6), '=': () => zoomBy(1.6),
    '-': () => zoomBy(1 / 1.6), _: () => zoomBy(1 / 1.6),
    '[': () => step(-1), ']': () => step(1),
    ',': () => step(-1), '.': () => step(1),
    '0': fit,
    Home: () => pin(sortedEvents[0], true),
    End: () => pin(sortedEvents[sortedEvents.length - 1], true),
    Escape: () => pin(null),
    Enter: () => { if (!pinned) step(1) },
  }
  const fn = map[e.key]
  if (fn) { e.preventDefault(); hint(); fn() }
})

// ── Hint ───────────────────────────────────────────────────────────────────

const hintEl = $('hint')
let hinted = false
function hint() { if (!hinted) { hinted = true; hintEl.classList.add('gone') } }
tl.onUserInput = hint
gsap.delayedCall(7, hint)

// ── URL hash: share a view or an event ─────────────────────────────────────

function writeHash() {
  if (tl.locked) return
  const h = pinned
    ? `#e=${pinned.id}`
    : `#y=${Math.round(tl.centerYear)}&z=${tl.ppy.toPrecision(3)}`
  if (location.hash !== h) history.replaceState(null, '', h)
}

function readHash(): { ev?: TimelineEvent; y?: number; z?: number } {
  const p = new URLSearchParams(location.hash.slice(1))
  const e = p.get('e')
  if (e) {
    const ev = sortedEvents.find(x => x.id === e)
    if (ev) return { ev }
  }
  const y = Number(p.get('y')), z = Number(p.get('z'))
  if (p.has('y') && Number.isFinite(y) && Number.isFinite(z) && z > 0) return { y, z }
  return {}
}

window.addEventListener('hashchange', () => {
  const h = readHash()
  if (h.ev && h.ev !== pinned) pin(h.ev, true)
})

// ── The pull-back: open at this year, recede to all of human time ──────────

async function intro() {
  const h = readHash()
  await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 900))])
  tl.invalidate()

  if (h.y !== undefined && h.z !== undefined) {
    tl.ppy = Math.max(tl.minPPY, Math.min(MAX_PPY, h.z))
    tl.centerYear = h.y
    tl.clamp()
    tl.bracketP = 1
    return
  }

  const land = () => {
    if (h.ev) pin(h.ev, true)
  }

  if (reduced) {
    tl.fitAll(); tl.bracketP = 1; tl.invalidate(); land(); return
  }

  // start: one year is 107 px, today at the right edge
  tl.locked = true
  tl.ppy = MAX_PPY
  tl.centerYear = TIMELINE_END
  tl.clamp()
  const anchorX = () => tl.yearToX(TIMELINE_END)
  const p = { z: Math.log(MAX_PPY) }
  const head = document.querySelector('.site-head')
  const bottom = document.querySelectorAll('.scale, .controls, .hint')
  gsap.set([head, ...bottom], { opacity: 0 })
  gsap.timeline({
    onComplete: () => { tl.locked = false; land() },
  })
    .to(p, {
      z: Math.log(tl.minPPY),
      duration: h.ev ? 1.3 : 1.7,
      ease: 'expo.inOut',
      delay: 0.15,
      onUpdate: () => { tl.zoomTo(Math.exp(p.z), anchorX()) },
    })
    .to(tl, { bracketP: 1, duration: 0.8, ease: 'expo.out', onUpdate: () => tl.invalidate() }, '-=0.3')
    .to([head, ...bottom], { opacity: 1, duration: 0.8, stagger: 0.06, ease: 'expo.out' }, '-=1.1')
}

intro()
