// Lists what breaks the source ranking rules: major events first, then minor, peoples and routes,
// then notes, then the journals and sites nobody has reviewed. Name entries to check only those,
// as events/<id>, peoples/<id> or routes/<id>. --json prints the same for a machine. A DOI that
// data/bibliography.json lacks is looked up and held in memory. Nothing here writes that file.
import { doiOf, record } from './bibliography.mjs'
import { MARKER, isWikipedia, readEvents } from './events.mjs'
import { readPeoples } from './peoples.mjs'
import { readRoutes } from './routes.mjs'
import { judgeEntry, loadBibliography, rankOf } from './source-rank.mjs'

const args = process.argv.slice(2)
const json = args.includes('--json')
const names = args.filter((a) => !a.startsWith('--'))
const unknown = names.filter((n) => !/^(events|peoples|routes)\/[a-z0-9-]+$/.test(n))
if (unknown.length) {
  console.error(`name entries as events/<id>, peoples/<id> or routes/<id>, not ${unknown.join(', ')}.`)
  process.exit(1)
}

const idsOf = (kind) => names.filter((n) => n.startsWith(`${kind}/`)).map((n) => n.slice(kind.length + 1))
function read(kind) {
  if (kind === 'events') return names.length && !idsOf(kind).length ? [] : readEvents(idsOf(kind), { rank: false })
  const all = (kind === 'peoples' ? readPeoples : readRoutes)(undefined, { rank: false, ids: names.length ? idsOf(kind) : undefined })
  if (!names.length) return all
  const missing = idsOf(kind).filter((id) => !all.some((e) => e.id === id))
  if (missing.length) throw new Error(`no such file in data/${kind}: ${missing.join(', ')}`)
  return all.filter((e) => idsOf(kind).includes(e.id))
}

const events = read('events').filter((e) => e.id !== MARKER)
const groups = [
  ['events', events.filter((e) => e.tier === 'major'), 'major'],
  ['events', events.filter((e) => e.tier === 'minor'), 'minor'],
  ['peoples', read('peoples')],
  ['routes', read('routes')],
]

const bibliography = { ...loadBibliography() }
const unread = []
for (const [, entries] of groups) {
  for (const s of entries.flatMap((e) => e.sources ?? [])) {
    const doi = doiOf(s.url)
    if (!doi || bibliography[s.url]) continue
    try { bibliography[s.url] = await record(doi, s.url, false) } catch (e) { unread.push(`${s.url} (${e.message})`) }
  }
}

/** True when the year is quoted from a wiki and from no other source. A rough text match. */
function onlyWiki(e) {
  if (e.sources.some((s) => s.gives)) return false
  const y = Math.abs(e.year)
  const forms = [String(y), ...(y >= 1000 ? [y.toLocaleString('en-US')] : [])]
  const has = (s) => forms.some((f) => new RegExp(`(^|[^\\d,])${f}(?!\\d|,\\d)`).test(s.says ?? ''))
  return e.sources.some((s) => isWikipedia(s.url) && has(s)) && !e.sources.some((s) => !isWikipedia(s.url) && has(s))
}

const failures = []
const notes = []
const unreviewed = new Map()
const totals = {}
let checked = 0
for (const [kind, entries, tier] of groups) {
  for (const e of entries) {
    checked++
    const id = `${kind}/${e.id}`
    const { problems, notes: said } = judgeEntry(kind, e, bibliography)
    const wikiYear = kind === 'events' && onlyWiki(e)
    if (wikiYear) problems.push({ rule: 'wiki-year', text: 'year may rest on Wikipedia: its digits are in a wiki quote and in no other.' })
    if (problems.length) failures.push({ id, tier, wikiYear, problems })
    notes.push(...said.map((n) => `${id}: ${n}`))
    for (const rule of new Set(problems.map((p) => p.rule))) totals[rule] = (totals[rule] ?? 0) + 1
    for (const s of e.sources ?? []) {
      const item = bibliography[s.url]
      if (rankOf(s.url, item).reviewed) continue
      const name = doiOf(s.url) ? item?.['container-title'] || item?.publisher || s.url : new URL(s.url).hostname.replace(/^www\./, '')
      unreviewed.set(name, (unreviewed.get(name) ?? new Set()).add(id))
    }
  }
}

if (json) {
  const rest = Object.fromEntries([...unreviewed].map(([k, v]) => [k, [...v]]))
  console.log(JSON.stringify({ checked, failing: failures.length, totals, failures, notes, unreviewed: rest, unread }, null, 1))
} else {
  for (const f of failures) console.log(`\n${f.id}${f.tier ? ` (${f.tier})` : ''}\n${f.problems.map((p) => `  [${p.rule}] ${p.text}`).join('\n')}`)
  if (notes.length) console.log(`\nnotes:\n  ${notes.join('\n  ')}`)
  if (unreviewed.size) console.log(`\nnot reviewed in data/source-ranks.json:\n  ${[...unreviewed].map(([k, v]) => `${k}: ${[...v].join(', ')}`).join('\n  ')}`)
  if (unread.length) console.log(`\nno record found for:\n  ${unread.join('\n  ')}`)
  console.log(`\nentries failing, per rule:\n${Object.entries(totals).map(([k, v]) => `  ${k}: ${v}`).join('\n') || '  none'}`)
  console.log(`${checked} entries checked, ${failures.length} failing, ${failures.reduce((n, f) => n + f.problems.length, 0)} problems.`)
}
process.exitCode = failures.length ? 1 : 0
