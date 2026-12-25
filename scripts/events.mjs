// Reads the events: one JSON file each in data/events. The file name is the id in #e=<id> links,
// so it stays the same once the site is public, even when a date is corrected.
//
//   year     a whole number, negative for BC, and no year 0
//   when     optional, at any year: how sure the date is, on one line.
//            { "from", "to", "kind", "method", "certainty" }
//            kind "range" is one date somewhere between from and to, "span" lasted from from to to,
//            "minimum" is at least as old as to (give no from), "about" has no from or to,
//            "unknown" is for an age nobody has established: year is only where we place it
//            method     radiocarbon, uranium-series, luminescence, argon, spin-resonance, layers,
//                       style, genetic, written-record or unstated
//            certainty  good, approximate or disputed
//            Calendar years. "Years ago" and ka take off 2,000, BP and cal BP take off 1,950, or
//            2,000 when the figure is rounded to 500 years or more.
//            Never convert an uncalibrated radiocarbon age. Each value must be in a source's says
//   label    the name on the ruler
//   tier     "major" or "minor"
//   desc     two to four sentences, no dashes
//   remains  optional: human remains, and the one place they were found. Every value must be in a
//            source's says. { "kind", "by", "site", "at", "found", "part", "dated", "with", "now", "people" }
//            kind    an id in data/kinds.json: the group the remains belong to
//            by      how the link to the group was made: dna, protein, form (the shape of the bones)
//                    or context (the tools or the layer)
//            site    the site and country in plain words
//            at      optional: [longitude, latitude], one decimal at most (about 11 km). East and north
//                    are positive. Never a more exact place, and never a reburial place. Leave it out
//                    when no source publishes where the site is, often at a community's request:
//                    the record then stays off the map
//            found   optional: the year the remains themselves were found, a whole year from 1800 to
//                    2026. Leave it out when the sources give only a span of digging or a decade
//            part    optional: what was found, "A finger bone" or "Bones of 13 people"
//            dated   optional: "direct" (the remains themselves) or "layer" (what lay around them)
//            with    optional: tools or grave goods found with them
//            now     optional: where they are held, or when and to whom they were returned
//            people  optional: an id in data/peoples that the sources tie them to
//            Text values have no dashes. A year before 100,000 BC is "before the line" and is only
//            allowed with a remains block. It is stored as years ago less 2,000, like every year
//   sources  one or more { title, url, gives, read, argued, says }. says is the passage the entry
//            rests on, copied exactly; scripts/check-sources.mjs looks for it on the page.
//            gives, read and argued are explained in scripts/source-rank.mjs. No wikis
//   reading  optional { title, url } list for further reading, never evidence. Wikis go here
//   choice   optional: one sentence on which of two disagreeing best sources is followed, and why
//   estimate optional, true when no source gives a date and the year is ours
//   checked  the day the sources were last read, "YYYY-MM-DD"
//
// Run "node scripts/events.mjs" to check every file and write src/data/events.json (the line) and
// src/data/before.json (the records before the line), or name ids to check only those. In both
// files "remains" is cut to { "one", "site", "found" }. readEvents() returns every record with its
// whole remains block, early ones included: split them with year < TIMELINE_START.
import fs from 'node:fs'
import path from 'node:path'
import { RANK_ERRORS, entryShape, forSite, rankProblems, sourceShape } from './source-rank.mjs'

export const DIR = path.resolve(import.meta.dirname, '../data/events')
const OUT = path.resolve(import.meta.dirname, '../src/data/events.json')
const BEFORE = path.resolve(import.meta.dirname, '../src/data/before.json')
const KINDS = path.resolve(import.meta.dirname, '../data/kinds.json')
const PEOPLES = path.resolve(import.meta.dirname, '../data/peoples')

/** The first year of the line, as TIMELINE_START in src/data/events.ts. Earlier years are "before the line". */
export const LINE_START = -100000

const FIELDS = ['year', 'when', 'label', 'tier', 'desc', 'remains', 'choice', 'estimate', 'sources', 'reading', 'checked']
const WHEN_FIELDS = ['from', 'to', 'kind', 'method', 'certainty']
/** Which of from and to each kind takes. */
const ENDS = { range: ['from', 'to'], span: ['from', 'to'], minimum: ['to'], about: [], unknown: [] }
const METHODS = ['radiocarbon', 'uranium-series', 'luminescence', 'argon', 'spin-resonance', 'layers', 'style', 'genetic', 'written-record', 'unstated']
const CERTAINTY = ['good', 'approximate', 'disputed']
const REMAINS_FIELDS = ['kind', 'by', 'site', 'at', 'found', 'part', 'dated', 'with', 'now', 'people']
const REMAINS_BY = ['dna', 'protein', 'form', 'context']
const REMAINS_DATED = ['direct', 'layer']
const KIND_FIELDS = ['name', 'one', 'formal', 'people']
const SOURCE_FIELDS = ['title', 'url', 'gives', 'read', 'argued', 'says']
/** "Today" marks the end of the ruler. It claims nothing, so it needs no source. */
export const MARKER = 'today-2026'
const text = (v) => typeof v === 'string' && v.trim().length > 0
export const isWikipedia = (url) => /^https:\/\/([a-z-]+\.)?wikipedia\.org\//.test(url)

