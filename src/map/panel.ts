// The side panel: facts about the picked area, site or route, a moment, or the layers.
// It draws what it is handed; main.ts decides what is picked.
import { split } from '../shared/wiki'
import gsap from 'gsap'
import { formatYear } from '../data/events'
import type { Moment } from '../data/moments'
import { setLines } from '../shared/lines'
import { fixPath, recordPath, type RecordKind } from '../shared/site'
import type { Contemporary } from './alive'
import type { LayerId } from './layers'
import type { Nearby } from './nearby'

export interface Source { title: string; url: string }
/** One area alive now, by record index. */
export interface Listed { i: number; name: string }
export interface AreaView {
  kind: 'area'; year: number; people: boolean; name: string
  /** a people's file name, which names its record page. States have none */
  id?: string
  facts: string[]; desc: string; sure: string
  /** peoples and states on the same land */
  here: Listed[]
  others: Contemporary[]; sources: Source[]; reading?: Source[]
}
/** A moment on the year control, or the plain year after moving on from one. */
export interface MomentView {
  kind: 'moment'; year: number
  /** null once the reader has moved the year away from it */
  moment: Moment | null
  /** the names in its title, on the map now */
  who: Listed[]
  before: Moment | null; after: Moment | null
  events: Nearby[]; peoples: Listed[]; states: Listed[]
}
/** A World Heritage site. The text arrives after the mark, so it may still be on its way. */
export interface SiteView {
  kind: 'site'; id: number; name: string; facts: string[]; desc: string; note: string
  year: number; here: Listed[]; sources: Source[]; reading?: Source[]
}
export interface RouteView { kind: 'route'; id: string; name: string; facts: string[]; desc: string; sure: string; sources: Source[]; reading?: Source[] }
/** Named human remains. `id` is the record's file name, `one` the word for one of the group. */
export interface RemainsView {
  kind: 'remains'; id: string; name: string; one: string; year: number
  /** the date in words, then the site and the year found */
  when: string; where: string; desc: string
  /** peoples on this land in the year */
  here: Listed[]; sources: Source[]; reading?: Source[]
}
/** Several things lie under one press. */
export interface SpotView { kind: 'spot'; year: number; areas: Listed[]; routes: Listed[]; sites: SiteRow[]; remains: SiteRow[] }
/** A World Heritage site, or human remains when `remains` is set. */
export interface SiteRow { i: number; id: number | string; name: string; meta: string; remains?: true }
export interface LayerRow { id: LayerId; name: string; note: string; on: boolean; state: 'ready' | 'loading' | 'failed'; credits: Source[] }
/** `count` is how many sites and remains can be searched for. */
export interface LayersView { kind: 'layers'; layers: LayerRow[]; routes: { i: number; name: string; meta: string }[]; count: number }
export type View = AreaView | MomentView | SiteView | RouteView | RemainsView | SpotView | LayersView
const KICKER: Record<View['kind'], string> = {
  area: '', moment: 'Moment', site: 'World Heritage site', route: 'Movement', remains: 'Human remains', spot: 'At this spot', layers: 'On the map',
}

export interface Actions {
  pick: (record: number) => void
  moment: (m: Moment) => void
  site: (index: number) => void
  route: (index: number) => void
  remains: (index: number) => void
  layer: (id: LayerId, on: boolean) => void
  find: (query: string) => SiteRow[]
}

const n = (v: number) => Math.round(v).toLocaleString('en-US')

function record(kind: RecordKind, id: string) {
  const a = el('a', 'panel-record', 'Record and citation')
  a.href = a.dataset.key = recordPath(kind, id)
  return a
}

