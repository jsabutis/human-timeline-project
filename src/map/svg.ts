// The map's drawing code writes to a canvas. SvgContext stands in for that canvas and writes SVG,
// so a saved file always matches the screen. Shape is a Path2D that remembers how it was drawn.

export type Box = [x0: number, y0: number, x1: number, y1: number]

/** A run of steps as in the data files, kept by reference. */
interface Trace { d: number[]; close: boolean }
/** A subpath drawn call by call: a code, then its numbers. */
interface Drawn { ops: number[]; box: Box }
type Part = Trace | Drawn

const MOVE = 0, LINE = 1, ARC = 2, CLOSE = 3
const TAU = Math.PI * 2

/** A number that follows another one: a minus sign already parts them. */
const sep = (n: number) => (n < 0 ? `${n}` : ` ${n}`)
/** A number given in hundredths, written as short as it goes. */
const cents = (h: number) => {
  const s = `${h / 100}`
  return h > 0 && h < 100 ? s.slice(1) : h < 0 && h > -100 ? `-${s.slice(2)}` : s
}
const then = (h: number) => (h < 0 ? cents(h) : ` ${cents(h)}`)
const round = (n: number) => Math.round(n * 100) / 100
const exact = (n: number) => `${+n.toPrecision(10)}`

const boxes = new WeakMap<number[], Box>()
function boxOf(part: Part): Box {
  if ('ops' in part) return part.box
  const { d } = part
  let b = boxes.get(d)
  if (!b) {
    let x = d[0], y = d[1]
    b = [x, y, x, y]
    for (let i = 2; i < d.length; i += 2) grow(b, x += d[i], y += d[i + 1])
    boxes.set(d, b)
  }
  return b
}
function grow(b: Box, x: number, y: number) {
  if (x < b[0]) b[0] = x
  if (y < b[1]) b[1] = y
  if (x > b[2]) b[2] = x
  if (y > b[3]) b[3] = y
}
const misses = (a: Box, b: Box) => a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]

/** The record of a path, with the canvas rules for where the next line starts. */
class PathData {
  parts: Part[] = []
  /** the drawn subpath that still takes points */
  private open: Drawn | null = null
  private pen: [number, number] | null = null

  trace(d: number[], close: boolean, endX: number, endY: number) {
    this.parts.push({ d, close })
    this.open = null
    this.pen = close ? [d[0], d[1]] : [endX, endY]
  }
  moveTo(x: number, y: number) {
    if (!Number.isFinite(x + y)) return
    this.open = { ops: [MOVE, x, y], box: [x, y, x, y] }
    this.parts.push(this.open)
    this.pen = [x, y]
  }
  lineTo(x: number, y: number) {
    if (!Number.isFinite(x + y)) return
    if (!this.pen) return this.moveTo(x, y)
    const part = this.from()
    part.ops.push(LINE, x, y)
    grow(part.box, x, y)
    this.pen = [x, y]
  }
  private from(): Drawn {
    if (!this.open) this.moveTo(this.pen![0], this.pen![1])
    return this.open!
  }
  closePath() {
    const last = this.parts[this.parts.length - 1]
    if (this.open) {
      this.open.ops.push(CLOSE)
      this.pen = [this.open.ops[1], this.open.ops[2]]
      this.open = null
    } else if (last && 'd' in last && !last.close) {
      this.parts[this.parts.length - 1] = { d: last.d, close: true }
      this.pen = [last.d[0], last.d[1]]
    }
  }
  rect(x: number, y: number, w: number, h: number) {
    if (!Number.isFinite(x + y + w + h)) return
    this.moveTo(x, y)
    this.lineTo(x + w, y)
    this.lineTo(x + w, y + h)
    this.lineTo(x, y + h)
    this.closePath()
  }
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw = false) {
    if (!Number.isFinite(x + y + r + a0 + a1)) return
    const turn = ccw ? a0 - a1 : a1 - a0
    const sweep = (turn >= TAU ? TAU : ((turn % TAU) + TAU) % TAU) * (ccw ? -1 : 1)
    this.lineTo(x + r * Math.cos(a0), y + r * Math.sin(a0))
    // At most a third of a turn a piece, so rounding cannot flip which way an arc bulges.
    const n = Math.ceil(Math.abs(sweep) / (TAU / 3))
    for (let i = 1; i <= n; i++) {
      const a = a0 + sweep * i / n, ex = x + r * Math.cos(a), ey = y + r * Math.sin(a)
      const part = this.from()
      part.ops.push(ARC, r, sweep > 0 ? 1 : 0, ex, ey)
      grow(part.box, x - r, y - r)
      grow(part.box, x + r, y + r)
      this.pen = [ex, ey]
    }
  }
  add(other: PathData) {
    if (!other.parts.length) return
    for (const p of other.parts) this.parts.push('d' in p ? p : { ops: p.ops.slice(), box: [...p.box] })
    this.open = null
    this.pen = other.pen && [...other.pen]
  }

  toD(clip?: Box) {
    const out: string[] = []
    for (const part of this.parts) {
      if (clip && misses(boxOf(part), clip)) continue
      if ('d' in part) writeTrace(out, part)
      else writeDrawn(out, part.ops)
    }
    return out.join('')
  }
}

