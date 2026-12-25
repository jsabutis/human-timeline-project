// The rules of the index's search and filter. No DOM, so the build and the browser share them.

/** The one rule for "disputed": the date is marked so, or the entry's own text uses one of these words. */
export const isDisputed = ({ desc, when }: { desc: string; when?: { certainty: string } }) =>
  when?.certainty === 'disputed' || /\b(disputed?|disputes|debated)\b/i.test(desc)

const PLAIN: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ħ: 'h', ı: 'i', æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th', ð: 'd' }

/** Without case, accents or apostrophes, so "Gobekli" finds "Göbekli". */
export const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\p{M}'’‘ʼ]/gu, '').replace(/[øłđħıæœßþð]/g, (c) => PLAIN[c])

/** A year as people type it. null is an empty field, and a string says why it cannot be read. */
export function parseYear(text: string): number | string | null {
  const s = text.trim().toUpperCase().replace(/\./g, '').replace(/−/g, '-')
  if (!s) return null
  const m = /^(?:(AD|CE) ?)?(-)? ?(\d{1,3}(?:,\d{3})+|\d+) ?(BCE|BC|AD|CE)?$/.exec(s)
  const era = m && (m[4] ?? m[1])
  if (!m || (m[1] && m[4]) || (m[2] && era)) return 'Type a year such as 500, 500 AD, 10000 BC or -10000.'
  const n = Number(m[3].replace(/,/g, ''))
  if (n === 0) return 'There is no year 0. Type 1 BC or 1 AD.'
  return m[2] || era === 'BC' || era === 'BCE' ? -n : n
}

export interface Filter { q: string; from: string; to: string; major: boolean; paper: boolean; disputed: boolean; remains: boolean }
const TEXTS = ['q', 'from', 'to'] as const
const FLAGS = ['major', 'paper', 'disputed', 'remains'] as const

export function readFilter(search: string): Filter {
  const p = new URLSearchParams(search)
  return { q: p.get('q') ?? '', from: p.get('from') ?? '', to: p.get('to') ?? '', major: p.get('major') === '1', paper: p.get('paper') === '1', disputed: p.get('disputed') === '1', remains: p.get('remains') === '1' }
}

/** "?q=cave&to=-10000&paper=1", or nothing. "remains=1" shows only records with a remains block. */
export function writeFilter(f: Filter): string {
  const p = new URLSearchParams()
  for (const k of TEXTS) if (f[k].trim()) p.set(k, f[k])
  for (const k of FLAGS) if (f[k]) p.set(k, '1')
  return p.size ? `?${p}` : ''
}

export interface Entry {
  /** Name, text, source titles, and for remains the group, the site and how it was dated, already through plain(). */
  text: string
  /** The years it covers: its range or span, else the year it is placed at, twice. */
  from: number
  to: number
  major: boolean
  paper: boolean
  disputed: boolean
  remains: boolean
}

/** Every word must match, and the years must overlap. A year field that cannot be read is left out. */
export function matcher(f: Filter): (e: Entry) => boolean {
  const words = plain(f.q).split(/\s+/).filter(Boolean)
  const from = parseYear(f.from), to = parseYear(f.to)
  return (e) => words.every((w) => e.text.includes(w))
    && (typeof from !== 'number' || e.to >= from)
    && (typeof to !== 'number' || e.from <= to)
    && FLAGS.every((k) => !f[k] || e[k])
}
