// Reads the peoples: one JSON file each in data/peoples, where the file name is the id.
// Outlines are our own, drawn from the site locations and regions the sources describe. Never
// trace a map, and never use GPL or Native Land data.
//
//   name       as shown on the map
//   group      a region id from src/data/groups.ts, which sets the color
//   certainty  "good", "approximate" or "disputed"
//   same       optional: state names in Cliopatria for the same people. They take over for their
//              years and share the color
//   desc       two sentences, no dashes
//   sources    one or more { title, url, gives, read, argued, says }, each one opened and read.
//              says is copied exactly; gives, read and argued are in scripts/source-rank.mjs
//   reading    optional { title, url } list, never evidence. Wikis go here
//   choice     optional: one sentence on which of two disagreeing best sources is followed, and why
//   estimate   optional, true when no source gives the dates and the years are ours
//   phases     { from, to, shape } with years inclusive, negative for BC, and no year 0.
//              shape is [longitude, latitude] corners in order; the last joins the first.
//              sea: true keeps a range over open water whole instead of cutting it to the coast.
//              certainty on a phase overrides the one for the whole entry
import fs from 'node:fs'
import path from 'node:path'
import { RANK_ERRORS, entryShape, rankProblems, sourceShape } from './source-rank.mjs'

export const DIR = path.resolve(import.meta.dirname, '../data/peoples')

const FIELDS = ['name', 'group', 'certainty', 'same', 'desc', 'choice', 'estimate', 'sources', 'reading', 'phases']
const PHASE_FIELDS = ['from', 'to', 'sea', 'certainty', 'shape']
const SOURCE_FIELDS = ['title', 'url', 'gives', 'read', 'argued', 'says']
const CERTAINTY = ['good', 'approximate', 'disputed']

/** What is wrong with one entry, in words a first-time contributor can act on. */
function problems(p) {
  const out = []
  const text = (v) => typeof v === 'string' && v.trim().length > 0
  for (const k of Object.keys(p)) if (!FIELDS.includes(k)) out.push(`"${k}" is not a field. Use ${FIELDS.join(', ')}.`)
  for (const k of ['name', 'group', 'desc']) if (!text(p[k])) out.push(`"${k}" is missing.`)
  if (!CERTAINTY.includes(p.certainty)) out.push(`"certainty" must be one of ${CERTAINTY.join(', ')}.`)
  if (p.same && !(Array.isArray(p.same) && p.same.every(text))) out.push('"same" must be a list of state names.')
  out.push(...entryShape(p))
  if (!Array.isArray(p.sources) || !p.sources.length || !p.sources.every((s) => text(s?.title) && text(s?.url))) out.push('"sources" must be a list of one or more { "title", "url" }.')
  else p.sources.forEach((s, i) => {
    const wrong = sourceShape(s)
    for (const k of Object.keys(s)) if (!SOURCE_FIELDS.includes(k)) wrong.push(`"${k}" is not a field. Use ${SOURCE_FIELDS.join(', ')}.`)
    if (/[\u2013\u2014]/.test(s.title)) wrong.push('"title" has a dash. Use a comma, a colon or "to".')
    if (s.says !== undefined && (!text(s.says) || s.says.trim().split(/\s+/).length < 4 || s.says.length > 500)) wrong.push('"says" must be 4 words or more and 500 characters or fewer.')
    out.push(...wrong.map((m) => `source ${i + 1}: ${m}`))
  })
  if (!Array.isArray(p.phases) || !p.phases.length) return [...out, '"phases" needs at least one { "from", "to", "shape" }.']
  p.phases.forEach((f, i) => {
    const at = `phase ${i + 1}`
    for (const k of Object.keys(f)) if (!PHASE_FIELDS.includes(k)) out.push(`${at}: "${k}" is not a field. Use ${PHASE_FIELDS.join(', ')}.`)
    if (!Number.isInteger(f.from) || !Number.isInteger(f.to)) out.push(`${at}: "from" and "to" must be whole years, negative for BC.`)
    if (f.certainty && !CERTAINTY.includes(f.certainty)) out.push(`${at}: "certainty" must be one of ${CERTAINTY.join(', ')}.`)
    const point = (c) => Array.isArray(c) && c.length === 2 && c.every(Number.isFinite) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90
    if (!Array.isArray(f.shape) || f.shape.length < 3 || !f.shape.every(point)) out.push(`${at}: "shape" needs three or more [longitude, latitude] corners.`)
  })
  return out
}

/** Every entry, or only the ids named, so that one broken file does not stop a check of others. */
export function readPeoples(dir = DIR, { rank = RANK_ERRORS, ids } = {}) {
  const bad = []
  const peoples = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && (!ids || ids.includes(f.slice(0, -5)))).sort().map((file) => {
    const id = file.slice(0, -5)
    let entry
    try { entry = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) } catch (e) { bad.push(`${file}: not valid JSON. ${e.message}`); return null }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) bad.push(`${file}: name the file in lowercase letters and numbers, with dashes between words.`)
    bad.push(...problems(entry).map((b) => `${file}: ${b}`))
    return { id, ...entry }
  })
  if (rank && !bad.length) bad.push(...rankProblems('peoples', peoples))
  if (bad.length) throw new Error(`data/peoples has ${bad.length} problem${bad.length > 1 ? 's' : ''}:\n  ${bad.join('\n  ')}`)
  return peoples
}

/** One corner list per line, so a changed outline is a one-line diff. */
export function format({ id, ...p }) {
  const kept = {}
  for (const k of FIELDS) if (p[k] !== undefined) kept[k] = p[k]
  const line = (o) => `{ ${Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}: ${k === 'shape' ? `[${v.map((c) => `[${c.join(', ')}]`).join(', ')}]` : k === 'gives' ? `[${v.map((x) => JSON.stringify(x)).join(', ')}]` : JSON.stringify(v)}`).join(', ')} }`
  const row = ([k, v]) => {
    if (k === 'sources' || k === 'reading') return `  "${k}": [\n${v.map((s) => `    ${line(Object.fromEntries(SOURCE_FIELDS.filter((x) => s[x] !== undefined).map((x) => [x, s[x]])))}`).join(',\n')}\n  ]`
    if (k === 'phases') return `  "phases": [\n${v.map((f) => `    ${line(Object.fromEntries(PHASE_FIELDS.filter((x) => f[x] !== undefined).map((x) => [x, f[x]])))}`).join(',\n')}\n  ]`
    return `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`
  }
  return `{\n${Object.entries(kept).map(row).join(',\n')}\n}\n`
}
