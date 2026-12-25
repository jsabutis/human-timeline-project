// The years of the compare page: what overlaps with what, and how to say it. No browser calls,
// so scripts/check-research.mjs tests it in node.
import { formatYear, TIMELINE_END } from '../data/events.ts'

export type Span = [from: number, to: number, disputed?: 1]
export interface Entry {
  /** The word for it in a map address, from src/shared/slugs.ts. */
  id: string
  name: string
  kind: 'state' | 'people'
  continent: string
  /** Peoples only: the file name that names the record page, and how sure we are. */
  record?: string
  certainty?: 'good' | 'approximate' | 'disputed'
  spans: Span[]
}
export interface Spans { v: number; statesTo: number; entries: Entry[] }
export type Stretch = [from: number, to: number]

export const MAX = 6
/** A continent shows this many rows. */
export const SHOWN = 12

/** A year as a place on an unbroken count: 1 BC is -1 and 1 AD is 0, so there is no hole at year 0. */
export const ord = (y: number) => (y < 0 ? y : y - 1)
export const yearAt = (o: number) => (o < 0 ? o : o + 1)

/** The unbroken stretches on record, whatever their certainty. */
export function stretches(spans: Span[]): Stretch[] {
  const out: Stretch[] = []
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1)
    if (last && ord(from) <= ord(last[1]) + 1) last[1] = ord(to) > ord(last[1]) ? to : last[1]
    else out.push([from, to])
  }
  return out
}

/** Every stretch in which at least `least` of the entries are on record at once. */
export function together(all: Span[][], least = all.length): Stretch[] {
  const steps = all.flatMap((spans) => stretches(spans).flatMap(([a, b]) => [[ord(a), 1], [ord(b) + 1, -1]]))
  steps.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const out: Stretch[] = []
  let count = 0, open: number | null = null
  for (let i = 0; i < steps.length; i++) {
    const [at, step] = steps[i]
    count += step
    if (i + 1 < steps.length && steps[i + 1][0] === at) continue
    if (count >= least && open === null) open = at
    if (count < least && open !== null) { out.push([yearAt(open), yearAt(at - 1)]); open = null }
  }
  return out
}

/** The most entries on record in any one year, and the first stretch where that happens. */
export function most(all: Span[][]): { count: number; at: Stretch | null } {
  for (let count = all.length; count > 0; count--) {
    const at = together(all, count)[0]
    if (at) return { count, at }
  }
  return { count: 0, at: null }
}

export const yearWords = (y: number) => (y >= TIMELINE_END ? 'today' : formatYear(y))
/** "750 to 900 AD", "31 BC to 13 AD". Two years in the same era name it once. */
export function rangeWords([from, to]: Stretch): string {
  if (from === to) return yearWords(from)
  const a = formatYear(from)
  return `${to < TIMELINE_END && (from < 0) === (to < 0) ? a.replace(/ (BC|AD)$/, '') : a} to ${yearWords(to)}`
}
const listed = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)
const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six']
const number = (n: number) => NUMBERS[n] ?? String(n)

/** What overlapped, in words. */
export function sentence(picked: Pick<Entry, 'name' | 'spans'>[]): string {
  const n = picked.length
  if (!n) return 'Nothing is picked yet, so there is nothing to compare.'
  if (n === 1) return `${picked[0].name} is on record ${listed(stretches(picked[0].spans).map((s) => `from ${rangeWords(s)}`))}. Add another to see what overlapped with it.`
  const all = picked.map((e) => e.spans)
  const both = together(all)
  const who = n === 2 ? 'Both' : `All ${number(n)}`
  if (both.length) {
    const when = both.length > 3
      ? `in ${both.length} separate stretches between ${yearWords(both[0][0])} and ${yearWords(both.at(-1)![1])}`
      : listed(both.map((s) => (s[0] === s[1] ? `in ${yearWords(s[0])}` : `from ${rangeWords(s)}`)))
    return `${who} overlap ${when}.`
  }
  if (n === 2) {
    const [a, b] = [...picked].sort((p, q) => p.spans[0][0] - q.spans[0][0])
    const end = stretches(a.spans).at(-1)![1], start = b.spans[0][0]
    const touch = ord(start) === ord(end) + 1
    return `The two never overlap.${touch ? ` ${b.name} begins in ${yearWords(start)}, the year after ${a.name} ends.` : ''}`
  }
  const best = most(all)
  return `The ${number(n)} are never all on record in the same year. ${best.count < 2 ? 'No two of them overlap.' : `The most at once is ${number(best.count)}, from ${rangeWords(best.at!)}.`}`
}

/** A year in which the map shows it: the middle of its longest stretch. */
export function aliveYear(spans: Span[]): number {
  const [from, to] = stretches(spans).sort((a, b) => ord(b[1]) - ord(b[0]) - (ord(a[1]) - ord(a[0])))[0]
  return yearAt(Math.floor((ord(from) + ord(to)) / 2))
}
export const mapPath = (e: Entry) => `/#y=${aliveYear(e.spans)}&who=${e.id}`

/** Accents and case do not count. */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replaceAll('’', "'").toLowerCase()

/** Names that hold every word typed, those that start with it first. */
export function search(entries: Entry[], text: string): Entry[] {
  const words = plain(text).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const typed = words.join(' ')
  return entries
    .map((e) => ({ e, name: plain(e.name) }))
    .filter(({ name }) => words.every((w) => name.includes(w)))
    .sort((a, b) => Number(b.name === typed) - Number(a.name === typed) || Number(b.name.startsWith(typed)) - Number(a.name.startsWith(typed)) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map(({ e }) => e)
}

/**
 * The rows of a continent: the names the map puts first there (wellKnown, in its order), then
 * those longest on record, up to SHOWN. They are listed oldest first.
 */
export function ofContinent(entries: Entry[], continent: string, wellKnown: string[]): { shown: Entry[]; total: number } {
  const rank = new Map(wellKnown.map((n, i) => [n, i]))
  const years = (e: Entry) => stretches(e.spans).reduce((sum, [a, b]) => sum + ord(b) - ord(a) + 1, 0)
  const all = entries.filter((e) => e.continent === continent)
  const shown = [...all]
    .sort((a, b) => (rank.get(a.name) ?? rank.size) - (rank.get(b.name) ?? rank.size) || years(b) - years(a) || (a.name < b.name ? -1 : 1))
    .slice(0, SHOWN)
    .sort((a, b) => a.spans[0][0] - b.spans[0][0])
  return { shown, total: all.length }
}
