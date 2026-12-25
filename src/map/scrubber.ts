import gsap from 'gsap'
import { TIMELINE_START, TIMELINE_END, formatYear } from '../data/events'

const INK = '#111111', MUTED = '#555555', TICK = '#9A9A96', BAND = '#D5D5D1', ACCENT = '#C4211A'
const MONO = `'Plex Mono', ui-monospace, Menlo, monospace`
/** Height of the line inside the control. The moments stand on it. */
export const BASE = 40
export const STATES_START = -3400

/** Three stretches of time, each on its own even scale. Share is of the width. */
const SEGMENTS = [
  { from: TIMELINE_START, to: -10000, share: 0.13, ticks: [-100000, -50000], rate: 5000 },
  { from: -10000, to: STATES_START, share: 0.13, ticks: [-10000, -6000], rate: 330 },
  { from: STATES_START, to: TIMELINE_END, share: 0.74, ticks: [-3000, -2000, -1000, 1, 500, 1000, 1500, 2000], rate: 60 },
]
const GAP = 16

/** Years as an unbroken count, since the calendar has no year 0. */
const toLine = (y: number) => (y < 0 ? y + 1 : y)
const fromLine = (l: number) => { const r = Math.round(l); return r < 1 ? r - 1 : r }
export const clampYear = (y: number) => Math.max(TIMELINE_START, Math.min(TIMELINE_END, Math.round(y) || 1))

/** Reads "500", "500 AD", "1200 BC", "-1200" or "10,000 bce". */
export function parseYear(text: string): number | null {
  const m = text.trim().match(/^(-?)([\d,]+)\s*(bce?|ad|ce)?$/i)
  if (!m) return null
  const v = Number(m[2].replaceAll(',', ''))
  const year = m[1] || /^b/i.test(m[3] ?? '') ? -v : v
  return v && year >= TIMELINE_START && year <= TIMELINE_END ? year : null
}

export class Scrubber {
  private ctx: CanvasRenderingContext2D
  private w = 0
  private h = 0
  private pos = 500
  private counts: { year: number; n: number }[] = []
  private dirty = true
  playing = false
  onYear: (year: number) => void = () => {}
  onPlay: (playing: boolean) => void = () => {}
  /** The width changed, so whatever stands on the line has to move. */
  onLayout: () => void = () => {}

  private el: HTMLElement
  private canvas: HTMLCanvasElement

  constructor(el: HTMLElement, canvas: HTMLCanvasElement) {
    this.el = el
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    new ResizeObserver(() => this.resize()).observe(el)
    this.resize()
    this.bind()
    gsap.ticker.add(this.tick)
  }

  get year() { return fromLine(this.pos) }

  /** How many states are on record through time, drawn behind the ticks. */
  setCounts(counts: { year: number; n: number }[]) { this.counts = counts; this.dirty = true }
  redraw() { this.dirty = true }

  set(year: number) { this.moveTo(toLine(clampYear(year))) }

  toggle(on = !this.playing) {
    if (on && this.year >= TIMELINE_END) this.set(STATES_START)
    this.playing = on
    this.onPlay(on)
  }

  private moveTo(line: number) {
    const before = this.year
    this.pos = Math.max(toLine(TIMELINE_START), Math.min(toLine(TIMELINE_END), line))
    this.dirty = true
    const y = this.year
    if (y === before) return
    this.el.setAttribute('aria-valuenow', String(y))
    this.el.setAttribute('aria-valuetext', formatYear(y))
    this.onYear(y)
  }

  private spans() {
    const usable = this.w - GAP * (SEGMENTS.length - 1)
    let x = 0
    return SEGMENTS.map((s) => { const x0 = x, x1 = x + usable * s.share; x = x1 + GAP; return { ...s, x0, x1 } })
  }

  /** Where a year stands, in pixels from the left end. */
  xOf(year: number) {
    const spans = this.spans()
    const s = spans.find((q) => year < q.to) ?? spans[spans.length - 1]
    return s.x0 + (toLine(year) - toLine(s.from)) / (toLine(s.to) - toLine(s.from)) * (s.x1 - s.x0)
  }

  private lineAt(x: number) {
    const spans = this.spans()
    const s = spans.find((q) => x <= q.x1 + GAP / 2) ?? spans[spans.length - 1]
    const t = Math.max(0, Math.min(1, (x - s.x0) / (s.x1 - s.x0)))
    return toLine(s.from) + t * (toLine(s.to) - toLine(s.from))
  }

