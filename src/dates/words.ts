// Years and ranges in words. No browser or Node calls.
import type { Range } from './calibrate.ts'

/** A year on the calendar, BC negative and no year 0, from years before 1950. */
export const yearOfBp = (bp: number) => (bp < 1950 ? 1950 - bp : 1949 - bp)

export function calWords({ from, to }: Range): string {
  const a = yearOfBp(from), b = yearOfBp(to)
  const era = (y: number) => (y < 0 ? 'BC' : 'AD')
  if (a === b) return `${Math.abs(a)} cal ${era(a)}`
  return era(a) === era(b) ? `${Math.abs(a)} to ${Math.abs(b)} cal ${era(a)}` : `${Math.abs(a)} cal BC to ${b} cal AD`
}

export const bpWords = ({ from, to }: Range) => (from === to ? `${from} cal BP` : `${from} to ${to} cal BP`)

export const percent = (p: number) => (p < 0.001 ? 'under 0.1%' : `${(p * 100).toFixed(1)}%`)
