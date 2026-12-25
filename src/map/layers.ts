// The layers around the states and peoples: old coasts and ice below them, dated finds, movement
// routes, World Heritage sites and named human remains above. world.ts owns the view and calls
// these to draw.
import { Shape } from './svg'
import type { Path } from './world'

export interface CoastFile { v: number; first: number; steps: { until: number; rings: Path[] }[] }
export interface IceFile { v: number; first: number; steps: { from: number; to: number; rings: Path[] }[] }
export interface FindsFile { v: number; dates: number; first: number; at: number[]; steps: { from: number; to: number; ids: number[] }[] }
export interface Source { title: string; url: string }
export interface Route {
  id: string; name: string; kind: 'people' | 'forced' | 'trade'; certainty: 'good' | 'approximate' | 'disputed'
  /** the last year is when it ended; `shown` is how long the line stays on the map */
  from: number; to: number; shown: number; desc: string; sources: Source[]; reading?: Source[]
  /** x, y, year, x, y, year and so on */
  lines: number[][]
}
export interface RoutesFile { v: number; routes: Route[] }
/** number, name, x, y, kind (cultural, natural, mixed), year listed, in danger, countries, first year (null for natural sites) */
export type Site = [number, string, number, number, 0 | 1 | 2, number, 0 | 1, number[], number | null]
export interface HeritageFile { v: number; states: string[]; sites: Site[] }
/** description, criteria, Wikipedia article, further parts as x and y, how many parts, where the first year is from (0 UNESCO, 1 our estimate, or a Wikipedia article) */
export type SiteText = [string, string, string, number[], number, 0 | 1 | string]

/** A named human remains with a published place: x and y on the sheet, shown from `from` to `to`. */
export interface Mark {
  id: string; label: string; year: number
  /** the date in words, as the record page gives it */
  when: string
  /** the word for one of them: "Neanderthal" */
  one: string
  site: string; found?: number
  x: number; y: number; from: number; to: number
  desc: string; sources: Source[]; reading?: Source[]
}
export interface RemainsFile { v: number; remains: Mark[] }

export const LAYERS = ['heritage', 'routes', 'finds', 'coast', 'modern'] as const
export type LayerId = typeof LAYERS[number]

export interface View { s: number; tx: number; ty: number; w: number; h: number; zoom: number }

const INK = '#111111', PAPER = '#FAFAF8', ACCENT = '#C4211A', FIND = '#767C7E'

/** Land that is now sea floor, joined up for one year at a time. */
export class Coast {
  private bands: Shape[]
  private at = -1
  private whole = new Shape()
  readonly first: number
  private file: CoastFile
  constructor(file: CoastFile) {
    this.file = file
    this.first = file.first
    this.bands = file.steps.map((s) => { const p = new Shape(); for (const r of s.rings) p.trace(r, true); return p })
  }
  /** Bands run from the first to drown to the last, so a year is the tail of the list. */
  step(year: number) { const i = this.file.steps.findIndex((s) => s.until >= year); return i < 0 ? this.bands.length : i }
  /** Is any land drawn that is under water today? */
  drawn(year: number) { return this.step(year) < this.bands.length }
  shape(step: number) {
    if (step !== this.at) {
      this.at = step
      this.whole = new Shape()
      for (const b of this.bands.slice(step)) this.whole.addPath(b)
    }
    return this.whole
  }
}

export class Ice {
  private shapes = new Map<number, Shape>()
  readonly first: number
  private file: IceFile
  constructor(file: IceFile) { this.file = file; this.first = file.first }
  step(year: number) { return this.file.steps.findIndex((s) => s.from <= year && s.to >= year) }
  shape(step: number) {
    let p = this.shapes.get(step)
    if (!p) {
      p = new Shape()
      for (const r of this.file.steps[step]?.rings ?? []) p.trace(r, true)
      this.shapes.set(step, p)
    }
    return p
  }
}

export class Finds {
  private xs: Int32Array
  private ys: Int32Array
  private ids: Uint16Array[]
  readonly file: FindsFile
  constructor(file: FindsFile) {
    this.file = file
    const n = file.at.length / 2
    this.xs = new Int32Array(n)
    this.ys = new Int32Array(n)
    for (let i = 0, x = 0; i < n; i++) { this.xs[i] = x += file.at[i * 2]; this.ys[i] = file.at[i * 2 + 1] }
    this.ids = file.steps.map((s) => { let v = 0; return Uint16Array.from(s.ids, (d) => v += d) })
  }
  /** Places with something dated to these years. */
  at(year: number) {
    const i = this.file.steps.findIndex((s) => s.from <= year && s.to >= year)
    return i < 0 ? null : this.ids[i]
  }
  draw(ctx: CanvasRenderingContext2D, v: View, year: number) {
    const ids = this.at(year)
    if (!ids) return
    const d = Math.min(3.2, 1.2 + v.zoom * 0.2)
    ctx.beginPath()
    for (const i of ids) {
      const x = this.xs[i] * v.s + v.tx, y = this.ys[i] * v.s + v.ty
      if (x > -4 && y > -4 && x < v.w + 4 && y < v.h + 4) ctx.rect(x - d / 2, y - d / 2, d, d)
    }
    ctx.fillStyle = FIND
    ctx.fill()
  }
}

