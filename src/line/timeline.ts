import gsap from 'gsap'
import {
  sortedEvents, type TimelineEvent, TIMELINE_START, TIMELINE_END, WRITING_YEAR,
} from '../data/events'

// ── Tokens (mirror src/shared/base.css) ─────────────────────────────────────

const C = {
  ground: '#FAFAF8',
  ink:    '#111111',
  muted:  '#555555',
  minor:  '#9A9A96',   // non-text strokes only
  tickMinor: '#C9C9C6',
  tickMicro: '#DCDCD9',
  tickNano:  '#E7E7E4',
  accent: '#C4211A',
}

const SANS = `'Instrument', 'Helvetica Neue', Arial, sans-serif`
const MONO = `'Plex Mono', ui-monospace, Menlo, monospace`

const STEM_TOP   = 48
const TICK_MAJOR = 14
const TICK_BELOW = 5
const TICK_MINOR = 7
const TICK_MICRO = 4
const TICK_NANO  = 2
const MAX_TICKS_TIER = 5000
const MIN_TICK_SPACING_PX = 1
export const MAX_PPY = 80 / 0.75
const MIN_LABEL_GAP = 6
const COS45 = Math.cos(Math.PI / 4)
const TOP_RESERVE = 84 // px kept clear for the header

function niceInterval(ppy: number, target = 80): number {
  const raw = target / ppy
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const n = raw / mag
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag
}

function alignsStep(y: number, step: number): boolean {
  if (step === 0) return false
  const r = Math.abs((y % step + step) % step)
  const tol = Math.max(Math.abs(step) * 1e-10, 1e-7)
  return r < tol || r > Math.abs(step) - tol
}

function tickLabel(y: number, interval: number): string {
  const r = Math.round(y)
  if (r === 0) return interval > 1 ? '1 AD' : '' // there is no year 0, and up close 1 AD has its own tick
  const abs = Math.abs(r)
  const s = abs >= 10000 && interval >= 1000 ? `${(abs / 1000).toFixed(0)}k`
    : abs >= 10000 ? abs.toLocaleString('en-US') : String(abs)
  return r < 0 ? `${s} BC` : `${s} AD`
}

type Box = { left: number; top: number; right: number; bottom: number }
type Placement = { ev: TimelineEvent; x: number; tw: number; isMaj: boolean }

export class Timeline {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private dpr = 1
  private w = 0
  private h = 0

  centerYear = TIMELINE_END
  ppy = 0

  // interaction
  private dragging = false
  private dragMoved = 0
  private lastX = 0
  private lastT = 0
  private velocity = 0
  private lastPinch = 0
  private mouseX = -1
  private mouseY = -1
  /** when true, user input is ignored (intro, flights) */
  locked = false
  /** canvas draws brackets with this progress 0..1 */
  bracketP = 0
  /** ping phase driver for the Today ring, seconds */
  private t0 = performance.now()
  pulse = true
  momentum = true

  hovered: TimelineEvent | null = null
  selected: TimelineEvent | null = null
  onChange: (() => void) | null = null
  onHover: ((ev: TimelineEvent | null) => void) | null = null
  onPick: ((ev: TimelineEvent | null) => void) | null = null
  onUserInput: (() => void) | null = null

