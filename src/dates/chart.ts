// The calibration chart as SVG: the measured age at the left, the curve, the calibrated years below.
import { fraction, type Curve, type Result } from './calibrate.ts'
import { yearOfBp } from './words.ts'

const n1 = (v: number) => v.toFixed(1)
/** A round step that gives no more than `most` ticks over `span`. */
const step = (span: number, most: number) => {
  for (let base = 1; ; base *= 10) for (const k of [1, 2, 5]) if (span / (k * base) <= most) return k * base
}

/** Years cal BP worth showing: the 95.4% ranges with room on each side. */
export function view(r: Result, end: number): [young: number, old: number] {
  const young = r.two.at(-1)!.to, old = r.two[0].from
  const pad = Math.max(60, (old - young) * 0.35)
  return [Math.max(0, Math.floor(young - pad)), Math.min(end, Math.ceil(old + pad))]
}

export function chart(curve: Curve, r: Result, width: number, title: string, desc: string): string {
  const W = Math.max(260, Math.round(width))
  const left = 52, right = 8, top = 24, main = W < 500 ? 210 : 300, under = 96, gap = 34
  const baseline = top + main + gap + under, H = baseline + 62
  const [young, old] = view(r, curve.end)

  let lo = r.age - 4 * r.error, hi = r.age + 4 * r.error
  for (let t = young; t <= old; t++) {
    lo = Math.min(lo, curve.age[t] - curve.error[t])
    hi = Math.max(hi, curve.age[t] + curve.error[t])
  }
  const x = (bp: number) => left + ((old - bp) / (old - young)) * (W - left - right)
  const y = (age: number) => top + ((hi - age) / (hi - lo)) * main

  // About one point for each pixel of the curve.
  const jump = Math.max(1, Math.floor((old - young) / (W - left)))
  const years: number[] = []
  for (let t = old; t > young; t -= jump) years.push(t)
  years.push(young)
  const line = (f: (t: number) => number) => years.map((t) => `${n1(x(t))},${n1(y(f(t)))}`)
  const band = [...line((t) => curve.age[t] + curve.error[t]), ...line((t) => curve.age[t] - curve.error[t]).reverse()]

  // The measured age: its normal curve in F14C, standing on the age axis.
  const measured = fraction(r.age), spread = measured * r.error / 8033
  const wide = Math.min(70, (W - left) * 0.18)
  const bell: string[] = [`${left},${top + main}`]
  for (let i = 0; i <= 80; i++) {
    const age = lo + (i / 80) * (hi - lo)
    bell.push(`${n1(left + wide * Math.exp(-(((fraction(age) - measured) / spread) ** 2) / 2))},${n1(y(age))}`)
  }
  bell.push(`${left},${top}`)

  // The calibrated years, each pixel column as high as its likeliest year.
  let peak = 0
  for (const v of r.p) if (v > peak) peak = v
  const py = (t: number) => baseline - ((r.p[t - r.first] ?? 0) / peak) * under
  const area = (from: number, to: number) => {
    const pts = [`${n1(x(from))},${baseline}`]
    for (let t = from; t >= to; t -= jump) {
      let best = t
      for (let k = t; k > t - jump && k >= to; k--) if (py(k) < py(best)) best = k
      pts.push(`${n1(x(t))},${n1(py(best))}`)
    }
    pts.push(`${n1(x(to))},${n1(py(to))}`, `${n1(x(to))},${baseline}`)
    return pts.join(' ')
  }

  const ages = step(hi - lo, main / 48)
  const yTicks: string[] = []
  for (let a = Math.ceil(lo / ages) * ages; a <= hi; a += ages)
    yTicks.push(`<path class="axis" d="M${left - 4} ${n1(y(a))}h4"/><text x="${left - 7}" y="${n1(y(a) + 4)}" text-anchor="end">${a}</text>`)

  // Ticks fall on round calendar years, and BC and AD say which side of the turn they are.
  const yearStep = step(old - young, Math.max(2, (W - left) / 100))
  const xTicks: string[] = []
  const first = Math.ceil(yearOfBp(old) / yearStep) * yearStep
  for (let year = first; year <= yearOfBp(young); year += yearStep) {
    const shown = year === 0 ? 1 : year
    const bp = shown < 0 ? 1949 - shown : 1950 - shown
    if (bp < young || bp > old) continue
    const at = Math.min(W - 30, Math.max(left + 24, x(bp)))
    xTicks.push(`<path class="axis" d="M${n1(x(bp))} ${baseline}v5"/><text x="${n1(at)}" y="${baseline + 34}" text-anchor="middle">${Math.abs(shown)} ${shown < 0 ? 'BC' : 'AD'}</text>`)
  }

  const bars = r.two.map((g) => `<rect class="bar" x="${n1(x(g.from))}" y="${baseline + 8}" width="${n1(Math.max(1.5, x(g.to) - x(g.from)))}" height="4"/>`).join('')
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="chart-t chart-d">
<title id="chart-t">${title}</title><desc id="chart-d">${desc}</desc>
<defs><clipPath id="plot"><rect x="${left}" y="${top}" width="${W - left - right}" height="${main}"/></clipPath></defs>
<text x="0" y="12">Radiocarbon years BP</text>
<path class="guide" d="M${left} ${n1(y(r.age))}H${W - right}"/>
<g clip-path="url(#plot)"><polygon class="band" points="${band.join(' ')}"/><polyline class="curve" points="${line((t) => curve.age[t]).join(' ')}"/></g>
<polygon class="measured" points="${bell.join(' ')}"/>
<path class="axis" d="M${left} ${top}V${top + main}H${W - right}"/>
${yTicks.join('')}
<polygon class="all" points="${area(old, young)}"/>
${r.two.map((g) => `<polygon class="in" points="${area(Math.min(old, g.from), Math.max(young, g.to))}"/>`).join('')}
<path class="axis" d="M${left} ${baseline}H${W - right}"/>
${bars}${xTicks.join('')}
<text x="${W - right}" y="${H - 4}" text-anchor="end">Calendar years</text>
</svg>`
}