/** The part of a route's line walked by a year, on screen: x, y, x, y and so on. */
function walked(line: number[], v: View, year: number) {
  const out: number[] = []
  for (let i = 0; i < line.length; i += 3) {
    const x = line[i] * v.s + v.tx, y = line[i + 1] * v.s + v.ty
    if (line[i + 2] > year) {
      if (i) {
        const a = line[i - 1], t = (year - a) / (line[i + 2] - a), px = out[out.length - 2], py = out[out.length - 1]
        if (t > 0) out.push(px + (x - px) * t, py + (y - py) * t)
      }
      break
    }
    out.push(x, y)
  }
  return out
}

export class Routes {
  readonly list: Route[]
  constructor(file: RoutesFile) { this.list = file.routes }
  living(year: number) { return this.list.flatMap((r, i) => (r.from <= year && r.shown >= year ? [i] : [])) }

  draw(ctx: CanvasRenderingContext2D, v: View, year: number, marked: Set<number>) {
    ctx.save()
    ctx.lineJoin = 'round'
    for (const i of this.living(year)) {
      const r = this.list[i], color = marked.has(i) ? ACCENT : INK
      const lines = r.lines.map((l) => walked(l, v, year)).filter((l) => l.length > 2)
      const path = new Shape()
      for (const l of lines) { path.moveTo(l[0], l[1]); for (let k = 2; k < l.length; k += 2) path.lineTo(l[k], l[k + 1]) }
      ctx.lineCap = 'butt'
      ctx.setLineDash([])
      ctx.strokeStyle = PAPER
      ctx.lineWidth = 5
      ctx.stroke(path)
      ctx.strokeStyle = ctx.fillStyle = color
      ctx.lineWidth = marked.has(i) ? 2.6 : 2
      if (r.kind === 'forced') ctx.setLineDash([7, 4])
      if (r.kind === 'trade') { ctx.setLineDash([0.1, 4.5]); ctx.lineCap = 'round'; ctx.lineWidth += 0.6 }
      ctx.stroke(path)
      ctx.setLineDash([])
      // An arrow at the head of each line, unless the line only stops at the sheet's edge.
      r.lines.forEach((full) => {
        const l = walked(full, v, year)
        if (l.length < 4) return
        const done = full[full.length - 1] <= year
        if (done && r.lines.some((o) => o !== full && o[2] === full[full.length - 1] && Math.abs(o[0] - full[full.length - 3]) > 5000)) return
        const x = l[l.length - 2], y = l[l.length - 1]
        let k = l.length - 4
        while (k > 0 && Math.hypot(x - l[k], y - l[k + 1]) < 7) k -= 2
        const a = Math.atan2(y - l[k + 1], x - l[k]), size = 8
        ctx.beginPath()
        ctx.moveTo(x + Math.cos(a) * 3, y + Math.sin(a) * 3)
        for (const t of [2.6, -2.6]) ctx.lineTo(x + Math.cos(a + t) * size, y + Math.sin(a + t) * size)
        ctx.closePath()
        ctx.lineWidth = 2
        ctx.strokeStyle = PAPER
        ctx.stroke()
        ctx.fill()
      })
    }
    ctx.restore()
  }

  /** Points along the drawn line where a name could stand, the best first. None if it would hide a short line. */
  spots(i: number, v: View, year: number, width: number, always: boolean): [number, number][] {
    const lines = this.list[i].lines.map((l) => walked(l, v, year)).filter((l) => l.length > 2)
    const main = lines.reduce<number[]>((a, b) => (b.length > a.length ? b : a), [])
    let long = 0
    for (let k = 2; k < main.length; k += 2) long += Math.hypot(main[k] - main[k - 2], main[k + 1] - main[k - 1])
    if (!always && v.zoom < 0.95 && long < width * 1.5) return []
    return [0.55, 0.35, 0.75, 0.2, 0.92].flatMap((t) => {
      const k = Math.floor((main.length / 2 - 1) * t) * 2
      const x = main[k], y = main[k + 1]
      return x === undefined ? [] : [[x, y - 14], [x, y + 14]] as [number, number][]
    })
  }

