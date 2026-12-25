// The events, built from data/events by scripts/events.mjs. Edit those files, not this one.
import data from './events.json' with { type: 'json' }

export type Tier = 'major' | 'minor'

export interface Source {
  title: string
  url: string
  /** On the source that set the date. */
  sets?: true
}

export type WhenKind = 'range' | 'span' | 'minimum' | 'about' | 'unknown'
export type WhenMethod = 'radiocarbon' | 'uranium-series' | 'luminescence' | 'argon' | 'spin-resonance' | 'layers' | 'style' | 'genetic' | 'written-record' | 'unstated'

/** How sure an early date is. "range" is one date somewhere inside it, "span" is how long something lasted. */
export interface When {
  /** Given for "range" and "span" only. */
  from?: number
  /** Given for "range", "span" and "minimum". */
  to?: number
  kind: WhenKind
  method: WhenMethod
  certainty: 'good' | 'approximate' | 'disputed'
}

/** How the link between remains and their group was made. */
export type RemainsBy = 'dna' | 'protein' | 'form' | 'context'

/**
 * The whole remains block of a record in data/events. Build-time code reads it through
 * readEvents() in scripts/events.mjs. The generated events.json keeps only RemainsLine.
 */
export interface Remains {
  /** An id in data/kinds.json: the group the remains belong to. */
  kind: string
  by: RemainsBy
  /** Site and country in plain words. */
  site: string
  /** [longitude, latitude], one decimal at most (about 11 km). Absent when no source publishes the place: then it is not on the map. */
  at?: [number, number]
  /** The year the remains themselves were found. Absent when the sources give only a span of digging. */
  found?: number
  /** What was found: "A finger bone". */
  part?: string
  /** "direct" is the remains themselves, "layer" is what lay around them. */
  dated?: 'direct' | 'layer'
  /** Tools or grave goods found with them. */
  with?: string
  /** Where they are held, or when and to whom they were returned. */
  now?: string
  /** An id in data/peoples that the sources tie them to. */
  people?: string
}

/** What the ruler panel needs of remains: "Neanderthal. Chagyrskaya Cave, Russia. Found 2007." */
export interface RemainsLine {
  /** The word for one of them, from data/kinds.json. */
  one: string
  site: string
  found?: number
}

export interface TimelineEvent {
  /** The file name in data/events, used in #e=<id> links. */
  id: string
  year: number
  /** How sure the date is, on entries that say so. */
  when?: When
  label: string
  tier: Tier
  desc: string
  /** Human remains, slimmed. The whole block is in data/events. */
  remains?: RemainsLine
  /** Empty only for "Today". */
  sources: Source[]
  /** Further reading, never evidence. */
  reading?: { title: string; url: string }[]
  /** Why one of two disagreeing sources is followed. */
  choice?: string
  /** No source gives a date, so the year is our own estimate. */
  estimate?: true
}

/** Oldest first. In a shared year, major events come before minor ones. */
export const sortedEvents = data as TimelineEvent[]

export const TIMELINE_START = -100000
export const TIMELINE_END = 2026
export const WRITING_YEAR = sortedEvents.find((e) => e.label === 'Writing Invented')!.year

export function formatYear(y: number): string {
  const r = Math.round(y)
  if (r === 0) return '1 BC'
  const abs = Math.abs(r) >= 10000 ? Math.abs(r).toLocaleString('en-US') : String(Math.abs(r))
  return r < 0 ? `${abs} BC` : `${abs} AD`
}

const METHOD_WORDS: Record<WhenMethod, string> = {
  radiocarbon: 'by radiocarbon',
  'uranium-series': 'by uranium series dating',
  luminescence: 'by luminescence',
  argon: 'by argon dating',
  'spin-resonance': 'by electron spin resonance',
  layers: 'by the layers it lay in',
  style: 'by its style',
  genetic: 'from genetics',
  'written-record': 'from written records',
  unstated: '',
}

/**
 * A year before the line as years ago: "3.2 million years ago", "315,000 years ago". A year is stored
 * as years ago less 2,000, so this adds the 2,000 back. Millions take two decimals at most.
 */
export function agoText(year: number): string {
  const ago = Math.round(2000 - year)
  if (ago < 1_000_000) return `${ago.toLocaleString('en-US')} years ago`
  return `${Number((ago / 1_000_000).toFixed(2))} million years ago`
}

/** A year in words: BC and AD on the line, years ago before it. */
const yearText = (y: number): string => (y < TIMELINE_START ? agoText(y) : formatYear(y))

/** The date in words: "Between 9600 and 8200 BC, by radiocarbon". Without "when" it is the year. */
export function whenText({ year, when }: Pick<TimelineEvent, 'year' | 'when'>): string {
  if (!when) return yearText(year)
  const { kind, method } = when
  // Nobody has established the age. The year is only where the entry sits on the ruler.
  if (kind === 'unknown') return `Age unknown, placed at ${yearText(year)}`
  // A range that starts before the line gives both ends as years ago, so one date never mixes
  // "years ago" with BC: "Between 140,000 and 80,000 years ago".
  const ago = when.from !== undefined && when.from < TIMELINE_START
  const end = (y: number) => (ago ? agoText(y) : yearText(y))
  // Two years in the same era name it once: "Between 9600 and 8200 BC". Two years ago in the
  // same size name the unit once: "Between 3.22 and 3.18 million years ago".
  const first = () => {
    if (ago) {
      const short = agoText(when.from!).replace(/ years ago$/, '')
      const sameSize = short.endsWith(' million') === agoText(when.to!).includes(' million ')
      return sameSize ? short.replace(/ million$/, '') : short
    }
    const a = yearText(when.from!)
    return (when.from! < 0) === (when.to! < 0) ? a.replace(/ (BC|AD)$/, '') : a
  }
  const words = kind === 'range' ? `Between ${first()} and ${end(when.to!)}`
    : kind === 'span' ? `From ${first()} to ${end(when.to!)}`
    : kind === 'minimum' ? (when.to! < TIMELINE_START ? `At least ${agoText(when.to!).replace(/ ago$/, ' old')}` : `At least as old as ${formatYear(when.to!)}`)
    : `About ${yearText(year)}`
  return METHOD_WORDS[method] ? `${words}, ${METHOD_WORDS[method]}` : words
}

/** "Nature: Narrative cave art (2024)" reads as the place and year, then the page. A title without a colon is only a page. */
export function splitTitle(title: string): { site: string; page: string } {
  const [, site, page, year] = /^([^:]+): (.+?)(?: \((\d{4})\))?$/.exec(title) ?? []
  return site ? { site: year ? `${site}, ${year}` : site, page } : { site: '', page: title }
}
