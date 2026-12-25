// BC and AD, BP, years ago and b2k. No browser or Node calls, so the page and the tests share it.
// Inside, a year is astronomical: 1 BC is 0, 2 BC is -1.

export type Scale = 'year' | 'bp' | 'ago' | 'b2k'
export const SCALES: Scale[] = ['year', 'bp', 'ago', 'b2k']

/** BC and AD with no year 0, to the astronomical count, and back. */
export const toAstro = (year: number) => (year < 0 ? year + 1 : year)
export const fromAstro = (a: number) => (a < 1 ? a - 1 : a)

/** The year each count runs back from. */
const base = (scale: Exclude<Scale, 'year'>, now: number) => (scale === 'bp' ? 1950 : scale === 'b2k' ? 2000 : now)

/** The value in one scale, from a BC or AD year. */
export const valueOf = (scale: Scale, year: number, now: number) => (scale === 'year' ? year : base(scale, now) - toAstro(year))

const LIMIT = 1e9

export type Read = { year: number; note?: string } | { refused: string }

/**
 * Reads what people type or paste into the field of one scale. A unit in the text wins over the field,
 * so "10,000 BC" means the same wherever it lands.
 */
export function readDate(text: string, field: Scale, now: number): Read {
  let s = text.trim().toLowerCase().replace(/\u2212/g, '-').replace(/(\d)[,\u00a0\u2009\u202f](?=\d{3}(?!\d))/g, '$1').replace(/\b([ab])\.\s?([cd])\.(\s?e\.)?/g, (m) => m.replace(/[.\s]/g, ''))
  s = s.replace(/^(about|around|circa|ca?\.|c(?=[\s\d])|~)\s*/, '').replace(/\.$/, '')
  if (/±|\+\/-|\+-/.test(s)) return { refused: 'An age with an error is a radiocarbon age. Use the calibration calculator below.' }
  if (/14\s?c|radiocarbon|uncal/.test(s)) return { refused: 'Radiocarbon years are not calendar years. Use the calibration calculator below.' }
  const m = /^(?:(ad|ce)\s*)?(-?(?:\d+(?:\.\d+)?|\.\d+))\s*(.*)$/.exec(s)
  if (!m) return { refused: 'That could not be read. Try 500 AD, 10000 BC, 9700 BP or 11.7 ka.' }
  const [, prefix, digits, rest] = m
  const unit = rest.replace(/\s+/g, ' ').trim()
  const size = /^(ka|kyr|kya)\b/.test(unit) ? 1e3 : /^(ma|mya|myr)\b/.test(unit) ? 1e6 : 1
  const kind = unit.replace(/^(kya|mya)\b/, 'ago').replace(/^(ka|kyr|ma|myr)\b\s*/, '')
  let scale: Scale | null = null
  let note: string | undefined
  if (prefix && !unit) scale = 'year'
  else if (/^(bc|bce|ad|ce|cal bc|cal bce|cal ad|cal ce)$/.test(kind) && !prefix && size === 1) scale = 'year'
  else if (prefix) return { refused: 'That could not be read. Try 500 AD, 10000 BC, 9700 BP or 11.7 ka.' }
  else if (/^(cal ?)?(bp|b\.p)$/.test(kind)) scale = 'bp'
  else if (kind === 'b2k') scale = 'b2k'
  else if (/^(years? ago|yrs? ago|ya|ago)$/.test(kind)) scale = 'ago'
  else if (/^(years?|yrs?)?$/.test(kind)) {
    scale = field
    if (size > 1 && field === 'year') { scale = 'bp'; note = `"${rest.split(' ')[0]}" alone was read as ${size === 1e3 ? 'thousands' : 'millions'} of years BP, before 1950.` }
  } else return { refused: 'That could not be read. Try 500 AD, 10000 BC, 9700 BP or 11.7 ka.' }

  let n = Number(digits) * size
  if (Math.abs(n - Math.round(n)) > 1e-6) return { refused: 'Use a whole number of years.' }
  n = Math.round(n) || 0
  if (Math.abs(n) > LIMIT) return { refused: 'That is too far away for this calculator.' }
  if (scale === 'year') {
    const bc = /bc/.test(kind)
    if (n === 0) return { refused: 'There is no year 0. 1 BC is followed by 1 AD.' }
    if (n < 0 && (kind || prefix)) return { refused: 'Write either a minus sign or BC and AD, not both.' }
    return { year: bc ? -n : n, note }
  }
  return { year: fromAstro(base(scale, now) - n), note }
}