  near(x: number, y: number, reach: number, v: View, year: number) {
    return this.living(year).filter((i) => this.list[i].lines.some((line) => {
      const l = walked(line, v, year)
      for (let k = 2; k < l.length; k += 2) {
        const ax = l[k - 2], ay = l[k - 1], dx = l[k] - ax, dy = l[k + 1] - ay
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
        if (Math.hypot(x - ax - dx * t, y - ay - dy * t) <= reach) return true
      }
      return false
    }))
  }
}

export class Heritage {
  readonly sites: Site[]
  readonly states: string[]
  private index = new Map<number, number>()
  /** oldest first, so the sites of any year are the head of the list, and natural ones lead */
  private byAge: Site[]
  private thinned = new Map<string, Site[]>()
  constructor(file: HeritageFile) {
    this.sites = file.sites
    this.states = file.states
    file.sites.forEach((s, i) => this.index.set(s[0], i))
    this.byAge = [...file.sites].sort((a, b) => (a[8] ?? -Infinity) === (b[8] ?? -Infinity) ? 0 : (a[8] ?? -Infinity) - (b[8] ?? -Infinity))
  }
  byId(id: number) { return this.index.get(id) ?? -1 }
  countries(i: number) { return this.sites[i][7].map((k) => this.states[k]) }

  /** Was it built by this year? Natural sites were always there. */
  stands(i: number, year: number) { return (this.sites[i][8] ?? -Infinity) <= year }

  /** Marks grow as the map comes closer, so they part before they widen. */
  private radius(v: View) { return Math.min(6, 1.35 + 1.4 * Math.log2(Math.max(1, v.zoom))) }

  /**
   * On a map smaller than the full sheet the marks would bury Europe, so close neighbors share
   * one. A press still lists every site near it, and zooming in brings them all back. Steps of
   * half a zoom keep the marks still while the map moves, and the oldest site in a spot keeps it.
   */
  private marks(v: View, year: number) {
    const next = this.byAge.findIndex((s) => (s[8] ?? -Infinity) > year), count = next < 0 ? this.byAge.length : next
    if (v.zoom >= 0.95) return this.byAge.slice(0, count)
    const step = Math.floor(Math.log2(v.zoom) * 2) / 2
    const known = `${step} ${count}`
    let list = this.thinned.get(known)
    if (!list) {
      const cell = 8 / (v.s / v.zoom * 2 ** step), taken = new Set<string>()
      list = this.byAge.slice(0, count).filter(([, , x, y]) => {
        const key = `${Math.floor(x / cell)} ${Math.floor(y / cell)}`
        return !taken.has(key) && taken.add(key)
      })
      if (this.thinned.size > 40) this.thinned.clear()
      this.thinned.set(known, list)
    }
    return list
  }

  draw(ctx: CanvasRenderingContext2D, v: View, year: number) {
    const r = this.radius(v), solid = new Shape(), open = new Shape()
    for (const [, , mx, my, kind] of this.marks(v, year)) {
      const x = mx * v.s + v.tx, y = my * v.s + v.ty
      if (x < -9 || y < -9 || x > v.w + 9 || y > v.h + 9) continue
      const p = kind ? open : solid
      if (kind === 1) { p.moveTo(x + r * 0.85, y); p.arc(x, y, r * 0.85, 0, 7) } else diamond(p, x, y, kind ? r * 1.1 : r * 1.15)
    }
    ctx.strokeStyle = PAPER
    ctx.lineWidth = Math.min(1.8, r * 0.45)
    ctx.stroke(solid)
    ctx.lineWidth = Math.min(3, r * 1.1)
    ctx.stroke(open)
    ctx.fillStyle = INK
    ctx.fill(solid)
    ctx.fillStyle = PAPER
    ctx.fill(open)
    ctx.strokeStyle = INK
    ctx.lineWidth = Math.min(1.5, 0.6 + v.zoom * 0.12)
    ctx.stroke(open)
  }

  /** The picked site in red, with every other part of it. */
  drawPicked(ctx: CanvasRenderingContext2D, v: View, i: number, parts: number[]) {
    const [, , mx, my] = this.sites[i], x = mx * v.s + v.tx, y = my * v.s + v.ty
    const others = new Shape(), main = new Shape()
    for (let k = 0; k < parts.length; k += 2) diamond(others, parts[k] * v.s + v.tx, parts[k + 1] * v.s + v.ty, 3.6)
    diamond(main, x, y, Math.max(8, this.radius(v) + 3))
    ctx.fillStyle = ACCENT
    ctx.strokeStyle = PAPER
    ctx.lineWidth = 3
    for (const p of [others, main]) { ctx.stroke(p); ctx.fill(p) }
  }

