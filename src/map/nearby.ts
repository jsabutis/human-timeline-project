// Events close to a year, for the map panel. The window widens with age:
// a few years around 1900, centuries around 3000 BC, millennia before that.
import { sortedEvents, TIMELINE_END } from '../data/events'

export interface Nearby { slug: string; label: string; year: number }

/** 1 BC is followed by 1 AD, so BC years move up one place before subtracting. */
const ordinal = (year: number) => (year < 0 ? year + 1 : year)

const windowFor = (year: number) => Math.max(5, (ordinal(TIMELINE_END) - ordinal(year)) * 0.06)

/** Nearest first; major events win a tie. "Today" appears only in the last year. */
export function eventsNear(year: number, max = 5): Nearby[] {
  const reach = windowFor(year)
  const gap = (y: number) => Math.abs(ordinal(y) - ordinal(year))
  return sortedEvents
    .filter(e => gap(e.year) <= reach && (e.label !== 'Today' || year === TIMELINE_END))
    .sort((a, b) => gap(a.year) - gap(b.year) || Number(b.tier === 'major') - Number(a.tier === 'major'))
    .slice(0, Math.max(0, max))
    .map(e => ({ slug: e.id, label: e.label, year: e.year }))
}