/** What is wrong with "when", the range or minimum behind an early date. */
function whenProblems(w, year) {
  if (!w || typeof w !== 'object' || Array.isArray(w)) return ['"when" must look like { "from": -9600, "to": -8200, "kind": "range", "method": "radiocarbon", "certainty": "good" }.']
  const out = []
  for (const k of Object.keys(w)) if (!WHEN_FIELDS.includes(k)) out.push(`when: "${k}" is not a field. Use ${WHEN_FIELDS.join(', ')}.`)
  if (!METHODS.includes(w.method)) out.push(`when: "method" must be one of ${METHODS.join(', ')}. Use "unstated" when no source says how it was dated.`)
  if (!CERTAINTY.includes(w.certainty)) out.push(`when: "certainty" must be one of ${CERTAINTY.join(', ')}.`)
  if (!Object.hasOwn(ENDS, w.kind)) return [...out, `when: "kind" must be one of ${Object.keys(ENDS).join(', ')}.`]
  const ends = ENDS[w.kind]
  for (const k of ['from', 'to']) {
    if (!ends.includes(k)) {
      if (w[k] !== undefined) out.push(`when: kind "${w.kind}" takes no "${k}". Remove it.`)
    } else if (!Number.isInteger(w[k]) || w[k] === 0) out.push(`when: kind "${w.kind}" needs "${k}", a whole year, negative for BC. There is no year 0.`)
  }
  if (out.length) return out
  if (ends.length === 2 && !(w.from < w.to)) out.push('when: "from" must be earlier than "to". BC years are negative, so -9600 comes before -8200.')
  else if (ends.length === 2 && !(year >= w.from && year <= w.to)) out.push(`when: "year" (${year}) must lie between "from" and "to".`)
  if (w.kind === 'minimum' && !(year <= w.to)) out.push(`when: for a minimum age "year" (${year}) must be "to" (${w.to}) or earlier.`)
  return out
}

const DASH = /[\u2013\u2014]/
const isPeople = (id) => typeof id === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) && fs.existsSync(path.join(PEOPLES, `${id}.json`))

let kindsHeld
/** data/kinds.json: the groups remains belong to, keyed by id. Read once. */
export function loadKinds() {
  if (kindsHeld) return kindsHeld
  try { return (kindsHeld = JSON.parse(fs.readFileSync(KINDS, 'utf8'))) } catch (e) {
    throw new Error(`data/kinds.json: ${e.code === 'ENOENT' ? 'no such file.' : `not valid JSON. ${e.message}`}`)
  }
}

/** What is wrong with data/kinds.json itself. */
export function kindProblems(kinds) {
  if (!kinds || typeof kinds !== 'object' || Array.isArray(kinds)) return ['data/kinds.json: must be an object with one entry per kind, like { "neanderthal": { "name": "Neanderthals", "one": "Neanderthal", "formal": "Homo neanderthalensis" } }.']
  const out = []
  for (const [id, k] of Object.entries(kinds)) {
    const at = `data/kinds.json: kind "${id}"`
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) out.push(`${at}: name the kind in lowercase letters and numbers, with dashes between words.`)
    if (!k || typeof k !== 'object' || Array.isArray(k)) { out.push(`${at}: must look like { "name": "Neanderthals", "one": "Neanderthal", "formal": "Homo neanderthalensis" }.`); continue }
    for (const f of Object.keys(k)) if (!KIND_FIELDS.includes(f)) out.push(`${at}: "${f}" is not a field. Use ${KIND_FIELDS.join(', ')}.`)
    for (const f of ['name', 'one', 'formal']) {
      if (!text(k[f])) out.push(`${at}: "${f}" is missing.`)
      else if (DASH.test(k[f])) out.push(`${at}: "${f}" has a dash. Use a comma or a full stop.`)
    }
    if (k.people !== undefined && !isPeople(k.people)) out.push(`${at}: "people" must be the id of a file in data/peoples. "${k.people}" is not one.`)
  }
  return out
}