  /** Every site of the year whose mark is under the point, nearest first. */
  near(x: number, y: number, reach: number, v: View, year: number) {
    const limit = this.radius(v) + reach
    return this.sites
      .map((s, i) => [i, Math.hypot(s[2] * v.s + v.tx - x, s[3] * v.s + v.ty - y)])
      .filter(([i, d]) => d <= limit && this.stands(i, year)).sort((a, b) => a[1] - b[1]).map(([i]) => i)
  }

  /** Sites with every word of the query in their name or country. */
  find(query: string) { return search(this.sites, query, (s) => s[1], (i) => this.countries(i).join(' ')) }
}

/**
 * Named human remains, drawn as ink squares larger than the dots of dated finds. They show with
 * the "Dated finds" switch, from the start of their date range and a little past their year.
 */
export class Remains {
  readonly list: Mark[]
  private index = new Map<string, number>()
  constructor(file: RemainsFile) {
    this.list = file.remains
    file.remains.forEach((m, i) => this.index.set(m.id, i))
  }
  byId(id: string) { return this.index.get(id) ?? -1 }
  /** The marks showing in a year, by index. */
  living(year: number) { return this.list.flatMap((m, i) => (m.from <= year && m.to >= year ? [i] : [])) }

  /** Always larger than a dot, and a little larger as the map comes closer. */
  private side(v: View) { return Math.min(10, 6 + 1.2 * Math.log2(Math.max(1, v.zoom))) }

  draw(ctx: CanvasRenderingContext2D, v: View, year: number) {
    const side = this.side(v), marks = new Shape()
    for (const i of this.living(year)) {
      const x = this.list[i].x * v.s + v.tx, y = this.list[i].y * v.s + v.ty
      if (x > -9 && y > -9 && x < v.w + 9 && y < v.h + 9) marks.rect(x - side / 2, y - side / 2, side, side)
    }
    // A rim of paper, so the ink is read against paper wherever the mark lies.
    ctx.strokeStyle = PAPER
    ctx.lineWidth = 3
    ctx.stroke(marks)
    ctx.fillStyle = INK
    ctx.fill(marks)
  }

  /** A picked mark keeps its ink and gains a red frame, with a gap of paper between them. */
  drawPicked(ctx: CanvasRenderingContext2D, v: View, i: number) {
    const side = this.side(v), x = this.list[i].x * v.s + v.tx, y = this.list[i].y * v.s + v.ty, far = side / 2 + 4
    const frame = new Shape(), core = new Shape()
    frame.rect(x - far, y - far, far * 2, far * 2)
    core.rect(x - side / 2, y - side / 2, side, side)
    // Paper inside and out, so the frame and the ink never sit on the colors of the land.
    ctx.fillStyle = ctx.strokeStyle = PAPER
    ctx.lineWidth = 5
    ctx.fill(frame)
    ctx.stroke(frame)
    ctx.strokeStyle = ACCENT
    ctx.lineWidth = 2
    ctx.stroke(frame)
    ctx.fillStyle = INK
    ctx.fill(core)
  }

  /** Every mark of the year under the point, nearest first. */
  near(x: number, y: number, reach: number, v: View, year: number) {
    const limit = this.side(v) / 2 + reach
    return this.living(year)
      .map((i) => [i, Math.hypot(this.list[i].x * v.s + v.tx - x, this.list[i].y * v.s + v.ty - y)])
      .filter(([, d]) => d <= limit).sort((a, b) => a[1] - b[1]).map(([i]) => i)
  }

  /** Marks with every word of the query in their name, group or site. */
  find(query: string) { return search(this.list, query, (m) => m.label, (i) => `${this.list[i].one} remains ${this.list[i].site}`) }
}

/** The items with every word of the query in their name or the rest of their text, name matches first. */
function search<T>(items: T[], query: string, name: (t: T) => string, rest: (i: number) => string) {
  const words = fold(query).split(/[^a-z0-9]+/).filter(Boolean)
  if (!words.length) return []
  return items.flatMap((t, i) => {
    const n = fold(name(t)), all = `${n} ${fold(rest(i))}`
    if (!words.every((w) => all.includes(w))) return []
    return [{ i, rank: n.startsWith(words[0]) ? 0 : words.every((w) => n.includes(w)) ? 1 : 2, name: n }]
  }).sort((a, b) => a.rank - b.rank || (a.name < b.name ? -1 : 1)).map(({ i }) => i)
}

export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function diamond(p: Shape, x: number, y: number, r: number) {
  p.moveTo(x, y - r); p.lineTo(x + r, y); p.lineTo(x, y + r); p.lineTo(x - r, y); p.closePath()
}
