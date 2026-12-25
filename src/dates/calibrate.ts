// One radiocarbon age against IntCal20. No browser or Node calls, so the page and the tests share it.
// Method: Bronk Ramsey 2008, https://doi.org/10.1111/j.1475-4754.2008.00394.x
// As in OxCal, ages are compared as fractions of modern carbon (F14C), not as years BP. The two differ
// little for young samples and by centuries for the oldest ones.

export interface PackedCurve { cal: number[]; age: number[]; error: number[] }

/** The curve on every calendar year from AD 1950 (0 cal BP) back to its end. */
export interface Curve { age: Float64Array; error: Float64Array; end: number; lowest: number }

export function unpack(p: PackedCurve): Curve {
  const sum = (d: number[]) => { let t = 0; return d.map((v) => (t += v)) }
  const cal = sum(p.cal), age = sum(p.age), error = sum(p.error)
  const end = cal[cal.length - 1]
  const out = { age: new Float64Array(end + 1), error: new Float64Array(end + 1), end, lowest: Math.min(...age) }
  // Straight lines between the published points.
  for (let i = 1; i < cal.length; i++) {
    for (let t = cal[i - 1]; t <= cal[i]; t++) {
      const k = (t - cal[i - 1]) / (cal[i] - cal[i - 1])
      out.age[t] = age[i - 1] + k * (age[i] - age[i - 1])
      out.error[t] = error[i - 1] + k * (error[i] - error[i - 1])
    }
  }
  return out
}

/** The share of a normal curve within one and two standard deviations. */
export const LEVELS = [0.682689, 0.9545] as const

/** Libby's mean life, which turns a radiocarbon age into F14C (Stuiver and Polach 1977). */
export const fraction = (age: number) => Math.exp(-age / 8033)

/** A range holding less than this is left out, since it would read as 0.0%. */
const SLIVER = 0.0005

/** `from` is the older end. Both are whole years cal BP, and both belong to the range. */
export interface Range { from: number; to: number; p: number }

export interface Result {
  age: number
  error: number
  /** 68.3% and 95.4% highest density ranges, oldest first. */
  one: Range[]
  two: Range[]
  /** Probability of each year cal BP, from `first` on. */
  p: Float64Array
  first: number
  /** The 95.4% ranges run into an end of the curve, so they may really reach further. */
  cutYoung: boolean
  cutOld: boolean
}

export type Refusal = { refused: string }

function ranges(p: Float64Array, order: number[], first: number, level: number): Range[] {
  const inside = new Uint8Array(p.length)
  let sum = 0
  for (const i of order) {
    inside[i] = 1
    sum += p[i]
    if (sum >= level) break
  }
  const out: Range[] = []
  for (let i = p.length - 1; i >= 0; i--) {
    if (!inside[i]) continue
    let share = 0, j = i
    for (; j >= 0 && inside[j]; j--) share += p[j]
    if (share >= SLIVER) out.push({ from: first + i, to: first + j + 1, p: share })
    i = j
  }
  return out
}

export function calibrate(curve: Curve, age: number, error: number): Result | Refusal {
  if (!Number.isFinite(age) || !Number.isFinite(error)) return { refused: 'Give both the age and its error as numbers.' }
  if (age < 0) return { refused: 'A negative age means carbon from after 1950, which IntCal20 does not cover.' }
  if (error <= 0) return { refused: 'The error must be more than 0, as printed beside the age.' }
  if (error > 5000) return { refused: 'An error over 5,000 years is too wide to calibrate. Check the two numbers.' }
  const oldest = curve.age[curve.end]
  if (age > oldest) return { refused: `IntCal20 ends at ${Math.round(oldest).toLocaleString('en-US')} radiocarbon years BP, and this age is older. No range is given.` }

  const measured = fraction(age), spread = measured * error / 8033
  const density = new Float64Array(curve.end + 1)
  let total = 0, nearest = Infinity
  for (let t = 0; t <= curve.end; t++) {
    // The curve's own error and the laboratory's add as squares.
    const at = fraction(curve.age[t])
    const variance = spread * spread + (at * curve.error[t] / 8033) ** 2
    const z2 = (measured - at) ** 2 / variance
    if (z2 < nearest) nearest = z2
    density[t] = Math.exp(-z2 / 2) / Math.sqrt(variance)
    total += density[t]
  }
  // No year on the curve comes within three standard deviations of this age.
  if (nearest > 9) return { refused: 'This age is younger than anything on IntCal20, which stops at AD 1950. No range is given.' }

  // Keep only the years that could matter.
  let peak = 0
  for (const v of density) if (v > peak) peak = v
  let first = 0, last = curve.end
  while (density[first] < peak * 1e-7) first++
  while (density[last] < peak * 1e-7) last--
  const p = density.slice(first, last + 1)
  for (let i = 0; i < p.length; i++) p[i] /= total

  const order = [...p.keys()].sort((a, b) => p[b] - p[a])
  const [one, two] = LEVELS.map((level) => ranges(p, order, first, level))
  return { age, error, one, two, p, first, cutYoung: two.at(-1)!.to === 0, cutOld: two[0].from === curve.end }
}
