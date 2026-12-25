// The eight moments as dots on the year control. Two that would touch stand at two heights.
import { formatYear } from '../data/events'
import type { Moment } from '../data/moments'
import { BASE, type Scrubber } from './scrubber'

/** The least room for a dot, across and up, and the room a finger should have. */
const SIZE = 24, TOUCH = 44
const touch = matchMedia('(pointer: coarse), (max-width: 699px)')

export class Dots {
  private dots: HTMLButtonElement[]
  private root: HTMLElement
  private tip: HTMLElement
  private scrub: Scrubber
  private moments: Moment[]

  constructor(root: HTMLElement, tip: HTMLElement, scrub: Scrubber, moments: Moment[], press: (m: Moment) => void) {
    this.root = root
    this.tip = tip
    this.scrub = scrub
    this.moments = moments
    this.dots = moments.map((m, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'moment'
      b.tabIndex = i ? -1 : 0
      b.setAttribute('aria-label', `${formatYear(m.year)}: ${m.title}`)
      b.setAttribute('aria-controls', 'panel')
      b.setAttribute('aria-expanded', 'false')
      b.addEventListener('click', () => { this.hideTip(); press(m) })
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !e.buttons) this.showTip(i) })
      b.addEventListener('pointerleave', () => this.hideTip())
      b.addEventListener('focus', () => { this.rove(i); if (b.matches(':focus-visible')) this.showTip(i) })
      b.addEventListener('blur', () => this.hideTip())
      this.drag(b)
      return b
    })
    root.append(...this.dots)
    root.addEventListener('keydown', (e) => {
      const at = this.dots.indexOf(document.activeElement as HTMLButtonElement)
      const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: this.dots.length - 1 }[e.key]
      if (at < 0 || to === undefined || e.metaKey || e.ctrlKey || e.altKey) return
      e.preventDefault()
      this.dots[to]?.focus()
    })
    scrub.onLayout = () => this.place()
    this.place()
  }

  /** Marks the dot whose year is shown, and the one whose panel is open. */
  mark(year: number, open: Moment | null) {
    this.moments.forEach((m, i) => {
      this.dots[i].classList.toggle('is-now', m.year === year)
      this.dots[i].setAttribute('aria-expanded', String(m === open))
    })
  }

  private rove(i: number) { this.dots.forEach((d, k) => { d.tabIndex = k === i ? 0 : -1 }) }

  private place() {
    let last = -Infinity
    const at = this.moments.map((m) => {
      const x = this.scrub.xOf(m.year), up = x - last < SIZE
      if (!up) last = x
      return { x, up }
    })
    at.forEach(({ x, up }, i) => {
      // A finger gets as much of 44 pixels as the neighbors leave. A mouse keeps the line free to press.
      const gap = (row: boolean) => Math.min(TOUCH, ...at.flatMap((o, k) => (k !== i && (!row || o.up === up) ? [Math.abs(o.x - x)] : [])))
      const d = this.dots[i], wide = touch.matches ? Math.max(SIZE, Math.floor(gap(true))) : SIZE
      d.style.left = `${x}px`
      d.style.top = `${up ? BASE - SIZE : BASE}px`
      d.style.width = `${wide}px`
      d.style.height = `${touch.matches && gap(false) >= TOUCH ? TOUCH : SIZE}px`
      d.classList.toggle('is-up', up)
    })
  }

  private showTip(i: number) {
    const m = this.moments[i], year = document.createElement('span')
    year.textContent = formatYear(m.year)
    this.tip.replaceChildren(year, m.title)
    this.tip.hidden = false
    const half = this.tip.offsetWidth / 2
    this.tip.style.left = `${Math.max(half, Math.min(this.root.clientWidth - half, this.scrub.xOf(m.year)))}px`
  }
  private hideTip() { this.tip.hidden = true }

  /** A press that moves is a drag of the year, not a press on the dot. */
  private drag(b: HTMLElement) {
    let from: number | null = null
    b.addEventListener('pointerdown', (e) => { from = e.button ? null : e.clientX })
    b.addEventListener('pointermove', (e) => {
      if (from === null || !e.buttons || Math.abs(e.clientX - from) < 5) return
      from = null
      this.hideTip()
      this.scrub.grab(e)
    })
    for (const end of ['pointerup', 'pointercancel']) b.addEventListener(end, () => { from = null })
  }
}