/** The data is deltas already, so it goes straight out. */
function writeTrace(out: string[], { d, close }: Trace) {
  out.push(`M${d[0]}`, sep(d[1]))
  if (d.length > 2) {
    out.push(`l${d[2]}`, sep(d[3]))
    for (let i = 4; i < d.length; i++) out.push(sep(d[i]))
  }
  if (close) out.push('z')
}

/** Screen points, as relative steps between values rounded to hundredths, so nothing drifts. */
function writeDrawn(out: string[], ops: number[]) {
  const h = (n: number) => Math.round(n * 100)
  let x = 0, y = 0, x0 = 0, y0 = 0, last = ''
  for (let i = 0; i < ops.length;) {
    const op = ops[i++]
    if (op === MOVE) {
      x0 = x = h(ops[i++])
      y0 = y = h(ops[i++])
      out.push(`M${cents(x)}`, then(y))
      last = 'M'
    } else if (op === LINE) {
      const nx = h(ops[i++]), ny = h(ops[i++])
      out.push(last === 'l' ? then(nx - x) : `l${cents(nx - x)}`, then(ny - y))
      x = nx
      y = ny
      last = 'l'
    } else if (op === ARC) {
      const r = cents(h(ops[i++])), way = ops[i++], nx = h(ops[i++]), ny = h(ops[i++])
      out.push(`${last === 'a' ? ' ' : 'a'}${r} ${r} 0 0 ${way}`, then(nx - x), then(ny - y))
      x = nx
      y = ny
      last = 'a'
    } else if (op === CLOSE) {
      out.push('z')
      x = x0
      y = y0
      last = 'z'
    }
  }
}

function unsupported(name: string): never {
  throw new Error(`SVG export cannot write ${name}()`)
}

/** A Path2D that can also be written as SVG path data. Works as a normal path on a real canvas. */
export class Shape extends Path2D {
  /** Turn on while drawing an export, so that calls such as moveTo are kept too. */
  static recording = false
  private data = new PathData()
  /** set when a plain Path2D was added: its points cannot be read back */
  private lost = false

  constructor() { super() }

  /** [x0, y0, dx1, dy1, ...] as in the data format. Draws it, and keeps d by reference. */
  trace(d: number[], close: boolean) {
    if (d.length < 2) return
    let x = d[0], y = d[1]
    super.moveTo(x, y)
    for (let i = 2; i < d.length; i += 2) super.lineTo(x += d[i], y += d[i + 1])
    if (close) super.closePath()
    this.data.trace(d, close, x, y)
  }
  addPath(other: Path2D, transform?: DOMMatrix2DInit) {
    if (transform) unsupported('addPath with a transform')
    super.addPath(other)
    if (other instanceof Shape) {
      this.data.add(other.data)
      this.lost ||= other.lost
    } else this.lost = true
  }
  moveTo(x: number, y: number) { super.moveTo(x, y); if (Shape.recording) this.data.moveTo(x, y) }
  lineTo(x: number, y: number) { super.lineTo(x, y); if (Shape.recording) this.data.lineTo(x, y) }
  closePath() { super.closePath(); if (Shape.recording) this.data.closePath() }
  rect(x: number, y: number, w: number, h: number) { super.rect(x, y, w, h); if (Shape.recording) this.data.rect(x, y, w, h) }
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw?: boolean) {
    super.arc(x, y, r, a0, a1, ccw)
    if (Shape.recording) this.data.arc(x, y, r, a0, a1, ccw)
  }
  arcTo(): never { return unsupported('arcTo') }
  ellipse(): never { return unsupported('ellipse') }
  roundRect(): never { return unsupported('roundRect') }
  bezierCurveTo(): never { return unsupported('bezierCurveTo') }
  quadraticCurveTo(): never { return unsupported('quadraticCurveTo') }

  /** Path data in the shape's own units; a part whose box misses clip is left out. */
  toD(clip?: Box) {
    if (this.lost) throw new Error('SVG export: a plain Path2D was added to a Shape')
    return this.data.toD(clip)
  }
}