/** What is wrong with "remains": the group, the link to it, and the one place the remains were found. */
export function remainsProblems(r, kinds = loadKinds()) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return ['"remains" must look like { "kind": "neanderthal", "by": "dna", "site": "Chagyrskaya Cave, Russia", "at": [83.2, 51.4], "found": 2007 }.']
  const out = []
  for (const k of Object.keys(r)) if (!REMAINS_FIELDS.includes(k)) out.push(`remains: "${k}" is not a field. Use ${REMAINS_FIELDS.join(', ')}.`)
  if (typeof r.kind !== 'string' || !Object.hasOwn(kinds, r.kind)) out.push(`remains: "kind" must be one of ${Object.keys(kinds).join(', ')}. A new kind needs a line in data/kinds.json first.`)
  if (!REMAINS_BY.includes(r.by)) out.push(`remains: "by" must be one of ${REMAINS_BY.join(', ')}. It says how the link to the group was made.`)
  if (r.dated !== undefined && !REMAINS_DATED.includes(r.dated)) out.push(`remains: "dated" must be one of ${REMAINS_DATED.join(', ')}: the remains themselves, or the layer around them.`)
  for (const k of ['site', 'part', 'with', 'now']) {
    if (r[k] === undefined) { if (k === 'site') out.push('remains: "site" is missing. Give the site and country in plain words.') }
    else if (!text(r[k])) out.push(`remains: "${k}" must be plain text.`)
    else if (DASH.test(r[k])) out.push(`remains: "${k}" has a dash. Use a comma, a full stop or "to".`)
  }
  const at = r.at
  const oneDecimal = (v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9
  if (at === undefined) { /* no published place: the record stays off the map */ }
  else if (!Array.isArray(at) || at.length !== 2 || !at.every((v) => Number.isFinite(v))) out.push('remains: "at" must be [longitude, latitude], two numbers, like [83.2, 51.4]. East and north are positive.')
  else if (!at.every(oneDecimal)) out.push('remains: "at" must have one decimal at most, which is about 11 km. The place is blurred on purpose.')
  else if (Math.abs(at[0]) > 180) out.push(`remains: "at" has longitude ${at[0]}. Longitude comes first and runs from -180 to 180.`)
  else if (Math.abs(at[1]) > 90) out.push(`remains: "at" has latitude ${at[1]}. Latitude comes second and runs from -90 to 90.`)
  if (r.found !== undefined && (!Number.isInteger(r.found) || r.found < 1800 || r.found > 2026)) out.push('remains: "found" must be the year the remains were found, a whole year from 1800 to 2026.')
  if (r.people !== undefined && !isPeople(r.people)) out.push(`remains: "people" must be the id of a file in data/peoples. ${JSON.stringify(r.people)} is not one.`)
  return out
}

const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v)