  private at(e: PointerEvent) { this.moveTo(Math.round(this.lineAt(e.clientX - this.canvas.getBoundingClientRect().left))) }

  /** Takes over a press, so a drag that starts on a moment still moves the year. */
  grab(e: PointerEvent) {
    this.toggle(false)
    this.el.setPointerCapture(e.pointerId)
    this.at(e)
  }

  private bind() {
    this.el.addEventListener('pointerdown', (e) => {
      if (!e.button) this.grab(e)
    })
    this.el.addEventListener('pointermove', (e) => { if (this.el.hasPointerCapture(e.pointerId)) this.at(e) })
    this.el.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const step = e.shiftKey ? 10 : 1
      const by = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -100, PageUp: 100 }[e.key]
      if (by) this.moveTo(Math.round(this.pos) + by)
      else if (e.key === 'Home') this.set(TIMELINE_START)
      else if (e.key === 'End') this.set(TIMELINE_END)
      else if (e.key === ' ') this.toggle()
      else return
      if (e.key !== ' ') this.toggle(false)
      e.preventDefault()
    })
  }

  private resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    this.w = this.el.clientWidth
    this.h = this.el.clientHeight
    this.canvas.width = this.w * dpr
    this.canvas.height = this.h * dpr
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.dirty = true
    this.onLayout()
  }

  private tick = (_time: number, delta: number) => {
    if (this.playing) {
      const s = SEGMENTS.find((q) => this.year < q.to) ?? SEGMENTS[SEGMENTS.length - 1]
      this.moveTo(this.pos + s.rate * Math.min(delta, 100) / 1000)
      if (this.year >= TIMELINE_END) this.toggle(false)
    }
    if (this.dirty) { this.dirty = false; this.draw() }
  }

  private draw() {
    const { ctx, w, h } = this
    const base = BASE
    ctx.clearRect(0, 0, w, h)
    ctx.font = `400 12px ${MONO}`
    ctx.textBaseline = 'alphabetic'

    if (this.counts.length) {
      const top = Math.max(...this.counts.map((c) => c.n))
      ctx.fillStyle = BAND
      ctx.beginPath()
      ctx.moveTo(this.xOf(this.counts[0].year), base)
      for (const c of this.counts) ctx.lineTo(this.xOf(c.year), base - (c.n / top) * 30)
      ctx.lineTo(this.xOf(this.counts[this.counts.length - 1].year), base)
      ctx.fill()
      // Named over the start of the shape, where it is still low.
      ctx.fillStyle = MUTED
      ctx.fillText('States on record', this.xOf(this.counts[0].year) + 4, base - 16)
    }

    let right = -Infinity
    this.spans().forEach((s, i) => {
      ctx.fillStyle = INK
      ctx.fillRect(s.x0, base, s.x1 - s.x0, 1)
      if (i) {
        // Two slashes: the scale changes here.
        ctx.strokeStyle = INK
        ctx.beginPath()
        for (const dx of [-GAP / 2 - 3, -GAP / 2 + 3]) { ctx.moveTo(s.x0 + dx - 3, base + 6); ctx.lineTo(s.x0 + dx + 3, base - 5) }
        ctx.stroke()
      }
      const span = s.to - s.from, minor = span > 50000 ? 10000 : span > 6000 ? 1000 : 100
      ctx.fillStyle = TICK
      if (i === 2 ? w > 600 : true) for (let y = Math.ceil(s.from / minor) * minor; y <= s.to; y += minor) ctx.fillRect(Math.round(this.xOf(y || 1)), base, 1, 4)
      for (const y of s.ticks) {
        const x = this.xOf(y), text = y <= -10000 ? `${-y / 1000}k BC` : formatYear(y), tw = ctx.measureText(text).width
        ctx.fillStyle = INK
        ctx.fillRect(Math.round(x), base, 1, 8)
        const left = Math.max(0, Math.min(w - tw, x - tw / 2))
        if (left < right + 10) continue
        ctx.fillStyle = MUTED
        ctx.fillText(text, left, base + 22)
        right = left + tw
      }
    })

    const x = Math.round(this.xOf(this.year))
    ctx.fillStyle = ACCENT
    ctx.fillRect(x - 1, 2, 2, base + 8)
    ctx.beginPath()
    ctx.arc(x, 5, 5, 0, Math.PI * 2)
    ctx.fill()
  }
}
