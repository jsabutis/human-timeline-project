import gsap from 'gsap'
import { groups } from '../data/groups'
import { moments, wellKnown } from '../data/moments'
import { Coast, Finds, Heritage, Ice, Remains, Routes, type LayerId, type View } from './layers'
import { Shape, SvgContext, type Box } from './svg'

export type Path = number[]
export interface Base { v: number; w: number; h: number; sphere: Path; land: Path[]; lakes: Path[]; rivers: Path[]; graticule: Path[]; modern: Path[] }
export interface Entity {
  /** peoples only: the file name in data/peoples, which names the record page */
  id?: string
  name: string; group: string; shade: number; wiki?: string; certainty?: 'good' | 'approximate' | 'disputed'; desc?: string; sources?: { title: string; url: string }[]; reading?: { title: string; url: string }[] }
/** entity, from, to, area in square km, label x, label y, ring indexes, then for peoples: disputed, at sea */
export type MapRecord = [number, number, number, number, number, number, number[], number?, number?]
/** states.json and peoples.json share this shape */
export interface Layered { v: number; entities: Entity[]; records: MapRecord[]; rings: Path[] }

const C = {
  water: '#E9EEF0', land: '#F6F4EC', coast: '#767C7E', grid: '#DCE3E6', river: '#A9BAC1',
  edge: '#767C7E', ink: '#111111', modern: '#5C5C5C', paper: '#FAFAF8',
  shelf: '#E6DCC0', drowned: '#ABA68F', ice: '#FFFFFF', iceEdge: '#6F8791',
}
const SANS = `'Instrument', 'Helvetica Neue', Arial, sans-serif`
const MAX_ZOOM = 14
/** Before this year the sheet is drawn for its ice: rivers and lakes go under it. */
const ICE_AGE = -6000
/** Pixels per map unit when the whole sheet fills a 1,440 pixel window: a zoom of 1 for marks. */
const FULL = 1440 / 16384
const PATH_CACHE = 4000

/** Small states a reader will look for. They are named beside themselves, as small peoples are. */
const sought = new Set([...wellKnown, ...moments.flatMap((m) => m.names)])

const groupOf = new Map(groups.map((g) => [g.id, g]))

function pathOf(list: Path[], close: boolean) {
  const p = new Shape()
  for (const d of list) p.trace(d, close)
  return p
}

/** Keeps the map on screen, with room to slide it clear of whatever covers one side. */
function within(at: number, size: number, view: number, cover: number) {
  const mid = (view - size) / 2
  const [low, high] = size <= view ? [Math.min(mid, view - cover - size), mid] : [view - size - cover, 0]
  return Math.max(low, Math.min(high, at))
}

/** What lies under a point: an area by record, then sites, routes and remains by index. */
export interface Hit { area: number; sites: number[]; routes: number[]; remains: number[] }
export const NOTHING: Hit = { area: -1, sites: [], routes: [], remains: [] }

/** The stand-in that writes SVG, when that is what the map is drawn on. */
const asSvg = (ctx: unknown) => (ctx instanceof SvgContext ? ctx : null)

interface Layer { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }

export class World {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private under: Layer
  private over: Layer
  private dpr = 1
  private w = 0
  private h = 0
  /** screen pixels per map unit, and the screen position of the map's corner */
  private s = 0
  private tx = 0
  private ty = 0
  private dirty = true
  private layersDirty = true

  private base: Base | null = null
  /** states and peoples together */
  private data: Layered | null = null
  /** entities from this index on are peoples */
  private peopleFrom = 0
  private boxes = new Map<number, Box>()
  /** the box around the largest part only, so a far colony does not carry the name away */
  private cores = new Map<number, Box>()
  private hatches = new Map<string, CanvasPattern>()
  private shapes: Record<'sphere' | 'land' | 'lakes' | 'rivers' | 'graticule' | 'modern', Shape> | null = null
  private cache = new Map<number, Shape>()
  private widths = new Map<string, number>()
  /** points inside each people, and whether a people and a state share land, by "people:state" */
  private inside = new Map<number, [number, number][]>()
  private pairs = new Map<string, boolean>()
  /** record indexes alive now, in drawing order */
  private alive: number[] = []
  /** for each people alive now, the states that lie over part of it */
  private sharing: Map<number, number[]> = new Map()
  private last = 0