  private lastSig = ''
  private dirty = true

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.resize()
    this.bind()
    gsap.ticker.add(this.tick)
  }

  // ── geometry ──────────────────────────────────────────────────────────────

  get width() { return this.w }
  get lineY() { return Math.round(this.h * (this.w < 700 ? 0.42 : 0.46)) }
  get marginL() { return this.w < 700 ? 16 : 28 }
  get marginR() { return this.w < 700 ? 40 : 80 }
  get minPPY() { return (this.w - this.marginL - this.marginR) / (TIMELINE_END - TIMELINE_START) }
  get span() { return this.w / this.ppy }

  yearToX(y: number) { return (y - this.centerYear) * this.ppy + this.w / 2 }
  xToYear(x: number) { return (x - this.w / 2) / this.ppy + this.centerYear }

  resize = () => {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.w = this.canvas.clientWidth
    this.h = this.canvas.clientHeight
    this.canvas.width = this.w * this.dpr
    this.canvas.height = this.h * this.dpr
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    if (this.ppy === 0) this.fitAll()
    else { this.ppy = Math.max(this.minPPY, this.ppy); this.clamp() }
    document.documentElement.style.setProperty('--line-y', `${this.lineY}px`)
    this.dirty = true
  }

  fitAll() {
    this.ppy = this.minPPY
    this.centerYear = TIMELINE_START + (this.w / 2 - this.marginL) / this.ppy
  }

  /** Zoom to ppy keeping the year under anchorX fixed. */
  zoomTo(ppy: number, anchorX = this.w / 2) {
    const min = this.minPPY
    if (ppy <= min) { this.fitAll(); this.dirty = true; return }
    const anchor = this.xToYear(anchorX)
    this.ppy = Math.min(MAX_PPY, ppy)
    this.centerYear = anchor - (anchorX - this.w / 2) / this.ppy
    this.clamp()
  }

  clamp() {
    const half = this.w / 2 / this.ppy
    const minC = TIMELINE_START + half - this.marginL / this.ppy
    const maxC = TIMELINE_END - half + this.marginR / this.ppy
    this.centerYear = minC <= maxC
      ? Math.max(minC, Math.min(maxC, this.centerYear))
      : TIMELINE_START + (this.w / 2 - this.marginL) / this.ppy
    this.dirty = true
  }

  /** The view a flight should end on to show an event at a readable scale. */
  viewFor(ev: TimelineEvent) {
    const ppy = Math.max(this.ppy, Math.min(MAX_PPY, this.w / (Math.abs(ev.year) > 20000 ? 24000 : Math.abs(ev.year) > 4000 ? 4000 : 600)))
    return { center: ev.year, ppy }
  }

  /** Fly: zoom out and in through log space, travel in between. */
  flyTo(center: number, ppy: number, opts: { duration?: number; onComplete?: () => void } = {}) {
    gsap.killTweensOf(this)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      this.ppy = ppy; this.centerYear = center; this.clamp()
      opts.onComplete?.(); return
    }
    const from = { c: this.centerYear, z: Math.log(this.ppy) }
    const toZ = Math.log(ppy)
    const dist = Math.abs(center - from.c)
    // peak zoom-out: enough to see both ends
    const peakZ = Math.min(from.z, toZ, Math.log(Math.max(this.minPPY, (this.w * 0.8) / Math.max(dist, 1))))
    const p = { t: 0 }
    gsap.to(p, {
      t: 1,
      duration: opts.duration ?? Math.min(1.8, 0.9 + Math.log10(1 + dist) * 0.2),
      ease: 'expo.inOut',
      onUpdate: () => {
        const t = p.t
        const z = t < 0.5
          ? from.z + (peakZ - from.z) * Math.sin(t * Math.PI)
          : toZ + (peakZ - toZ) * Math.sin(t * Math.PI)
        this.ppy = Math.exp(z)
        this.centerYear = from.c + (center - from.c) * t
        this.clamp()
      },
      onComplete: opts.onComplete,
    })
    this.velocity = 0
  }

  panBy(px: number) { this.velocity = 0; this.centerYear += px / this.ppy; this.clamp() }

  // ── input ─────────────────────────────────────────────────────────────────

  private bind() {
    const el = this.canvas
    el.addEventListener('mousedown', this.onDown)
    window.addEventListener('mousemove', this.onMove)
    window.addEventListener('mouseup', this.onUp)
    el.addEventListener('mouseleave', this.onLeave)
    el.addEventListener('wheel', this.onWheel, { passive: false })
    el.addEventListener('touchstart', this.onTouchStart, { passive: true })
    el.addEventListener('touchmove', this.onTouchMove, { passive: false })
    el.addEventListener('touchend', this.onTouchEnd)
    el.addEventListener('contextmenu', e => e.preventDefault())
    window.addEventListener('resize', this.resize)
  }

  private input() { gsap.killTweensOf(this); this.onUserInput?.() }

  private onDown = (e: MouseEvent) => {
    if (this.locked) return
    this.input()
    this.dragging = true
    this.dragMoved = 0
    this.lastX = e.clientX
    this.lastT = performance.now()
    this.velocity = 0
    this.canvas.classList.add('dragging')
  }

  private onMove = (e: MouseEvent) => {
    const r = this.canvas.getBoundingClientRect()
    this.mouseX = e.clientX - r.left
    this.mouseY = e.clientY - r.top
    this.dirty = true
    if (!this.dragging) return
    const dx = e.clientX - this.lastX
    const now = performance.now()
    const dt = now - this.lastT
    this.dragMoved += Math.abs(dx)
    const dy = dx / this.ppy
    this.velocity = dt > 0 ? -dy / dt : 0
    this.centerYear -= dy
    this.lastX = e.clientX
    this.lastT = now
    this.clamp()
  }

  private onUp = () => {
    if (!this.dragging) return
    this.dragging = false
    this.canvas.classList.remove('dragging')
    if (performance.now() - this.lastT > 80) this.velocity = 0
    if (this.dragMoved < 5) this.onPick?.(this.hitTest(this.mouseX, this.mouseY))
  }

  private onLeave = () => {
    this.mouseX = -1
    this.mouseY = -1
    this.dirty = true
  }

  private touchStartX = 0
  private touchStartY = 0
  private onTouchStart = (e: TouchEvent) => {
    if (this.locked) return
    this.input()
    this.velocity = 0
    if (e.touches.length === 1) {
      this.dragging = true
      this.dragMoved = 0
      this.lastX = this.touchStartX = e.touches[0].clientX
      this.touchStartY = e.touches[0].clientY
      this.lastT = performance.now()
    } else if (e.touches.length === 2) {
      this.dragging = false
      this.dragMoved = 99
      this.lastPinch = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
    }
  }

  private onTouchMove = (e: TouchEvent) => {
    if (this.locked) return
    e.preventDefault()
    if (e.touches.length === 1 && this.dragging) {
      const x = e.touches[0].clientX
      const dx = x - this.lastX
      const now = performance.now()
      const dt = now - this.lastT
      this.dragMoved += Math.abs(dx)
      const dy = dx / this.ppy
      this.velocity = dt > 0 ? -dy / dt : 0
      this.centerYear -= dy
      this.lastX = x
      this.lastT = now
      this.clamp()
    } else if (e.touches.length === 2) {
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
      const mid = (e.touches[0].clientX + e.touches[1].clientX) / 2
      if (this.lastPinch > 0) this.zoomTo(this.ppy * (d / this.lastPinch), mid)
      this.lastPinch = d
    }
  }

  private onTouchEnd = () => {
    const wasTap = this.dragging && this.dragMoved < 8
    this.dragging = false
    this.lastPinch = 0
    if (performance.now() - this.lastT > 80) this.velocity = 0
    if (wasTap) {
      const r = this.canvas.getBoundingClientRect()
      this.onPick?.(this.hitTest(this.touchStartX - r.left, this.touchStartY - r.top, 22))
    }
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault()
    if (this.locked) return
    this.input()
    const s = e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? 400 : 1
    const dx = e.deltaX * s
    const dy = e.deltaY * s
    if (e.ctrlKey || e.metaKey) {
      this.zoomTo(this.ppy * Math.exp(-dy * 0.01), e.clientX)
      return
    }
    // vertical wheel zooms (mouse), horizontal swipe pans (trackpad)
    if (Math.abs(dx) > Math.abs(dy)) this.panBy(dx)
    else if (e.deltaMode !== 0 || Math.abs(dy) >= 40) this.zoomTo(this.ppy * Math.exp(-dy * 0.0025), e.clientX)
    else this.panBy(dy)
  }

  // ── loop ──────────────────────────────────────────────────────────────────

  private tick = () => {
    if (!this.dragging && this.momentum && Math.abs(this.velocity) * this.ppy > 0.02) {
      this.centerYear += this.velocity * 16
      this.velocity *= 0.95
      this.clamp()
    }
    const sig = `${this.centerYear.toFixed(6)}|${this.ppy.toFixed(8)}`
    if (sig !== this.lastSig) { this.lastSig = sig; this.onChange?.() }
    const todayX = this.yearToX(TIMELINE_END)
    const pinging = this.pulse && todayX > -20 && todayX < this.w + 20 && !document.hidden
    if (!this.dirty && !pinging) return
    this.dirty = false
    this.render()
  }

  invalidate() { this.dirty = true }

  // ── hit testing ───────────────────────────────────────────────────────────

  private visible(): TimelineEvent[] {
    const a = this.xToYear(-200), b = this.xToYear(this.w + 200)
    return sortedEvents.filter(e => e.year >= a && e.year <= b)
  }

  private fs() { return Math.max(11, Math.min(13, 10.5 + Math.log10(Math.max(0.001, this.ppy)) * 1.5)) }
  private font(major: boolean, bold = false) {
    return `${bold ? 650 : major ? 500 : 400} ${this.fs()}px ${SANS}`
  }

  private labelBox(x: number, tw: number): Box {
    const ay = this.lineY - STEM_TOP - 5
    return { left: x - 3, top: ay - tw * COS45 - this.fs() - 3, right: x + tw * COS45 + 3, bottom: ay + 3 }
  }

  private emphasis(): TimelineEvent[] {
    const out: TimelineEvent[] = []
    if (this.selected) out.push(this.selected)
    if (this.hovered && this.hovered !== this.selected) out.push(this.hovered)
    return out
  }

  private emphasisX(ev: TimelineEvent, tw: number) {
    return Math.max(8, Math.min(this.w - tw * COS45 - 8, this.yearToX(ev.year)))
  }

  private placements(visible: TimelineEvent[]): Placement[] {
    const ctx = this.ctx
    const emph = this.emphasis()
    const reserved: Box[] = emph.map(ev => {
      ctx.font = this.font(true, true)
      const tw = ctx.measureText(ev.label).width
      return this.labelBox(this.emphasisX(ev, tw), tw)
    })
    const sorted = [...visible].sort((a, b) => {
      const d = this.yearToX(a.year) - this.yearToX(b.year)
      if (Math.abs(d) < 2) return (b.tier === 'major' ? 1 : 0) - (a.tier === 'major' ? 1 : 0)
      return d
    })
    const out: Placement[] = []
    let lastRight = -Infinity
    for (const ev of sorted) {
      if (emph.includes(ev)) continue
      const x = this.yearToX(ev.year)
      const isMaj = ev.tier === 'major'
      ctx.font = this.font(isMaj)
      const tw = ctx.measureText(ev.label).width
      const right = x + tw * COS45
      if (x < lastRight + MIN_LABEL_GAP || x < 8 || right > this.w - 8) continue
      const box = this.labelBox(x, tw)
      if (box.top < TOP_RESERVE) continue
      if (reserved.some(r => box.right > r.left && box.left < r.right && box.bottom > r.top && box.top < r.bottom)) continue
      out.push({ ev, x, tw, isMaj })
      lastRight = right
    }
    return out
  }

  hitTest(mx: number, my: number, stemSlop = 14): TimelineEvent | null {
    if (mx < 0) return null
    const ctx = this.ctx
    for (const ev of this.emphasis()) {
      ctx.font = this.font(true, true)
      const tw = ctx.measureText(ev.label).width
      const b = this.labelBox(this.emphasisX(ev, tw), tw)
      if (mx >= b.left && mx <= b.right && my >= b.top && my <= b.bottom) return ev
    }
    const pl = this.placements(this.visible())
    for (let i = pl.length - 1; i >= 0; i--) {
      const b = this.labelBox(pl[i].x, pl[i].tw)
      if (mx >= b.left && mx <= b.right && my >= b.top && my <= b.bottom) return pl[i].ev
    }
    const ly = this.lineY
    if (my < ly - STEM_TOP - 16 || my > ly + 12) return null
    let best: TimelineEvent | null = null
    let min = stemSlop
    for (const ev of this.visible()) {
      const d = Math.abs(mx - this.yearToX(ev.year))
      if (d < min) { min = d; best = ev }
    }
    return best
  }

  // ── render ────────────────────────────────────────────────────────────────

  private render() {
    const ctx = this.ctx
    ctx.clearRect(0, 0, this.w, this.h)

    if (!this.dragging && !this.locked) {
      const h = this.hitTest(this.mouseX, this.mouseY)
      if (h !== this.hovered) { this.hovered = h; this.onHover?.(h) }
      this.canvas.style.cursor = h ? 'pointer' : 'grab'
    }

    const ly = this.lineY
    this.drawRuler(ly)
    this.drawWhen(ly)
    this.drawBrackets(ly)
    this.drawEvents(ly)
    this.drawNeedle(ly)
  }

  private drawRuler(ly: number) {
    const ctx = this.ctx
    const w = this.w
    const interval = niceInterval(this.ppy)
    const sub = interval / 5
    const micro = sub / 5
    const nano = micro / 5
    const yl = this.xToYear(0), yr = this.xToYear(w)
    const x0 = Math.max(0, this.yearToX(TIMELINE_START))
    const x1 = Math.min(w, this.yearToX(TIMELINE_END))

    ctx.beginPath()
    ctx.strokeStyle = C.ink
    ctx.lineWidth = 1
    ctx.moveTo(x0, ly + 0.5)
    ctx.lineTo(x1, ly + 0.5)
    ctx.stroke()

    const tier = (step: number, skip: number, len: number, color: string, lw: number) => {
      if (step <= 0 || step * this.ppy < MIN_TICK_SPACING_PX || (yr - yl) / step > MAX_TICKS_TIER) return
      ctx.strokeStyle = color
      ctx.lineWidth = lw
      ctx.beginPath()
      for (let y = Math.ceil(Math.max(yl, TIMELINE_START) / step) * step; y <= Math.min(yr, TIMELINE_END); y += step) {
        if (alignsStep(y, skip)) continue
        const x = Math.round(this.yearToX(y)) + 0.5
        ctx.moveTo(x, ly - len)
        ctx.lineTo(x, ly)
      }
      ctx.stroke()
    }
    tier(nano, micro, TICK_NANO, C.tickNano, 0.5)
    tier(micro, sub, TICK_MICRO, C.tickMicro, 0.6)
    tier(sub, interval, TICK_MINOR, C.tickMinor, 0.75)

    ctx.strokeStyle = C.ink
    ctx.lineWidth = 1
    ctx.font = `400 11px ${MONO}`
    ctx.fillStyle = C.muted
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    let lastRight = -Infinity
    for (let y = Math.ceil(Math.max(yl, TIMELINE_START) / interval) * interval; y <= Math.min(yr, TIMELINE_END); y += interval) {
      const x = Math.round(this.yearToX(y)) + 0.5
      ctx.beginPath()
      ctx.moveTo(x, ly - TICK_MAJOR)
      ctx.lineTo(x, ly + TICK_BELOW)
      ctx.stroke()
      const label = tickLabel(y, interval)
      const tw = ctx.measureText(label).width
      const lx = Math.max(tw / 2 + 8, Math.min(w - tw / 2 - 8, x))
      if (lx - tw / 2 > lastRight + 10) {
        ctx.fillText(label, lx, ly + TICK_BELOW + 6)
        lastRight = lx + tw / 2
      }
    }
  }

  /**
   * The dates of the picked or pointed event, as a red bar on the line. A span (it lasted) is
   * solid. A range (one date somewhere inside) is a hatched box. A minimum age has a hard end
   * and fades into the past. "About" is a soft mark of one width at every zoom, so it claims no
   * numbers. An unknown age draws nothing.
   */
  private drawWhen(ly: number) {
    const ev = this.hovered ?? this.selected
    const when = ev?.when
    if (!ev || !when || when.kind === 'unknown') return
    const ctx = this.ctx
    // canvas coordinates far off screen are cut back, which changes nothing that shows
    const at = (y: number) => Math.max(-200, Math.min(this.w + 200, this.yearToX(y)))
    const fade = (from: number, to: number, stops: [number, string][]) => {
      const g = ctx.createLinearGradient(from, 0, to, 0)
      for (const [p, c] of stops) g.addColorStop(p, c)
      ctx.fillStyle = g
      ctx.fillRect(from, ly - 3, to - from, 7)
    }
    const CLEAR = 'rgba(196, 33, 26, 0)'
    ctx.save()
    if (when.kind === 'about') {
      const x = at(ev.year)
      fade(x - 24, x + 24, [[0, CLEAR], [0.5, C.accent], [1, CLEAR]])
    } else if (when.kind === 'minimum') {
      const x = at(when.to!)
      fade(x - 96, x, [[0, CLEAR], [1, C.accent]])
      ctx.fillStyle = C.accent
      ctx.fillRect(x - 1, ly - 6, 2, 13)
    } else {
      // a date before the ruler starts stops at its first year, with an arrow to say it goes on
      const before = when.from! < TIMELINE_START
      let a = at(Math.max(TIMELINE_START, when.from!))
      let b = at(when.to!)
      if (b - a < 6) { a = (a + b) / 2 - 3; b = a + 6 }
      ctx.fillStyle = ctx.strokeStyle = C.accent
      if (when.kind === 'span') ctx.fillRect(a, ly - 3, b - a, 7)
      else {
        ctx.fillStyle = C.ground
        ctx.fillRect(a, ly - 4, b - a, 9)
        ctx.lineWidth = 1
        ctx.strokeRect(a + 0.5, ly - 3.5, b - a - 1, 8)
        ctx.beginPath()
        ctx.rect(a, ly - 4, b - a, 9)
        ctx.clip()
        ctx.beginPath()
        for (let x = Math.max(a, -12) - 8; x < Math.min(b, this.w + 12); x += 4) { ctx.moveTo(x, ly + 5); ctx.lineTo(x + 8, ly - 4) }
        ctx.stroke()
      }
      if (before) {
        ctx.restore()
        ctx.save()
        const x = at(TIMELINE_START)
        ctx.fillStyle = C.accent
        ctx.beginPath()
        ctx.moveTo(x - 10, ly + 0.5); ctx.lineTo(x - 2, ly - 6); ctx.lineTo(x - 2, ly + 7)
        ctx.fill()
      }
    }
    ctx.restore()
  }

  /** Two brackets measure the line: before writing and after it. */
  private drawBrackets(ly: number) {
    if (this.bracketP <= 0) return
    const ctx = this.ctx
    const visibleSpan = this.span
    const alpha = Math.max(0, Math.min(1, (visibleSpan - 20000) / 30000))
    if (alpha <= 0) return
    const total = TIMELINE_END - TIMELINE_START
    const pctAfter = ((TIMELINE_END - WRITING_YEAR) / total) * 100
    const y = ly + 50
    ctx.save()
    ctx.globalAlpha = alpha
    const seg = (a: number, b: number, color: string, text: string, row: number, align: 'center' | 'right') => {
      const xa = this.yearToX(a) + 1, xb = this.yearToX(b) - 1
      const len = (xb - xa) * this.bracketP
      ctx.strokeStyle = color
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(xa, y - 5); ctx.lineTo(xa, y); ctx.lineTo(xa + len, y)
      if (this.bracketP >= 1) ctx.lineTo(xb, y - 5)
      ctx.stroke()
      ctx.globalAlpha = alpha * Math.max(0, (this.bracketP - 0.6) / 0.4)
      ctx.fillStyle = color
      ctx.font = `400 12px ${MONO}`
      ctx.textBaseline = 'top'
      ctx.textAlign = align
      const tx = align === 'center' ? (xa + xb) / 2 : xb
      ctx.fillText(text, tx, y + 8 + row * 18)
      ctx.globalAlpha = alpha
    }
    const narrow = this.w < 700
    seg(TIMELINE_START, WRITING_YEAR, C.muted, `Before writing: ${(100 - pctAfter).toFixed(1)}% of the line`, 0, 'center')
    seg(WRITING_YEAR, TIMELINE_END, C.accent, narrow ? `Written history: ${pctAfter.toFixed(1)}%` : `Written history: ${pctAfter.toFixed(1)}% of the line`, 1, 'right')
    ctx.restore()
  }

  private drawNeedle(ly: number) {
    const ctx = this.ctx
    const x = Math.round(this.w / 2) + 0.5
    ctx.strokeStyle = C.accent
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, ly - 22)
    ctx.lineTo(x, ly + 34)
    ctx.stroke()
    ctx.fillStyle = C.accent
    ctx.beginPath()
    ctx.moveTo(x - 4, ly - 26); ctx.lineTo(x + 4, ly - 26); ctx.lineTo(x, ly - 20)
    ctx.fill()
  }

  private drawEvents(ly: number) {
    const ctx = this.ctx
    const visible = this.visible()
    const emph = this.emphasis()
    const top = ly - STEM_TOP

    for (const ev of visible) {
      const x = Math.round(this.yearToX(ev.year)) + 0.5
      const isMaj = ev.tier === 'major'
      const hot = emph.includes(ev)
      ctx.strokeStyle = hot ? C.accent : isMaj ? C.ink : C.minor
      ctx.lineWidth = hot ? 1.25 : isMaj ? 0.9 : 0.6
      ctx.beginPath()
      ctx.moveTo(x, ly)
      ctx.lineTo(x, top)
      ctx.stroke()
      if (ev.year === TIMELINE_END) continue
      ctx.fillStyle = hot ? C.accent : isMaj ? C.ink : C.minor
      ctx.beginPath()
      ctx.arc(x, top, hot ? 3.5 : isMaj ? 2.5 : 1.75, 0, Math.PI * 2)
      ctx.fill()
    }

    // Today: open red ring with a slow ping
    const tx = this.yearToX(TIMELINE_END)
    if (tx > -20 && tx < this.w + 20) {
      ctx.strokeStyle = C.accent
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(tx, top, 4.5, 0, Math.PI * 2)
      ctx.stroke()
      if (this.pulse) {
        const ph = (((performance.now() - this.t0) / 2400) % 1)
        ctx.globalAlpha = (1 - ph) * 0.7
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(tx, top, 4.5 + ph * 16, 0, Math.PI * 2)
        ctx.stroke()
        ctx.globalAlpha = 1
      }
    }

    const ay = ly - STEM_TOP - 5
    const label = (text: string, x: number, color: string, font: string, plate = false) => {
      ctx.save()
      ctx.translate(x, ay)
      ctx.rotate(-Math.PI / 4)
      ctx.font = font
      ctx.textAlign = 'left'
      ctx.textBaseline = 'bottom'
      if (plate) {
        ctx.fillStyle = C.ground
        ctx.fillRect(-1, -this.fs() - 3, ctx.measureText(text).width + 8, this.fs() + 5)
      }
      ctx.fillStyle = color
      ctx.fillText(text, 3, 0)
      ctx.restore()
    }

    for (const p of this.placements(visible)) {
      label(p.ev.label, p.x, p.isMaj ? C.ink : C.muted, this.font(p.isMaj))
    }
    for (const ev of [...emph].reverse()) {
      ctx.font = this.font(true, true)
      const tw = ctx.measureText(ev.label).width
      label(ev.label, this.emphasisX(ev, tw), C.accent, this.font(true, true), true)
    }
  }

  destroy() { gsap.ticker.remove(this.tick) }
}
