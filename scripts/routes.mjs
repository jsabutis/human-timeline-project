// Reads the movement routes: one JSON file each in data/routes, where the file name is the id.
// Lines are our own rough sketch of what the sources describe, never traced from a map.
//
//   name       as shown on the map
//   kind       "people" for a movement of people, "forced" for people moved against their will,
//              "trade" for a road that goods and ideas moved along
//   certainty  "good", "approximate" or "disputed"
//   desc       two sentences, no dashes
//   sources    one or more { title, url, gives, read, argued, says }, each one opened and read.
//              says is copied exactly; gives, read and argued are in scripts/source-rank.mjs
//   reading    optional { title, url } list, never evidence. Wikis go here
//   choice     optional: one sentence on which of two disagreeing best sources is followed, and why
//   estimate   optional, true when no source gives the dates and the years are ours
//   lines      one or more lists of [longitude, latitude, year] in travel order. The line grows
//              from point to point as those years pass. Negative years are BC, and there is no
//              year 0. A branch starts with a point on the line it leaves.
//   until      optional: the year it ended, when it went on after the line was whole, as trade did.
//              Without it the line stays for a short while after its last year
import fs from 'node:fs'
import path from 'node:path'
import { RANK_ERRORS, entryShape, rankProblems, sourceShape } from './source-rank.mjs'

export const DIR = path.resolve(import.meta.dirname, '../data/routes')
const FIELDS = ['name', 'kind', 'certainty', 'desc', 'choice', 'estimate', 'sources', 'reading', 'lines', 'until']
const SOURCE_FIELDS = ['title', 'url', 'gives', 'read', 'argued', 'says']
export const KINDS = ['people', 'forced', 'trade']
const CERTAINTY = ['good', 'approximate', 'disputed']

/** What is wrong with one entry, in words a first-time contributor can act on. */
function problems(r) {
  const out = []
  const text = (v) => typeof v === 'string' && v.trim().length > 0
  for (const k of Object.keys(r)) if (!FIELDS.includes(k)) out.push(`"${k}" is not a field. Use ${FIELDS.join(', ')}.`)
  for (const k of ['name', 'desc']) if (!text(r[k])) out.push(`"${k}" is missing.`)
  if (!KINDS.includes(r.kind)) out.push(`"kind" must be one of ${KINDS.join(', ')}.`)
  if (!CERTAINTY.includes(r.certainty)) out.push(`"certainty" must be one of ${CERTAINTY.join(', ')}.`)
  if (/[\u2013\u2014]/.test(`${r.name}${r.desc}`)) out.push('No dashes in the name or description.')
  const urls = Array.isArray(r.sources) ? r.sources.filter((s) => text(s?.title) && /^https:\/\//.test(s?.url)).map((s) => s.url) : []
  if (!urls.length || new Set(urls).size < urls.length || urls.length !== r.sources.length) out.push('"sources" needs one or more different { "title", "url" }, with https links.')
  out.push(...entryShape(r))
  for (const [i, s] of (Array.isArray(r.sources) ? r.sources : []).entries()) {
    const wrong = sourceShape(s ?? {})
    for (const k of Object.keys(s ?? {})) if (!SOURCE_FIELDS.includes(k)) wrong.push(`"${k}" is not a field. Use ${SOURCE_FIELDS.join(', ')}.`)
    if (/[\u2013\u2014]/.test(s?.title ?? '')) wrong.push('"title" has a dash. Use a comma, a colon or "to".')
    if (s?.says !== undefined && (!text(s.says) || s.says.trim().split(/\s+/).length < 4 || s.says.length > 500)) wrong.push('"says" must be 4 words or more and 500 characters or fewer.')
    out.push(...wrong.map((m) => `source ${i + 1}: ${m}`))
  }
  if (!Array.isArray(r.lines) || !r.lines.length) return [...out, '"lines" needs at least one list of points.']
  if (r.until !== undefined && !(Number.isInteger(r.until) && r.lines.flat().every((p) => p[2] <= r.until))) out.push('"until" must be a whole year, at or after the last point.')
  r.lines.forEach((line, i) => {
    const point = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90 && Number.isInteger(p[2]) && p[2] !== 0
    if (!Array.isArray(line) || line.length < 2 || !line.every(point)) { out.push(`line ${i + 1}: needs two or more [longitude, latitude, year] points.`); return }
    if (line.some((p, k) => k && p[2] < line[k - 1][2])) out.push(`line ${i + 1}: years must not run backwards.`)
  })
  return out
}

/** Every entry, or only the ids named, so that one broken file does not stop a check of others. */
export function readRoutes(dir = DIR, { rank = RANK_ERRORS, ids } = {}) {
  const bad = []
  const routes = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && (!ids || ids.includes(f.slice(0, -5)))).sort().map((file) => {
    let entry
    try { entry = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) } catch (e) { bad.push(`${file}: not valid JSON. ${e.message}`); return null }
    const wrong = problems(entry)
    if (wrong.length) { bad.push(...wrong.map((b) => `${file}: ${b}`)); return null }
    const years = entry.lines.flat().map((p) => p[2])
    const from = Math.min(...years), to = entry.until ?? Math.max(...years)
    // A finished movement stays on the map for a while, so its whole line can be seen.
    const shown = entry.until ?? to + Math.max(40, Math.round((to - from) * 0.12))
    return { id: file.slice(0, -5), from, to, shown: shown || 1, ...entry }
  })
  if (rank && !bad.length) bad.push(...rankProblems('routes', routes))
  if (bad.length) throw new Error(`data/routes has ${bad.length} problem${bad.length > 1 ? 's' : ''}:\n  ${bad.join('\n  ')}`)
  return routes
}