/** What is wrong with one entry, in words a first-time contributor can act on. */
function problems(id, e) {
  const out = []
  for (const k of Object.keys(e)) if (!FIELDS.includes(k)) out.push(`"${k}" is not a field. Use ${FIELDS.join(', ')}.`)
  if (!Number.isInteger(e.year) || e.year === 0) out.push('"year" must be a whole number, negative for BC. There is no year 0.')
  for (const k of ['label', 'desc']) {
    if (!text(e[k])) out.push(`"${k}" is missing.`)
    else if (/[–—]/.test(e[k])) out.push(`"${k}" has a dash. Use a comma, a full stop or "to".`)
  }
  if (!['major', 'minor'].includes(e.tier)) out.push('"tier" must be "major" or "minor".')
  if (e.when !== undefined) out.push(...whenProblems(e.when, e.year))
  if (e.remains !== undefined) out.push(...remainsProblems(e.remains))
  else if (Number.isInteger(e.year) && e.year < LINE_START) out.push(`"year" (${e.year}) is before the line, which starts at 100,000 BC (${LINE_START}). A record before the line needs a remains block.`)
  if (e.checked !== undefined ? !isDay(e.checked) : id !== MARKER) out.push('"checked" must be the day you read the sources, as "YYYY-MM-DD".')
  out.push(...entryShape(e))
  if (id === MARKER) return out
  if (!Array.isArray(e.sources) || !e.sources.length) return [...out, '"sources" is empty. Add one source or more, each opened and read.']
  e.sources.forEach((s, i) => {
    const at = `source ${i + 1}`
    for (const k of Object.keys(s)) if (!SOURCE_FIELDS.includes(k)) out.push(`${at}: "${k}" is not a field. Use ${SOURCE_FIELDS.join(', ')}.`)
    if (!text(s.title)) out.push(`${at}: "title" is missing.`)
    else if (/[–—]/.test(s.title)) out.push(`${at}: "title" has a dash. Use a comma, a colon or "to".`)
    if (!text(s.url) || !/^https?:\/\/\S+$/.test(s.url)) out.push(`${at}: "url" must be a full web address.`)
    out.push(...sourceShape(s).map((m) => `${at}: ${m}`))
    if (!text(s.says)) out.push(`${at}: "says" is missing. Copy the passage that backs the entry.`)
    else if (s.says.trim().split(/\s+/).length < 4 || s.says.length > 500) out.push(`${at}: "says" must be 4 words or more and 500 characters or fewer.`)
  })
  const pages = e.sources.map((s) => String(s.url).replace(/#.*$/, '').toLowerCase())
  if (new Set(pages).size < pages.length) out.push('the same page is listed twice. Join its passages in one "says" with " ... " between them.')
  return out
}

/** Every event, or only the ids named, oldest first. Throws one message that lists every problem. */
export function readEvents(ids, { rank = RANK_ERRORS } = {}) {
  const bad = []
  bad.push(...kindProblems(loadKinds()))
  const files = ids?.length ? ids.map((id) => `${id}.json`) : fs.readdirSync(DIR).filter((f) => f.endsWith('.json'))
  const events = files.map((file) => {
    const id = file.slice(0, -5)
    let entry
    try { entry = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')) } catch (e) { bad.push(`${file}: ${e.code === 'ENOENT' ? 'no such file.' : `not valid JSON. ${e.message}`}`); return null }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) bad.push(`${file}: name the file in lowercase letters and numbers, with dashes between words.`)
    bad.push(...problems(id, entry).map((b) => `${file}: ${b}`))
    return { id, ...entry }
  })
  if (rank && !bad.length) bad.push(...rankProblems('events', events))
  if (bad.length) throw new Error(`data/events has ${bad.length} problem${bad.length > 1 ? 's' : ''}:\n  ${bad.join('\n  ')}`)
  // A shared year puts major events first, then goes by id, so the order never depends on the disk.
  return events.sort((a, b) => a.year - b.year || (a.tier === b.tier ? 0 : a.tier === 'major' ? -1 : 1) || (a.id < b.id ? -1 : 1))
}

/** One field and one source per line, so an edit is a small diff. */
export function format({ id, ...e }) {
  const value = (v) => (Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(', ')}]` : JSON.stringify(v))
  const line = (o, order) => `{ ${order.filter((f) => o[f] !== undefined).map((f) => `${JSON.stringify(f)}: ${value(o[f])}`).join(', ')} }`
  const row = (k) => k === 'when' && e.when && typeof e.when === 'object'
    ? `  "when": ${line(e.when, WHEN_FIELDS)}`
    : k === 'remains' && e.remains && typeof e.remains === 'object' && !Array.isArray(e.remains)
    ? `  "remains": ${line(e.remains, REMAINS_FIELDS)}`
    : k === 'sources' || k === 'reading'
    ? `  "${k}": [\n${e[k].map((s) => `    ${line(s, SOURCE_FIELDS)}`).join(',\n')}\n  ]`
    : `  ${JSON.stringify(k)}: ${JSON.stringify(e[k])}`
  return `{\n${FIELDS.filter((k) => e[k] !== undefined).map(row).join(',\n')}\n}\n`
}

/** What the ruler needs of "remains": the word for one of them, the site and the year found. */
export const slimRemains = (r, kinds = loadKinds()) => ({ one: kinds[r.kind].one, site: r.site, found: r.found })

/** What the site needs: the quotes and the day checked stay in data/events. Returns every record, early ones too. */
export function buildEvents({ rank = RANK_ERRORS } = {}) {
  const events = readEvents(undefined, { rank })
  const site = events.map(({ sources, reading, choice, estimate, checked, remains, ...e }) => ({
    ...e,
    ...(remains && { remains: slimRemains(remains) }),
    ...forSite('events', { ...e, sources, reading, choice, estimate }),
  }))
  const write = (file, list) => fs.writeFileSync(file, list.length ? `[\n${list.map((e) => JSON.stringify(e)).join(',\n')}\n]\n` : '[]\n')
  write(OUT, site.filter((e) => e.year >= LINE_START))
  write(BEFORE, site.filter((e) => e.year < LINE_START))
  return events
}

if (process.argv[1] === import.meta.filename) {
  const ids = process.argv.slice(2)
  try {
    const events = ids.length ? readEvents(ids) : buildEvents()
    console.log(`${events.length} event${events.length === 1 ? '' : 's'} read, no problems.`)
    const open = rankProblems('events', events)
    if (open.length) console.log(`${open.length} source ranking problem${open.length === 1 ? '' : 's'} in ${new Set(open.map((p) => p.split(':')[0])).size} events, not yet errors. Run node scripts/rank-report.mjs.`)
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}