/** Text safe inside XML, without the characters XML does not allow. */
const esc = (s: string) => s
  .replace(/[^\t\n\r\x20-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

interface State {
  fill: string
  stroke: string
  width: number
  cap: CanvasLineCap
  join: CanvasLineJoin
  alpha: number
  dash: number[]
  font: string
  align: CanvasTextAlign
  baseline: CanvasTextBaseline
  sx: number
  sy: number
  tx: number
  ty: number
  /** the transform as an SVG attribute, empty when it changes nothing */
  t: string
}

/** One element and the transform it sits under. A path stays open to take a stroke after its fill. */
type Item = { t: string; xml: string } | { t: string; d: string; fill: string; stroke: string }

/** Used when the browser cannot say where the baseline is, in ems. */
const DROP: Record<CanvasTextBaseline, number> = { alphabetic: 0, middle: 0.35, top: 0.8, hanging: 0.72, bottom: -0.2, ideographic: -0.2 }

const paint = (value: unknown) => {
  if (typeof value !== 'string') throw new Error('SVG export: a fill or stroke must be a string; use hatch() for patterns')
  return value
}
const opacity = (name: string, alpha: number) => (alpha < 1 ? ` ${name}-opacity="${exact(alpha)}"` : '')

/** The part of CanvasRenderingContext2D that world.ts and layers.ts use, written as SVG elements. */
export class SvgContext {
  private real: CanvasRenderingContext2D
  private clip: Box
  private items: Item[] = []
  private defs = new Map<string, string>()
  private path = new PathData()
  /** the transform the current path was built under */
  private pathT = ''
  private stack: State[] = []
  private state: State = {
    fill: '#000000', stroke: '#000000', width: 1, cap: 'butt', join: 'miter', alpha: 1, dash: [],
    font: '10px sans-serif', align: 'start', baseline: 'alphabetic', sx: 1, sy: 1, tx: 0, ty: 0, t: '',
  }

  /** real answers measureText and isPointInPath; clip is in screen pixels. */
  constructor(real: CanvasRenderingContext2D, clip: Box) {
    this.real = real
    this.clip = clip
    // A property this class does not have, such as shadowBlur, now throws when set.
    Object.seal(this)
  }

  get canvas(): { width: number; height: number } { return this.real.canvas }

  // ── State ─────────────────────────────────────────────────────────────────

  get fillStyle(): string { return this.state.fill }
  set fillStyle(v: string) { this.state.fill = paint(v) }
  get strokeStyle(): string { return this.state.stroke }
  set strokeStyle(v: string) { this.state.stroke = paint(v) }
  get lineWidth() { return this.state.width }
  set lineWidth(v: number) { if (v > 0 && Number.isFinite(v)) this.state.width = v }
  get lineCap() { return this.state.cap }
  set lineCap(v: CanvasLineCap) { this.state.cap = v }
  get lineJoin() { return this.state.join }
  set lineJoin(v: CanvasLineJoin) { this.state.join = v }
  get globalAlpha() { return this.state.alpha }
  set globalAlpha(v: number) { if (v >= 0 && v <= 1) this.state.alpha = v }
  get font() { return this.state.font }
  set font(v: string) { this.state.font = v }
  get textAlign() { return this.state.align }
  set textAlign(v: CanvasTextAlign) { this.state.align = v }
  get textBaseline() { return this.state.baseline }
  set textBaseline(v: CanvasTextBaseline) { this.state.baseline = v }

  setLineDash(list: number[]) {
    if (list.some((n) => !(n >= 0 && Number.isFinite(n)))) return
    this.state.dash = list.length % 2 ? [...list, ...list] : [...list]
  }
  save() { this.stack.push({ ...this.state }) }
  restore() { this.state = this.stack.pop() ?? this.state }

  setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
    if (b !== 0 || c !== 0 || !a || !d) throw new Error('SVG export: setTransform can only scale and move')
    const s = this.state
    s.sx = a
    s.sy = d
    s.tx = e
    s.ty = f
    s.t = a === 1 && d === 1 && !e && !f ? '' : `matrix(${exact(a)} 0 0 ${exact(d)} ${exact(e)} ${exact(f)})`
  }

  /** Nothing to wipe on a new sheet. */
  clearRect(_x: number, _y: number, _w: number, _h: number) {}

  // ── Paths ─────────────────────────────────────────────────────────────────

  beginPath() { this.path = new PathData() }
  moveTo(x: number, y: number) { this.point(); this.path.moveTo(x, y) }
  lineTo(x: number, y: number) { this.point(); this.path.lineTo(x, y) }
  closePath() { this.path.closePath() }
  rect(x: number, y: number, w: number, h: number) { this.point(); this.path.rect(x, y, w, h) }
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw?: boolean) { this.point(); this.path.arc(x, y, r, a0, a1, ccw) }

  private point() {
    if (!this.path.parts.length) this.pathT = this.state.t
    else this.sameTransform()
  }
  private sameTransform() {
    if (this.pathT !== this.state.t) throw new Error('SVG export: the transform changed while a path was open')
  }

  /** The clip in the units of the current transform, widened by pad of those units. */
  private local(pad = 0): Box {
    const { sx, sy, tx, ty } = this.state, [x0, y0, x1, y1] = this.clip
    const a = (x0 - tx) / sx, b = (x1 - tx) / sx, c = (y0 - ty) / sy, d = (y1 - ty) / sy
    return [Math.min(a, b) - pad, Math.min(c, d) - pad, Math.max(a, b) + pad, Math.max(c, d) + pad]
  }

  private pathData(shape: Path2D | undefined, pad: number) {
    if (!shape) {
      if (this.path.parts.length) this.sameTransform()
      return this.path.toD(this.local(pad))
    }
    if (!(shape instanceof Shape)) throw new Error('SVG export: the path must be a Shape, not a plain Path2D')
    return shape.toD(this.local(pad))
  }

  /** How far a stroke can reach past its line: miters stick out furthest. */
  private get reach() { return this.state.width * (this.state.join === 'miter' ? 5 : 1) }

  private strokeAttrs() {
    const { stroke, width, cap, join, dash, alpha } = this.state
    return ` stroke="${esc(stroke)}" stroke-width="${exact(width)}"`
      + (cap === 'butt' ? '' : ` stroke-linecap="${cap}"`)
      + (join === 'miter' ? ' stroke-miterlimit="10"' : ` stroke-linejoin="${join}"`)
      + (dash.length ? ` stroke-dasharray="${dash.map(exact).join(' ')}"` : '')
      + opacity('stroke', alpha)
  }
  private fillAttrs(rule?: CanvasFillRule) {
    return ` fill="${esc(this.state.fill)}"${rule === 'evenodd' ? ' fill-rule="evenodd"' : ''}${opacity('fill', this.state.alpha)}`
  }

  fill(a?: Path2D | CanvasFillRule, b?: CanvasFillRule) {
    const [shape, rule] = typeof a === 'object' ? [a, b] : [undefined, a]
    const d = this.pathData(shape, 0)
    if (d) this.items.push({ t: this.state.t, d, fill: this.fillAttrs(rule), stroke: '' })
  }

  stroke(shape?: Path2D) {
    const d = this.pathData(shape, this.reach)
    if (!d) return
    const { t } = this.state, stroke = this.strokeAttrs()
    const last = this.items[this.items.length - 1]
    // A fill and then a stroke of one path is one element, which halves the size of the states.
    if (last && 'd' in last && !last.stroke && last.t === t && last.d === d) this.items[this.items.length - 1] = { ...last, stroke }
    else this.items.push({ t, d, fill: '', stroke })
  }

  fillRect(x: number, y: number, w: number, h: number) {
    const box: Box = [Math.min(x, x + w), Math.min(y, y + h), Math.max(x, x + w), Math.max(y, y + h)]
    if (!w || !h || misses(box, this.local())) return
    const [x0, y0, x1, y1] = box
    this.items.push({ t: this.state.t, xml: `<rect x="${round(x0)}" y="${round(y0)}" width="${round(x1 - x0)}" height="${round(y1 - y0)}"${this.fillAttrs()}/>` })
  }

  /** A fill value for the slanted lines in World.hatch, at scale map units per tile unit. */
  hatch(color: string, scale: number) {
    const id = `hatch-${color.replace(/[^a-z0-9]/gi, '')}-${exact(scale).replace(/[^0-9a-z]/gi, '_')}`
    this.defs.set(id, `<pattern id="${id}" patternUnits="userSpaceOnUse" width="16" height="16" patternTransform="scale(${exact(scale)})">`
      + `<path d="M-16 16l16-16M0 16l16-16M16 16l16-16" fill="none" stroke="${esc(color)}" stroke-width="2.6"/></pattern>`)
    return `url(#${id})`
  }

  // ── Text ──────────────────────────────────────────────────────────────────

  measureText(text: string): TextMetrics {
    const { real, state } = this
    real.save()
    real.font = state.font
    real.textAlign = state.align
    real.textBaseline = state.baseline
    const m = real.measureText(text)
    real.restore()
    return m
  }

  fillText(text: string, x: number, y: number, max?: number) { this.text(text, x, y, false, max) }
  strokeText(text: string, x: number, y: number, max?: number) { this.text(text, x, y, true, max) }

  private text(text: string, x: number, y: number, outline: boolean, max?: number) {
    if (max !== undefined) throw new Error('SVG export: text takes no maximum width')
    const { font, align, baseline, t } = this.state
    const parts = /^\s*(?:(italic|oblique)\s+)?(?:(normal|bold|[1-9]00)\s+)?([\d.]+)px\s+(.+)$/.exec(font)
    if (!parts) throw new Error(`SVG export cannot read the font "${font}"`)
    const [, style, weight, px, family] = parts
    const size = +px, m = this.measureText(text)
    const anchor = align === 'center' ? 'middle' : align === 'right' || align === 'end' ? 'end' : ''
    const left = x - m.width * (anchor === 'middle' ? 0.5 : anchor ? 1 : 0)
    const pad = size * 0.3 + (outline ? this.reach : 0)
    if (!text || misses([left - pad, y - size * 1.3 - pad, left + m.width + pad, y + size * 1.3 + pad], this.local())) return
    // SVG readers disagree on dominant-baseline, so the baseline itself is placed.
    const drop = baseline === 'alphabetic' ? 0 : m.alphabeticBaseline === undefined ? size * DROP[baseline] : -m.alphabeticBaseline
    const families = family.replace(/(["']?)Instrument\1(?=\s*(,|$))/, "'Instrument Sans'")
    this.items.push({
      t,
      xml: `<text x="${round(x)}" y="${round(y + drop)}" font-family="${esc(families)}" font-size="${px}"`
        + (weight && weight !== 'normal' && weight !== '400' ? ` font-weight="${weight}"` : '')
        + (style ? ` font-style="${style}"` : '')
        + (anchor ? ` text-anchor="${anchor}"` : '')
        + (outline ? ` fill="none"${this.strokeAttrs()}` : this.fillAttrs())
        + `>${esc(text)}</text>`,
    })
  }

  // ── The real canvas ───────────────────────────────────────────────────────

  /** Asked of the real canvas with no transform, as the path carries its own units. */
  isPointInPath(path: Path2D, x: number, y: number, rule?: CanvasFillRule) {
    if (!(path instanceof Path2D)) throw new Error('SVG export: isPointInPath needs a path')
    const { real } = this
    real.save()
    real.setTransform(1, 0, 0, 1, 0, 0)
    const inside = real.isPointInPath(path, x, y, rule)
    real.restore()
    return inside
  }

  // ── Output ────────────────────────────────────────────────────────────────

  /** Places another context's elements here, as drawImage does for a layer. */
  append(other: SvgContext) {
    if (this.state.t || this.state.alpha !== 1) throw new Error('SVG export: append needs no transform and full alpha')
    for (const item of other.items) this.items.push(item)
    for (const [id, def] of other.defs) this.defs.set(id, def)
  }

  /** The elements and any <defs> so far. */
  body() {
    const out: string[] = []
    if (this.defs.size) out.push('<defs>', ...this.defs.values(), '</defs>\n')
    let open = ''
    for (const item of this.items) {
      if (item.t !== open) {
        if (open) out.push('</g>\n')
        if (item.t) out.push(`<g transform="${item.t}">\n`)
        open = item.t
      }
      if ('xml' in item) out.push(item.xml, '\n')
      else out.push('<path d="', item.d, '"', item.fill || ' fill="none"', item.stroke, '/>\n')
    }
    if (open) out.push('</g>\n')
    return out.join('')
  }
}

// ── The sheet ───────────────────────────────────────────────────────────────

export interface Sheet { title: string; desc: string; year: string; notes: string[]; credits: string[]; body: string; frame: Box }
/** The width of a text in the sheet's sans face at a size in pixels. */
export type Measure = (text: string, size: number) => number

const INK = '#111111', MUTED = '#555555', PAPER = '#FAFAF8', ACCENT = '#C4211A'
const SANS = `'Instrument Sans', 'Helvetica Neue', Arial, sans-serif`
const MONO = `'IBM Plex Mono', Menlo, monospace`
const MIN_WORDS = 5

/** Short entries run on as one paragraph, so none of them is left as a stub of a line. */
const flow = (list: string[]) => list.map((s) => s.trim()).filter(Boolean)
  .map((s) => (/[.!?:;]$/.test(s) ? s : `${s}.`)).join(' ')

/** Lines that fit the width, evenly filled, each with five words or more where that can be done. */
function wrap(text: string, width: number, size: number, measure: Measure) {
  const words = text.split(/\s+/).filter(Boolean).flatMap((word) => {
    // A long address is cut rather than let run off the sheet.
    const out: string[] = []
    let rest = word
    while (rest.length > 1 && measure(rest, size) > width) {
      let n = rest.length - 1
      while (n > 1 && measure(rest.slice(0, n), size) > width) n--
      out.push(rest.slice(0, n))
      rest = rest.slice(n)
    }
    return rest ? [...out, rest] : out
  })
  const n = words.length
  const w = words.map((word) => measure(word, size)), space = measure(' ', size)
  const best = [0, ...new Array<number>(n).fill(Infinity)], from = new Array<number>(n + 1).fill(0)
  for (let i = 0; i < n; i++) {
    let len = -space
    for (let j = i; j < n; j++) {
      len += w[j] + space
      if (len > width && j > i) break
      // A short line costs more than any slack, and more the shorter it is.
      const cost = best[i] + (j === n - 1 ? 0 : (width - len) ** 2) + Math.max(0, MIN_WORDS - (j - i + 1)) ** 2 * width * width
      if (cost < best[j + 1]) { best[j + 1] = cost; from[j + 1] = i }
    }
  }
  const lines: string[] = []
  for (let k = n; k > 0; k = from[k]) lines.unshift(words.slice(from[k], k).join(' '))
  return lines
}

/** The whole file: the map in its frame, then the year, the notes and the credits on paper. */
export function sheet(s: Sheet, measure: Measure = (text, size) => text.length * size * 0.56): string {
  const [x0, y0, x1, y1] = s.frame
  const width = round(x1 - x0), map = round(y1 - y0)
  const pad = width < 480 ? 12 : 20
  const text: string[] = []
  const line = (content: string, y: number, font: string, size: number, fill: string, more = '') =>
    text.push(`<text x="${pad}" y="${round(y)}" font-family="${font}" font-size="${size}" fill="${fill}"${more}>${esc(content)}</text>`)

  // Both mono faces are 0.6 em wide a character.
  const big = Math.min(width < 480 ? 32 : 44, Math.floor((width - pad * 2) / (Math.max(1, s.year.length) * 0.61)))
  let y = map + 2 + pad + big * 0.8
  line(s.year, y, MONO, big, INK, ' font-weight="500"')
  y += big * 0.2 + 6
  for (const [list, size, fill] of [[s.notes, 13, INK], [s.credits, 12, MUTED]] as const) {
    const lines = wrap(flow(list), width - pad * 2, size, measure)
    if (!lines.length) continue
    y += 4
    for (const l of lines) line(l, y += size * 1.45, SANS, size, fill)
  }
  const height = Math.ceil(y + pad)

  return [
    '<?xml version="1.0" encoding="UTF-8"?>\n',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img">\n`,
    `<title>${esc(s.title)}</title>\n<desc>${esc(s.desc)}</desc>\n`,
    `<defs><clipPath id="map-frame"><rect width="${width}" height="${map}"/></clipPath></defs>\n`,
    `<rect width="${width}" height="${height}" fill="${PAPER}"/>\n`,
    `<g clip-path="url(#map-frame)"><g transform="translate(${round(-x0)} ${round(-y0)})">\n`,
    s.body,
    '</g></g>\n',
    `<rect y="${map}" width="${width}" height="2" fill="${ACCENT}"/>\n`,
    text.join('\n'),
    '\n</svg>\n',
  ].join('')
}
