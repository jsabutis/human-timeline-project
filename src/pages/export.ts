// The files behind "Export these results". Loaded only when one is asked for. No quoted passages:
// the events the browser holds never had them.
import { sortedEvents, type TimelineEvent } from '../data/events'
import before from '../data/before.json' with { type: 'json' }
import { bibtex, linkOf, ris, type Item } from '../shared/cite'
import { eventsCsv } from '../shared/csv'
import { split } from '../shared/wiki'

/** Every work the events cite, once. */
async function works(events: TimelineEvent[]): Promise<Item[]> {
  const bibliography = (await import('../../data/bibliography.json')).default as unknown as Record<string, Item>
  const found = new Map<string, Item>()
  for (const s of events.flatMap((e) => split(e.sources).sources)) {
    const item = bibliography[s.url] ?? { type: 'webpage', title: s.title, URL: s.url }
    found.set(linkOf(item), item)
  }
  return [...found.values()]
}

const TYPES = { csv: 'text/csv', bib: 'application/x-bibtex', ris: 'application/x-research-info-systems' }

export async function download(kind: keyof typeof TYPES, ids: string[]) {
  const wanted = new Set(ids)
  // The finds older than the line sit in the index too, oldest first.
  const events = [...(before as unknown as TimelineEvent[]), ...sortedEvents].filter((e) => wanted.has(e.id))
  const now = new Date()
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  const body = kind === 'csv' ? eventsCsv(events) : (kind === 'bib' ? bibtex : ris)(await works(events), today)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([body], { type: `${TYPES[kind]};charset=utf-8` }))
  a.download = `${kind === 'csv' ? 'timeline-events' : 'timeline-sources'}.${kind}`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