  /** the extra layers, each null until its file has arrived */
  coast: Coast | null = null
  ice: Ice | null = null
  finds: Finds | null = null
  routes: Routes | null = null
  heritage: Heritage | null = null
  /** shown with the dated finds */
  remains: Remains | null = null
  /** layers switched on */
  shown: Record<LayerId, boolean> = { heritage: true, routes: true, finds: true, coast: true, modern: false }
  /** the picked site, route or remains by index, and the other parts of that site */
  site = -1
  parts: number[] = []
  route = -1
  remain = -1
  private year = 500
  private coastStep = -1
  private iceStep = -1
  private iceAge = false
  pointed: Hit = NOTHING

  hovered = -1
  selected = -1
  /** room kept for the header and the time control */
  frame = { top: 0, bottom: 0 }
  private was = { mid: 0, fit: 1 }
  /** what the side panel or the phone sheet hides; the map may be moved that much further */
  private cover = { right: 0, bottom: 0 }
  onHover: (hit: Hit) => void = () => {}
  onPick: (hit: Hit) => void = () => {}

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    const layer = () => { const c = document.createElement('canvas'); return { canvas: c, ctx: c.getContext('2d')! } }
    this.under = layer()
    this.over = layer()
    this.bind()
    new ResizeObserver(() => this.resize()).observe(canvas)
    gsap.ticker.add(this.tick)
  }

  load(base: Base, states: Layered, peoples: Layered) {
    this.base = base
    const ne = states.entities.length, nr = states.rings.length
    const mine = peoples.records.map((r): MapRecord => [r[0] + ne, r[1], r[2], r[3], r[4], r[5], r[6].map((k) => k + nr), r[7], r[8]])
    this.data = {
      v: states.v,
      entities: [...states.entities, ...peoples.entities],
      records: [...states.records, ...mine].sort((a, b) => a[1] - b[1]),
      rings: [...states.rings, ...peoples.rings],
    }
    this.peopleFrom = ne
    this.cache.clear()
    this.boxes.clear()
    this.inside.clear()
    this.pairs.clear()
    this.last = states.records.reduce((m, r) => Math.max(m, r[2]), 0)
    this.shapes = {
      sphere: pathOf([base.sphere], true), land: pathOf(base.land, true), lakes: pathOf(base.lakes, true),
      rivers: pathOf(base.rivers, false), graticule: pathOf(base.graticule, false), modern: pathOf(base.modern, false),
    }
    this.s = 0
    this.resize()
  }

  /** Last year with borders on record. */
  get lastYear() { return this.last }
  get living() { return this.alive }
  get size() { return { w: this.base!.w, h: this.base!.h } }
  get entities() { return this.data!.entities }
  record(i: number) { return this.data!.records[i] }
  records() { return this.data!.records }
  entity(i: number) { return this.data!.entities[this.data!.records[i][0]] }
  isPeople(i: number) { return this.data!.records[i][0] >= this.peopleFrom }

  /** Redraws the ground only when its coast or ice has moved on a step. */
  private setGround() {
    const coast = this.coast && this.shown.coast ? this.coast.step(this.year) : -1
    const ice = this.ice && this.shown.coast ? this.ice.step(this.year) : -1
    const age = this.year < ICE_AGE
    if (coast === this.coastStep && ice === this.iceStep && age === this.iceAge) return
    this.coastStep = coast
    this.iceStep = ice
    this.iceAge = age
    this.layersDirty = true
  }

  /** Call after a layer has arrived or been switched. */
  refresh() { this.setGround(); this.layersDirty = true }

  setYear(year: number) {
    this.year = year
    this.setGround()
    if (!this.data) return
    // State borders stop at their last year. Peoples carry their own years.
    const stateYear = Math.min(year, this.last)
    const next: number[] = []
    const { records } = this.data
    for (let i = 0; i < records.length && records[i][1] <= year; i++) {
      const y = this.isPeople(i) ? year : stateYear
      if (records[i][1] <= y && records[i][2] >= y) next.push(i)
    }
    // Peoples on their own land, then states, then peoples who share theirs with a state, so
    // no one is hidden by a border. In each, the large lie under the small.
    this.sharing = this.shareLand(next)
    const tier = (i: number) => !this.isPeople(i) ? 1 : this.sharing.has(i) ? 2 : 0
    next.sort((a, b) => tier(a) - tier(b) || records[b][3] - records[a][3])
    // A state keeps its highlight when only its borders changed.
    const follow = (i: number) => i < 0 ? -1 : next.find((k) => records[k][0] === records[i][0]) ?? -1
    this.selected = follow(this.selected)
    this.hovered = follow(this.hovered)
    this.alive = next
    this.dirty = true
  }

  pickSite(i: number, parts: number[] = []) { this.site = i; this.parts = parts; this.dirty = true }
  pickRoute(i: number) { this.route = i; this.dirty = true }
  pickRemains(i: number) { this.remain = i; this.dirty = true }
  select(i: number) { this.selected = i; this.dirty = true }
  redraw() { this.layersDirty = true }

  // ── View ──────────────────────────────────────────────────────────────────

  private get frameH() { return Math.max(80, this.h - this.frame.top - this.frame.bottom) }
  private get fitScale() { return this.base ? Math.min(this.w / this.base.w, this.frameH / this.base.h) : 1 }
  /** Where the whole sheet would leave much of the height empty, the map opens filled and pans sideways. */
  private get openScale() { return this.base && this.base.h * this.fitScale < this.frameH * 0.7 ? this.frameH / this.base.h : this.fitScale }

  resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 2)
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight
    // The middle of the map and its zoom, as they were before the window or the frame changed.
    const keep = this.s && this.w ? { x: (this.w / 2 - this.tx) / this.s, y: (this.was.mid - this.ty) / this.s, z: this.s / this.was.fit } : null
    this.w = w
    this.h = h
    for (const c of [this.canvas, this.under.canvas, this.over.canvas]) { c.width = w * this.dpr; c.height = h * this.dpr }
    this.was = { mid: this.frame.top + this.frameH / 2, fit: this.fitScale }
    if (!this.base) return
    this.s = keep ? this.fitScale * keep.z : this.openScale
    const c = keep ?? { x: this.base.w * 0.5, y: this.base.h / 2 }
    this.tx = w / 2 - c.x * this.s
    this.ty = this.frame.top + this.frameH / 2 - c.y * this.s
    this.clamp()
  }

  private clamp() {
    if (!this.base) return
    this.s = Math.max(this.fitScale, Math.min(this.fitScale * MAX_ZOOM * Math.max(1, this.openScale / this.fitScale), this.s))
    const { top } = this.frame
    this.tx = within(this.tx, this.base.w * this.s, this.w, this.cover.right)
    this.ty = top + within(this.ty - top, this.base.h * this.s, this.frameH, this.cover.bottom)
    this.layersDirty = true
  }

  setCover(right: number, bottom: number) {
    this.cover = { right, bottom }
    const { tx, ty, layersDirty } = this
    this.clamp()
    if (tx === this.tx && ty === this.ty) this.layersDirty = layersDirty
  }
  get covered() { return this.cover }

  /** The view, for the layers that draw in screen pixels. */
  get view(): View { return { s: this.s, tx: this.tx, ty: this.ty, w: this.w, h: this.h, zoom: this.s / FULL } }
  /** Where a point of the map is on screen now. */
  toScreen(x: number, y: number): [number, number] { return [x * this.s + this.tx, y * this.s + this.ty] }

  /** A record on screen: the box around it and the point that carries its name. */
  onScreen(i: number) {
    const [x0, y0, x1, y1] = this.box(i), r = this.record(i)
    const sx = (x: number) => x * this.s + this.tx, sy = (y: number) => y * this.s + this.ty
    return { box: [sx(x0), sy(y0), sx(x1), sy(y1)] as Box, x: sx(r[4]), y: sy(r[5]) }
  }

  panBy(dx: number, dy: number) { this.tx += dx; this.ty += dy; this.clamp() }

  zoomAt(factor: number, x = (this.w - this.cover.right) / 2, y = this.frame.top + (this.frameH - this.cover.bottom) / 2) {
    const before = this.s
    const max = this.fitScale * MAX_ZOOM * Math.max(1, this.openScale / this.fitScale)
    this.s = Math.max(this.fitScale, Math.min(max, this.s * factor))
    const k = this.s / before
    this.tx = x - (x - this.tx) * k
    this.ty = y - (y - this.ty) * k
    this.clamp()
  }

  fit() {
    this.s = this.fitScale
    if (this.base) {
      this.tx = (this.w - this.cover.right - this.base.w * this.s) / 2
      this.ty = this.frame.top + (this.frameH - this.cover.bottom - this.base.h * this.s) / 2
    }
    this.clamp()
  }

  // ── Input ─────────────────────────────────────────────────────────────────

  private bind() {
    const el = this.canvas
    const down = new Map<number, { x: number; y: number }>()
    let moved = 0, multi = false
    const spread = () => { const [a, b] = [...down.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }

    el.addEventListener('pointerdown', (e) => {
      if (e.button) return
      if (!down.size) { moved = 0; multi = false }
      down.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (down.size > 1) multi = true
      el.setPointerCapture(e.pointerId)
      el.classList.add('dragging')
    })
    el.addEventListener('pointermove', (e) => {
      const p = down.get(e.pointerId)
      if (!p) { if (e.pointerType === 'mouse') this.hover(this.pointAt(e.clientX, e.clientY, 2)); return }
      if (down.size === 1) {
        const dx = e.clientX - p.x, dy = e.clientY - p.y
        moved += Math.hypot(dx, dy)
        down.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (moved > 4) this.panBy(dx, dy)
      } else if (down.size === 2) {
        const a = spread()
        down.set(e.pointerId, { x: e.clientX, y: e.clientY })
        const b = spread()
        this.panBy(b.x - a.x, b.y - a.y)
        if (a.d > 0) this.zoomAt(b.d / a.d, b.x, b.y)
      }
    })
    const up = (e: PointerEvent) => {
      if (!down.delete(e.pointerId)) return
      if (!down.size) el.classList.remove('dragging')
      if (e.type === 'pointerup' && !down.size && !multi && moved <= 4) this.onPick(this.pointAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 3 : 12))
    }
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('pointerleave', () => { if (!down.size) this.hover(NOTHING) })
    el.addEventListener('wheel', (e) => {
      e.preventDefault()
      const px = e.deltaY * (e.deltaMode === 1 ? 16 : 1)
      this.zoomAt(Math.exp(-px * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY)
    }, { passive: false })
  }

  private hover(hit: Hit) {
    const was = this.pointed
    const same = (a: number[], b: number[]) => String(a) === String(b)
    if (hit.area === was.area && same(hit.sites, was.sites) && same(hit.routes, was.routes) && same(hit.remains, was.remains)) return
    this.pointed = hit
    // A mark on top of an area is what a press would open, so the area is not outlined.
    const marked = hit.sites.length + hit.routes.length + hit.remains.length > 0
    this.hovered = marked ? -1 : hit.area
    this.dirty = true
    this.canvas.classList.toggle('over', hit.area >= 0 || marked)
    this.onHover(hit)
  }

  /** Everything within reach of a screen point. */
  pointAt(x: number, y: number, reach: number): Hit {
    if (!this.data || y < this.frame.top || y > this.h - this.frame.bottom) return NOTHING
    const v = this.view
    return {
      area: this.hit(x, y),
      sites: this.heritage && this.shown.heritage ? this.heritage.near(x, y, reach, v, this.year) : [],
      routes: this.routes && this.shown.routes ? this.routes.near(x, y, reach + 3, v, this.year) : [],
      remains: this.remains && this.shown.finds ? this.remains.near(x, y, reach, v, this.year) : [],
    }
  }

  /** The smallest area under a screen point, or -1. The panel names the others on its land. */
  hit(x: number, y: number) {
    if (y < this.frame.top || y > this.h - this.frame.bottom) return -1
    const mx = (x - this.tx) / this.s, my = (y - this.ty) / this.s
    this.ctx.setTransform(1, 0, 0, 1, 0, 0)
    const size = (i: number) => this.record(i)[3]
    return this.alive.reduce((best, i) => (best < 0 || size(i) < size(best)) && this.ctx.isPointInPath(this.shape(i), mx, my, 'evenodd') ? i : best, -1)
  }

  /** The peoples whose land lies under a point of the map, the smallest first. */
  peoplesAt(mx: number, my: number) {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0)
    return this.alive.filter((i) => this.isPeople(i) && this.ctx.isPointInPath(this.shape(i), mx, my, 'evenodd')).sort((a, b) => this.record(a)[3] - this.record(b)[3])
  }

  // ── Shared land ───────────────────────────────────────────────────────────

  /** Points spread over a people's land, to test what else lies there. */
  private samples(i: number) {
    let list = this.inside.get(i)
    if (!list) {
      const [x0, y0, x1, y1] = this.box(i), r = this.record(i), shape = this.shape(i), n = 12
      list = [[r[4], r[5]]]
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
        const x = x0 + (x1 - x0) * (a + 0.5) / n, y = y0 + (y1 - y0) * (b + 0.5) / n
        if (this.ctx.isPointInPath(shape, x, y, 'evenodd')) list.push([x, y])
      }
      this.inside.set(i, list)
    }
    return list
  }

  /** A border that only brushes the outline does not count: a tenth of the land must be shared. */
  private shares(people: number, state: number) {
    const key = `${people}:${state}`
    let yes = this.pairs.get(key)
    if (yes === undefined) {
      const a = this.box(people), b = this.box(state)
      yes = a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
      if (yes) {
        const list = this.samples(people), shape = this.shape(state)
        yes = list.filter(([x, y]) => this.ctx.isPointInPath(shape, x, y, 'evenodd')).length >= list.length * 0.1
      }
      this.pairs.set(key, yes)
    }
    return yes
  }

  private shareLand(alive: number[]) {
    const out = new Map<number, number[]>()
    this.ctx.setTransform(1, 0, 0, 1, 0, 0)
    const states = alive.filter((i) => !this.isPeople(i))
    for (const i of alive) if (this.isPeople(i)) {
      const over = states.filter((k) => this.shares(i, k))
      if (over.length) out.set(i, over)
    }
    return out
  }

  /** Who else lives on the land of a record now: states for a people, peoples for a state. */
  landmates(i: number) {
    return this.isPeople(i) ? this.sharing.get(i) ?? [] : [...this.sharing].filter(([, over]) => over.includes(i)).map(([k]) => k)
  }

  // ── Drawing ───────────────────────────────────────────────────────────────

  private shape(i: number) {
    let p = this.cache.get(i)
    if (!p) {
      if (this.cache.size >= PATH_CACHE) this.cache.clear()
      const { rings, records } = this.data!
      p = pathOf(records[i][6].map((k) => rings[k]), true)
      this.cache.set(i, p)
    }
    return p
  }

  /** Map units around one record. */
  private box(i: number) {
    let b = this.boxes.get(i)
    if (!b) {
      b = [Infinity, Infinity, -Infinity, -Infinity]
      let core = b, most = -1
      for (const k of this.record(i)[6]) {
        const d = this.data!.rings[k], part: Box = [Infinity, Infinity, -Infinity, -Infinity]
        let x = 0, y = 0
        for (let n = 0; n < d.length; n += 2) {
          x += d[n]
          y += d[n + 1]
          part[0] = Math.min(part[0], x); part[1] = Math.min(part[1], y); part[2] = Math.max(part[2], x); part[3] = Math.max(part[3], y)
        }
        b = [Math.min(b[0], part[0]), Math.min(b[1], part[1]), Math.max(b[2], part[2]), Math.max(b[3], part[3])]
        const size = (part[2] - part[0]) * (part[3] - part[1])
        if (size > most) { most = size; core = part }
      }
      this.boxes.set(i, b)
      this.cores.set(i, core)
    }
    return b
  }

  /** Slanted lines that keep the same size on screen at every zoom. */
  private hatch(color: string) {
    const svg = asSvg(this.ctx)
    if (svg) return svg.hatch(color, 1 / (2 * this.s))
    let p = this.hatches.get(color)
    if (!p) {
      const tile = document.createElement('canvas')
      const d = 2, size = 8 * d
      tile.width = tile.height = size
      const c = tile.getContext('2d')!
      c.strokeStyle = color
      c.lineWidth = 1.3 * d
      c.beginPath()
      for (const o of [-size, 0, size]) { c.moveTo(o, size); c.lineTo(o + size, 0) }
      c.stroke()
      p = this.ctx.createPattern(tile, 'repeat')!
      this.hatches.set(color, p)
    }
    p.setTransform(new DOMMatrix().scale(1 / (2 * this.s)))
    return p
  }

  /**
   * A soft, dotted edge says the outline is a rough one. Disputed years are hatched too. On land
   * shared with a state the tint is lighter, so the state still reads through it.
   */
  private drawPeople(i: number, fill: string, line: string) {
    const { ctx } = this
    const shared = this.sharing.has(i)
    const px = 1 / this.s
    const [, , , , , , , disputed, sea] = this.record(i)
    const shape = this.shape(i)
    ctx.save()
    ctx.fillStyle = ctx.strokeStyle = fill
    ctx.globalAlpha = sea || shared ? 0.45 : 0.85
    ctx.fill(shape, 'evenodd')
    for (const [width, alpha] of [[9, 0.3], [5, 0.45]]) {
      ctx.globalAlpha = alpha
      ctx.lineWidth = px * width
      ctx.stroke(shape)
    }
    ctx.globalAlpha = 1
    if (disputed) {
      ctx.fillStyle = this.hatch(line)
      ctx.fill(shape, 'evenodd')
    }
    ctx.strokeStyle = line
    ctx.lineCap = 'round'
    ctx.lineWidth = px * 1.7
    ctx.setLineDash(disputed ? [px * 5, px * 4] : [px * 0.1, px * 3.6])
    ctx.stroke(shape)
    ctx.restore()
  }

  private place(ctx: CanvasRenderingContext2D) {
    const d = this.dpr
    ctx.setTransform(this.s * d, 0, 0, this.s * d, this.tx * d, this.ty * d)
  }

  private drawLayers() {
    const p = this.shapes!
    const px = 1 / this.s
    for (const { ctx, canvas } of [this.under, this.over]) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      this.place(ctx)
      ctx.lineJoin = 'round'
    }
    const u = this.under.ctx
    u.fillStyle = C.water
    u.fill(p.sphere)
    u.strokeStyle = C.grid
    u.lineWidth = px
    u.stroke(p.graticule)
    // Old land: the outline goes down first, then the fill covers its inner half and every seam.
    // A sandy tone sets it apart from the land that is still dry today.
    const old = this.coast && this.coastStep >= 0 ? this.coast.shape(this.coastStep) : null
    u.fillStyle = C.land
    if (old) {
      u.strokeStyle = C.coast
      u.lineWidth = px * 1.8
      u.stroke(old)
      u.stroke(p.land)
      u.fillStyle = u.strokeStyle = C.shelf
      u.fill(old)
      u.lineWidth = px * 0.6
      u.stroke(old)
      u.fillStyle = C.land
    }
    u.fill(p.land, 'evenodd')

    const o = this.over.ctx
    const waters = (c: CanvasRenderingContext2D) => {
      c.strokeStyle = C.river
      c.lineWidth = px * 0.8
      c.stroke(p.rivers)
      c.fillStyle = C.water
      c.fill(p.lakes, 'evenodd')
      c.strokeStyle = C.coast
      c.lineWidth = px * 0.6
      c.stroke(p.lakes)
    }
    if (this.iceAge) waters(u)
    if (this.ice && this.iceStep >= 0) {
      const ice = this.ice.shape(this.iceStep)
      u.fillStyle = C.ice
      u.fill(ice)
      u.strokeStyle = C.iceEdge
      u.lineWidth = px
      u.stroke(ice)
    }
    if (!this.iceAge) waters(o)
    // While old land stands out at sea, today's shore is only a faint line for bearings.
    o.strokeStyle = old && this.iceAge ? C.drowned : C.coast
    o.lineWidth = px * 0.6
    o.stroke(p.land)
    if (this.shown.modern) {
      o.strokeStyle = C.modern
      o.lineWidth = px
      o.setLineDash([4 * px, 3 * px])
      o.stroke(p.modern)
      o.setLineDash([])
    }
    o.strokeStyle = C.edge
    o.lineWidth = px
    o.stroke(p.sphere)
  }

  private tick = () => {
    if (!this.shapes || !this.data || !this.w) return
    if (this.layersDirty) { this.drawLayers(); this.dirty = true; this.layersDirty = false }
    if (!this.dirty) return
    this.dirty = false
    this.paint()
  }

  private put(layer: Layer) {
    const { ctx } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const svg = asSvg(ctx), from = asSvg(layer.ctx)
    if (svg && from) svg.append(from)
    else ctx.drawImage(layer.canvas, 0, 0)
  }

  /**
   * The view on screen as SVG. The code that paints the canvas paints this too, onto a stand-in
   * for it, so what is saved is what was seen.
   */
  svg(): { body: string; frame: Box } {
    const { ctx, under, over, dpr, pointed, hovered, base, w, h } = this
    const wide = base!.w * this.s
    // Beside a small map there is only paper. A little of it is kept, for names at the edge.
    const frame: Box = [Math.max(0, Math.floor(this.tx - 48)), this.frame.top, Math.min(w, Math.ceil(this.tx + wide + 48)), h - this.frame.bottom]
    const page = () => new SvgContext(ctx, frame) as unknown as CanvasRenderingContext2D
    try {
      this.ctx = page()
      this.under = { canvas: under.canvas, ctx: page() }
      this.over = { canvas: over.canvas, ctx: page() }
      this.dpr = 1
      this.pointed = NOTHING
      this.hovered = -1
      Shape.recording = true
      this.drawLayers()
      this.paint()
      return { body: asSvg(this.ctx)!.body(), frame }
    } finally {
      Shape.recording = false
      Object.assign(this, { ctx, under, over, dpr, pointed, hovered })
    }
  }

  private paint() {
    const { ctx, canvas } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    this.put(this.under)

    this.place(ctx)
    ctx.lineJoin = 'round'
    const px = 1 / this.s
    ctx.lineWidth = px * 0.9
    const screen = () => ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    // Dated finds lie over the peoples, whose outlines they back up, and under the states.
    let dotted = !this.finds || !this.shown.finds
    const dots = () => {
      if (dotted) return
      dotted = true
      screen()
      this.finds!.draw(ctx, this.view, this.year)
      this.place(ctx)
    }
    for (const i of this.alive) {
      if (!this.isPeople(i)) dots()
      const e = this.entity(i), c = groupOf.get(e.group)!.shades[e.shade]
      if (this.isPeople(i)) { this.drawPeople(i, c.fill, c.line); continue }
      const shape = this.shape(i)
      ctx.fillStyle = c.fill
      ctx.fill(shape, 'evenodd')
      ctx.strokeStyle = c.line
      ctx.stroke(shape)
    }
    dots()
    this.put(this.over)

    this.place(ctx)
    // A picked people is drawn again, so a state that covers a corner of it does not hide it.
    if (this.selected >= 0 && this.isPeople(this.selected)) {
      const e = this.entity(this.selected), c = groupOf.get(e.group)!.shades[e.shade]
      this.drawPeople(this.selected, c.fill, c.line)
    }
    ctx.strokeStyle = C.ink
    for (const i of new Set([this.selected, this.hovered])) if (i >= 0) { ctx.lineWidth = px * 2.4; ctx.stroke(this.shape(i)) }
    screen()
    const view = this.view
    if (this.heritage && this.shown.heritage) this.heritage.draw(ctx, view, this.year)
    if (this.routes && this.shown.routes) this.routes.draw(ctx, view, this.year, new Set([this.route, ...this.pointed.routes]))
    if (this.remains && this.shown.finds) {
      this.remains.draw(ctx, view, this.year)
      for (const i of new Set([...this.pointed.remains, this.remain])) if (i >= 0 && this.remains.living(this.year).includes(i)) this.remains.drawPicked(ctx, view, i)
    }
    if (this.heritage && this.shown.heritage) {
      for (const i of this.pointed.sites) if (i !== this.site && this.heritage.stands(i, this.year)) this.heritage.drawPicked(ctx, view, i, [])
      if (this.site >= 0) this.heritage.drawPicked(ctx, view, this.site, this.parts)
    }
    this.drawLabels()

    // Keep the menu and the time control on clear paper when zoomed in.
    ctx.clearRect(0, 0, this.w, this.frame.top)
    ctx.clearRect(0, this.h - this.frame.bottom, this.w, this.frame.bottom)
  }

  /** Does the area itself, not only the box around it, reach into this box on screen? */
  private covers(i: number, [x0, y0, x1, y1]: Box): boolean {
    const { ctx } = this
    const r = this.record(i), shape = this.shape(i)
    const lx = r[4] * this.s + this.tx, ly = r[5] * this.s + this.ty
    if (lx > x0 && lx < x1 && ly > y0 && ly < y1) return true
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    let hit = false
    // Every 5 pixels, close enough to catch a narrow cape.
    const n = Math.ceil((x1 - x0) / 5)
    for (let a = 0; a <= n && !hit; a++) for (let b = 0; b <= 2 && !hit; b++) {
      hit = ctx.isPointInPath(shape, (x0 + (x1 - x0) * a / n - this.tx) / this.s, (y0 + (y1 - y0) * b / 2 - this.ty) / this.s, 'evenodd')
    }
    ctx.restore()
    return hit
  }

  /** May a state's name lie here? Yes on open sea, and on other land only right against its own. */
  private belongs(i: number, [x0, y0, x1, y1]: Box): boolean {
    const x = (x0 + x1) / 2, y = (y0 + y1) / 2, tall = y1 - y0
    if (this.covers(i, [x - tall / 2, y - tall, x + tall / 2, y + tall])) return true
    const land = this.shapes!.land
    this.ctx.save()
    this.ctx.setTransform(1, 0, 0, 1, 0, 0)
    const dry = [x0, (x0 + x) / 2, x, (x + x1) / 2, x1].some((px) => this.ctx.isPointInPath(land, (px - this.tx) / this.s, (y - this.ty) / this.s, 'evenodd'))
    this.ctx.restore()
    return !dry
  }

  private drawLabels() {
    const { ctx, dpr } = this
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.fillStyle = C.ink
    const taken: Box[] = []
    this.nameRoutes(taken)
    // States are named first, as they lie on top.
    const states = this.alive.filter((i) => !this.isPeople(i))
    const peoples = this.alive.filter((i) => this.isPeople(i))
    const screen = (b: Box): Box => [b[0] * this.s + this.tx, b[1] * this.s + this.ty, b[2] * this.s + this.tx, b[3] * this.s + this.ty]
    const meets = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
    const areas = new Map(this.alive.map((i) => [i, screen(this.box(i))]))
    // The picked area is named before all others.
    const picked = this.selected >= 0 ? [this.selected] : []
    for (const i of new Set([...picked, ...states, ...peoples])) {
      const r = this.record(i), e = this.entity(i), people = this.isPeople(i)
      const x = r[4] * this.s + this.tx, y = r[5] * this.s + this.ty
      if (x < 0 || x > this.w || y < this.frame.top || y > this.h - this.frame.bottom) continue
      // Side of a square with the area: a fair guess at the room it has.
      const room = Math.sqrt(r[3]) / 2.1 * this.s
      const size = Math.max(people ? 12 : 11, Math.min(17, Math.round(8 + room * 0.045)))
      const key = `${size}${e.name}`
      ctx.font = `${size > 13 ? 600 : 500} ${size}px ${SANS}`
      let tw = this.widths.get(key)
      if (tw === undefined) this.widths.set(key, tw = ctx.measureText(e.name).width)
      const small = tw > room * 1.8, aside = people || (small && sought.has(e.name))
      // On a very small map only the areas with room are named.
      if (i !== this.selected && small && (!aside || this.base!.w * this.s < 900)) continue

      let spots: [number, number][] = [[x, y]]
      if (aside) {
        // Small areas are named beside themselves, so the name does not hide them.
        const [x0, y0, x1, y1] = people ? areas.get(i)! : screen(this.cores.get(i)!)
        const left = x0 - tw / 2 - 6, right = x1 + tw / 2 + 6
        const beside: [number, number][] = [[x, y1 + size], [x, y0 - size], [left, y], [right, y], [right, y0], [left, y0], [right, y1], [left, y1]]
        spots = small ? beside : [[x, y], [x, y + size * 1.8], [x, y - size * 1.8], ...beside]
      }

      const boxAt = ([sx, sy]: [number, number]): Box => [sx - tw / 2 - 4, sy - size * 0.6 - 1, sx + tw / 2 + 4, sy + size * 0.6 + 1]
      const fits = (spot: [number, number]) => !taken.some((t) => meets(boxAt(spot), t))
      let spot: [number, number] | undefined
      if (aside) {
        for (const q of spots) q[0] = Math.max(tw / 2 + 4, Math.min(this.w - tw / 2 - 4, q[0]))
        // Spots clear of other peoples come first, so a name is not read as theirs. A small area
        // with no clear spot is named once the map is closer. A state keeps clear of other states too.
        const others = people ? peoples : this.alive
        const onAnother = (box: Box) => others.some((k) => k !== i && meets(box, areas.get(k)!) && this.covers(k, box))
        // The first good spot ends the search, since looking under a name is the slow part.
        spot = spots.find((q) => fits(q) && (people || this.belongs(i, boxAt(q))) && !onAnother(boxAt(q)))
      }
      if (!aside || !small || i === this.selected) spot ??= spots.find(fits)
      if (!spot) continue
      taken.push(boxAt(spot))
      // A halo in the area's own color lifts the name off borders and rivers.
      ctx.strokeStyle = groupOf.get(e.group)!.shades[e.shade].fill
      ctx.lineWidth = people ? 5 : 3
      ctx.strokeText(e.name, ...spot)
      ctx.fillText(e.name, ...spot)
    }
  }

  /** Routes are named first, beside their own line. */
  private nameRoutes(taken: Box[]) {
    if (!this.routes || !this.shown.routes) return
    const { ctx } = this, v = this.view
    ctx.font = `600 13px ${SANS}`
    const living = this.routes.living(this.year)
    for (const i of [...living.filter((k) => k === this.route), ...living.filter((k) => k !== this.route)]) {
      const { name } = this.routes.list[i], tw = ctx.measureText(name).width
      for (const [x, y] of this.routes.spots(i, v, this.year, tw, i === this.route)) {
        const box: Box = [x - tw / 2 - 5, y - 10, x + tw / 2 + 5, y + 10]
        if (box[0] < 0 || box[2] > this.w || box[1] < this.frame.top || box[3] > this.h - this.frame.bottom) continue
        if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue
        taken.push(box)
        ctx.fillStyle = C.paper
        ctx.fillRect(box[0], box[1], box[2] - box[0], box[3] - box[1])
        ctx.fillStyle = C.ink
        ctx.fillText(name, x, y)
        break
      }
    }
  }
}
