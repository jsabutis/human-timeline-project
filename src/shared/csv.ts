// CSV as the index export and the downloads write it: a byte order mark, CRLF, every text cell
// quoted, and no cell a spreadsheet would run as a formula. No browser or Node calls.
import { TIMELINE_START, type Remains, type When } from '../data/events'
import { recordPath, SITE_URL } from './site'
import { split } from './wiki'

/** Numbers stay numbers. Text that a spreadsheet would run as a formula is led by an apostrophe. */
export const cell = (v: string | number | undefined) => {
  if (typeof v === 'number') return String(v)
  const s = v ?? ''
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`
}

export const csv = (head: string[], rows: (string | number | undefined)[][]) =>
  `\uFEFF${[head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`

export const EVENT_HEAD = ['id', 'year', 'when_kind', 'when_from', 'when_to', 'when_method', 'when_certainty', 'label', 'tier', 'text', 'source_titles', 'source_links', 'choice', 'estimate', 'record']

interface EventRow {
  id: string
  year: number
  when?: When
  label: string
  tier: string
  desc: string
  sources?: { title: string; url: string }[]
  choice?: string
  estimate?: boolean
}

/** The columns of remains.csv, and the properties of each feature in remains.geojson, less lon and lat. */
export const REMAINS_HEAD = ['id', 'label', 'year', 'years_ago', 'kind', 'group', 'formal', 'by', 'site', 'lon', 'lat', 'found', 'part', 'dated', 'with', 'now', 'people', 'record_url']

interface RemainsRow {
  id: string
  year: number
  label: string
  remains?: Remains
}

/** One record's cells, in REMAINS_HEAD order. An early record gives years_ago too: a year is stored as years ago less 2,000. */
export const remainsCells = (e: RemainsRow & { remains: Remains }, kinds: Record<string, { name: string; formal: string }>) => {
  const r = e.remains, kind = kinds[r.kind]
  return [
    e.id, e.label, e.year, e.year < TIMELINE_START ? Math.round(2000 - e.year) : undefined,
    r.kind, kind.name, kind.formal, r.by, r.site, r.at?.[0], r.at?.[1], r.found, r.part, r.dated, r.with, r.now, r.people,
    SITE_URL + recordPath('events', e.id),
  ]
}

/** Every record with a remains block, early ones too. Longitude and latitude stay empty where no source publishes the place. */
export const remainsCsv = (events: RemainsRow[], kinds: Record<string, { name: string; formal: string }>) =>
  csv(REMAINS_HEAD, events.filter((e): e is RemainsRow & { remains: Remains } => !!e.remains).map((e) => remainsCells(e, kinds)))

/** Titles and links only: the quoted passages are never read here. */
export const eventsCsv = (events: EventRow[]) => csv(EVENT_HEAD, events.map((e) => [
  e.id, e.year, e.when?.kind, e.when?.from, e.when?.to, e.when?.method, e.when?.certainty, e.label, e.tier, e.desc,
  split(e.sources ?? []).sources.map((s) => s.title).join(' | '), split(e.sources ?? []).sources.map((s) => s.url).join(' | '),
  e.choice, e.estimate ? 'yes' : '',
  // "Today" only marks the end of the ruler and has no page of its own.
  e.sources?.length ? SITE_URL + recordPath('events', e.id) : '',
]))