function fix(name: string) {
  const a = el('a', 'panel-record', 'Suggest a fix')
  a.href = a.dataset.key = fixPath(name)
  return a
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

/** Keeps a name on one line by shrinking it, down to a size that still reads well. */
function fit(e: HTMLElement, min = 13) {
  e.style.fontSize = e.style.whiteSpace = ''
  if (!e.clientWidth || e.scrollWidth <= e.clientWidth) return
  let size = parseFloat(getComputedStyle(e).fontSize)
  while (size > min && e.scrollWidth > e.clientWidth) e.style.fontSize = `${size -= 0.5}px`
  if (e.scrollWidth > e.clientWidth) { e.style.whiteSpace = 'normal'; setLines(e) }
}

function away(km: number) {
  return km < 100 ? 'under 100 km away' : `about ${n(Math.round(km / 100) * 100)} km away`
}

export class Panel {
  private shown = ''
  private subject = ''
  private allOpen = false
  private query = ''
  private closing = false
  private view: View | null = null
  private root: HTMLElement
  private body: HTMLElement
  private kicker: HTMLElement
  private reduced: boolean
  private actions: Actions

  constructor(root: HTMLElement, reduced: boolean, actions: Actions) {
    this.root = root
    this.reduced = reduced
    this.actions = actions
    this.body = root.querySelector<HTMLElement>('.panel-body')!
    this.kicker = root.querySelector<HTMLElement>('.panel-kicker')!
  }

  focusTitle() {
    this.root.scrollTop = 0
    this.body.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }

  /** Draws the view. The same facts twice are left alone, so focus and scroll stay put. */
  show(view: View) {
    const fresh = this.root.hidden || this.closing
    const sig = JSON.stringify(view)
    if (!fresh && sig === this.shown) return
    const subject = view.kind === 'area' ? view.name : view.kind === 'site' || view.kind === 'route' || view.kind === 'remains' ? `${view.kind} ${view.id}` : view.kind === 'moment' ? `moment ${view.moment?.year ?? ''}` : view.kind
    const same = !fresh && subject === this.subject
    const focused = document.activeElement as HTMLElement | null
    const key = focused && this.body.contains(focused) ? focused.dataset.key ?? '' : null
    const scroll = this.root.scrollTop
    this.view = view
    this.shown = sig
    this.subject = subject

    this.kicker.textContent = view.kind === 'area' ? (view.people ? 'A people' : 'A state') : view.kind === 'moment' && !view.moment ? 'This year'
      : view.kind === 'remains' ? `${view.one} remains` : KICKER[view.kind]
    this.body.replaceChildren(...this.draw(view))
    if (fresh) {
      gsap.killTweensOf([this.root, ...this.root.children])
      this.closing = false
      this.root.hidden = false
    }
    this.layout()
    this.root.scrollTop = same ? scroll : 0
    if (key !== null) {
      const next = [...this.body.querySelectorAll<HTMLElement>('[data-key]')].find((e) => e.dataset.key === key)
      if (next) next.focus({ preventScroll: true })
      else this.body.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
    }
    if (fresh && !this.reduced) {
      gsap.fromTo(this.root, { clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0% 0 0 0)', duration: 0.6, ease: 'expo.out', clearProps: 'clipPath' })
      gsap.fromTo(this.body.children, { y: 10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, stagger: 0.04, ease: 'expo.out', clearProps: 'transform,opacity' })
    }
  }

  /** Breaks prose and fits names to the width the panel has now. */
  layout() {
    if (this.root.hidden) return
    this.body.querySelectorAll<HTMLElement>('.fit').forEach((e) => fit(e))
    setLines(...this.body.querySelectorAll<HTMLElement>('.prose'))
  }

  hide() {
    this.shown = this.subject = ''
    this.view = null
    if (this.root.hidden) return
    gsap.killTweensOf([this.root, ...this.root.children])
    if (this.reduced) { this.root.hidden = true; return }
    this.closing = true
    gsap.fromTo(this.root, { clipPath: 'inset(0% 0 0 0)' }, {
      clipPath: 'inset(100% 0 0 0)', duration: 0.35, ease: 'expo.in', clearProps: 'clipPath',
      onComplete: () => { this.root.hidden = true; this.closing = false },
    })
  }

  private draw(v: View): HTMLElement[] {
    switch (v.kind) {
      case 'area': return this.area(v)
      case 'moment': return this.moment(v)
      case 'site': return this.site(v)
      case 'route': return this.route(v)
      case 'remains': return this.remains(v)
      case 'spot': return this.spot(v)
      case 'layers': return this.layers(v)
    }
  }

  private title(text: string) {
    const h = el('h2', `panel-title ${text.length > 30 ? 'is-long prose' : 'fit'}`, text)
    h.id = 'panel-title'
    h.tabIndex = -1
    return h
  }

  private area(v: AreaView) {
    const facts = el('p', 'panel-facts')
    facts.append(...v.facts.map((t) => el('span', 'fit', t)))
    const out: HTMLElement[] = [this.title(v.name), facts]
    if (v.desc) out.push(el('p', 'panel-desc prose', v.desc))
    out.push(el('p', 'panel-sure prose', v.sure))
    // states have no record page
    if (v.id) out.push(record('peoples', v.id), fix(v.name))
    if (v.here.length) out.push(this.sameLand('On the same land', v.year, v.here))

    const alive = el('div', 'panel-part')
    alive.append(el('h3', '', 'Alive at the same time'), el('p', 'panel-asof', `In ${formatYear(v.year)}`))
    if (v.others.length) {
      alive.append(this.list(v.others.map((o) => this.row(`other:${o.name}`, o.name, `${o.continent}, ${away(o.km)}`, () => this.actions.pick(o.i)))))
    } else alive.append(el('p', 'panel-note prose', 'No other continent has a record here.'))
    alive.append(el('p', 'panel-note prose', 'Blank means no record, not nobody.'))

    return [...out, alive, this.sources(v.sources, v.reading)]
  }

  private sources(list: Source[], reading?: Source[]) {
    const sources = el('div', 'panel-part')
    const { sources: cited, further } = split(list, reading)
    const rows = (of: Source[]) => this.list(of.map((s) => {
      const a = el('a', 'panel-row panel-source')
      a.href = a.dataset.key = s.url
      // "Wikipedia: Sumer" reads as the site, then the page, each on its own line.
      const [, site, page = s.title] = /^([^:]+): (.+)$/.exec(s.title) ?? []
      if (site) a.append(el('span', 'row-meta fit', site))
      a.append(el('span', `source-title ${page.split(' ').length < 10 ? 'fit' : 'prose'}`, page))
      return a
    }))
    if (cited.length) sources.append(el('h3', '', 'Sources'), rows(cited))
    if (further.length) sources.append(el('h4', '', 'Further reading'), rows(further))
    return sources
  }

  private facts(list: string[]) {
    const p = el('p', 'panel-facts')
    p.append(...list.map((t) => el('span', 'fit', t)))
    return p
  }

  private part(title: string, ...rest: HTMLElement[]) {
    const d = el('div', 'panel-part')
    d.append(el('h3', '', title), ...rest)
    return d
  }

  private sameLand(title: string, year: number, areas: Listed[]) {
    return this.part(`${title} in ${formatYear(year)}`, this.list(areas.map((a) => this.row(`here:${a.name}`, a.name, '', () => this.actions.pick(a.i)))))
  }

  private site(v: SiteView) {
    const out: HTMLElement[] = [this.title(v.name), this.facts(v.facts)]
    if (v.desc) out.push(el('p', 'panel-desc prose', v.desc))
    out.push(el('p', 'panel-sure prose', v.note))
    if (v.here.length) out.push(this.sameLand('On this land', v.year, v.here))
    return [...out, this.sources(v.sources, v.reading), fix(v.name)]
  }

  private route(v: RouteView) {
    return [this.title(v.name), this.facts(v.facts), el('p', 'panel-desc prose', v.desc), el('p', 'panel-sure prose', v.sure), record('routes', v.id), fix(v.name), this.sources(v.sources, v.reading)]
  }

  private remains(v: RemainsView) {
    return [this.title(v.name), this.facts([v.when, v.where]), el('p', 'panel-desc prose', v.desc),
      ...(v.here.length ? [this.sameLand('On this land', v.year, v.here)] : []), this.sources(v.sources, v.reading), record('events', v.id), fix(v.name)]
  }

  private siteRow(s: SiteRow) {
    return this.row(`${s.remains ? 'remains' : 'site'}:${s.id}`, s.name, s.meta, () => (s.remains ? this.actions.remains(s.i) : this.actions.site(s.i)))
  }

  private spot(v: SpotView) {
    const n = v.sites.length
    const out: HTMLElement[] = [this.title(n > 1 && !v.remains.length ? `${n} World Heritage sites` : 'Pick one to read')]
    if (n > 6) out.push(el('p', 'panel-sure prose', 'Zoom in and the marks move apart, so each can be pressed.'))
    if (v.areas.length) out.push(this.sameLand('On this land', v.year, v.areas))
    if (v.routes.length) out.push(this.part('Movements', this.list(v.routes.map((r) => this.row(`route:${r.name}`, r.name, '', () => this.actions.route(r.i))))))
    if (v.remains.length) out.push(this.part('Human remains', this.list(v.remains.map((s) => this.siteRow(s)))))
    if (n) out.push(this.part('World Heritage', this.list(v.sites.map((s) => this.siteRow(s)))))
    return out
  }

  private layers(v: LayersView) {
    const switches = this.list(v.layers.map((l) => {
      const row = el('div', 'layer'), label = el('label', 'layer-name'), box = el('input')
      box.type = 'checkbox'
      box.checked = l.on && l.state !== 'failed'
      box.disabled = l.state === 'failed'
      box.dataset.key = `layer:${l.id}`
      box.addEventListener('change', () => this.actions.layer(l.id, box.checked))
      const key = el('span', `key key-${l.id}`)
      key.setAttribute('aria-hidden', 'true')
      label.append(box, el('span', '', l.name), key)
      const note = l.state === 'failed' ? 'This layer could not be loaded just now.' : l.note
      const text = el('p', 'layer-note prose', note)
      text.id = `layer-${l.id}`
      box.setAttribute('aria-describedby', text.id)
      row.append(label, text)
      for (const c of l.credits) {
        const a = el('a', 'layer-credit', c.title)
        a.href = a.dataset.key = c.url
        row.append(a)
      }
      return row
    }))
    switches.classList.add('layers')

    const results = el('div', 'results'), status = el('p', 'panel-note prose')
    status.setAttribute('role', 'status')
    const label = el('label', 'find-label', 'Site, country or remains, such as Peru')
    const input = el('input', 'find')
    input.type = 'search'
    input.id = 'find-site'
    input.autocomplete = 'off'
    input.spellcheck = false
    input.value = this.query
    input.dataset.key = 'find'
    label.htmlFor = input.id
    const search = () => {
      this.query = input.value
      const found = this.query.trim() ? this.actions.find(this.query) : []
      const shown = found.slice(0, 40)
      status.textContent = !this.query.trim() ? '' : !found.length ? 'No site or remains has that name or country.'
        : found.length > shown.length ? `The first ${shown.length} of ${found.length} matches are listed here.` : `${found.length} ${found.length === 1 ? 'match was' : 'matches were'} found.`
      results.replaceChildren(...(shown.length ? [this.list(shown.map((s) => this.siteRow(s)))] : []))
      if (results.isConnected) this.layout()
    }
    input.addEventListener('input', search)
    const out: HTMLElement[] = [this.title('Layers')]
    if (v.count) { search(); out.push(this.part(`Find one of ${n(v.count)} sites and remains`, label, input, status, results)) }
    out.push(this.part('Shown on the map', switches))
    if (v.routes.length) out.push(this.part('All movements, oldest first', this.list(v.routes.map((r) => this.row(`route:${r.name}`, r.name, r.meta, () => this.actions.route(r.i))))))
    return out
  }

  private moment(v: MomentView) {
    const m = v.moment
    const out: HTMLElement[] = m
      ? [this.title(m.title), this.facts([formatYear(m.year)]), el('p', 'panel-desc prose', m.note),
        this.part('Find them on the map', this.list(v.who.map((a) => this.row(`who:${a.name}`, a.name, '', () => this.actions.pick(a.i)))))]
      : [this.title(formatYear(v.year))]

    const events = el('div', 'panel-part')
    events.append(el('h3', '', `Events near ${formatYear(v.year)}`))
    if (v.events.length) {
      events.append(this.list(v.events.map((e) => {
        const a = el('a', 'panel-row')
        a.href = `/line/#e=${e.slug}`
        a.dataset.key = `event:${e.slug}`
        a.append(el('span', 'row-meta', formatYear(e.year)), el('span', 'row-name fit', e.label))
        return a
      })))
    } else events.append(el('p', 'panel-note prose', 'The line has no event near this year.'))

    const all = el('details', 'panel-part')
    all.open = this.allOpen
    const summary = el('summary', 'panel-row', `Everyone on record in ${formatYear(v.year)}`)
    summary.dataset.key = 'all'
    all.append(summary)
    for (const [label, listed] of [['Peoples', v.peoples], ['States', v.states]] as const) {
      if (!listed.length) continue
      all.append(el('h4', '', label), this.list(listed.map((a) => this.row(`list:${a.name}`, a.name, '', () => this.actions.pick(a.i)))))
    }
    if (!v.peoples.length && !v.states.length) all.append(el('p', 'panel-note prose', 'Nothing is on record in this year.'))
    all.addEventListener('toggle', () => {
      if (this.view !== v) return
      this.allOpen = all.open
      if (all.open) this.layout()
    })

    const near = ([['Earlier', v.before], ['Later', v.after]] as const).flatMap(([when, to]) => {
      if (!to) return []
      const b = this.button(`step:${when}`, () => this.actions.moment(to))
      b.append(el('span', 'row-meta', `${when}, ${formatYear(to.year)}`), el('span', 'row-name fit', to.title))
      return [b]
    })
    return [...out, events, this.part('Other moments', this.list(near)), all]
  }

  private list(rows: HTMLElement[]) {
    const ul = el('ul', 'panel-list')
    ul.append(...rows.map((row) => { const li = el('li'); li.append(row); return li }))
    return ul
  }

  private button(key: string, press: () => void) {
    const b = el('button', 'panel-row')
    b.type = 'button'
    b.dataset.key = key
    b.addEventListener('click', press)
    return b
  }

  private row(key: string, name: string, meta: string, press: () => void) {
    const b = this.button(key, press)
    b.append(el('span', `row-name ${name.length > 34 ? 'prose' : 'fit'}`, name))
    if (meta) b.append(el('span', 'row-meta fit', meta))
    return b
  }
}
