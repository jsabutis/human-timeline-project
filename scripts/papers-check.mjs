// Lists retractions, corrections, addenda and expressions of concern for every paper cited by DOI,
// from Crossref. A retraction fails unless the entry is about it. The rest are warnings to read.
// A paper that could not be checked is listed as such and never counted as clean.
// Run "npm run papers-check", or name DOIs to check only those.
import fs from 'node:fs'
import path from 'node:path'
import { cited, doiOf } from './bibliography.mjs'
import { decode, get } from './source.mjs'
import { loadRanks } from './source-rank.mjs'

const CACHE = path.resolve(import.meta.dirname, '../.cache/papers-check')

/** Entries whose text is about a retraction, and the retracted paper each one may cite. */
const ABOUT_A_RETRACTION = {
  'gunung-padang-200': ['10.1002/arp.1912'],
}
const RETRACTED = /retraction|withdrawal|removal/
/** source-rank.mjs gives a paper in this list no rank, so every retraction found must be in it. */
const LISTED = new Set(Object.keys(loadRanks().retracted ?? {}).map((d) => d.toLowerCase()))

const pause = () => new Promise((r) => setTimeout(r, 250))
const title = (w) => decode(w?.title?.[0] ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
let n = 0
async function crossref(query) {
  await pause()
  const body = await get(`https://api.crossref.org/${query}`, 'json')
  fs.writeFileSync(path.join(CACHE, `${n++}.json`), JSON.stringify(body))
  return body.message
}

/** Papers asked about in one request. Crossref reads a repeated filter as "any of these". */
const BATCH = 25
const batches = (list) => Array.from({ length: Math.ceil(list.length / BATCH) }, (_, i) => list.slice(i * BATCH, (i + 1) * BATCH))
const filter = (name, dois) => dois.map((d) => `${name}:${encodeURIComponent(d)}`).join(',')
/** Every page of a list, so that a long answer is never cut short. */
async function all(query) {
  const items = []
  for (;;) {
    const { items: more, 'total-results': total } = await crossref(`${query}&rows=200&offset=${items.length}`)
    items.push(...more)
    if (!more.length || items.length >= total) return items
  }
}

/** The notices on each paper. They sit on the paper as "updated-by" and on the notice as "update-to". */
async function notices(dois) {
  const out = new Map()
  const add = (doi, notice, type, name) => {
    const key = `${notice.toLowerCase()} ${type}`, held = out.get(doi)
    held?.set(key, { notice: notice.toLowerCase(), type, title: held.get(key)?.title || name })
  }
  const papers = await all(`works?filter=${filter('doi', dois)}`)
  for (const w of papers) out.set(w.DOI.toLowerCase(), new Map())
  for (const w of papers) for (const u of w['updated-by'] ?? []) add(w.DOI.toLowerCase(), u.DOI, u.type, '')
  for (const w of await all(`works?filter=${filter('updates', dois)}&select=DOI,title,update-to`)) {
    for (const u of w['update-to'] ?? []) add(u.DOI.toLowerCase(), w.DOI, u.type, title(w))
  }
  for (const held of out.values()) {
    for (const item of held.values()) {
      if (!item.title) item.title = await crossref(`works/${encodeURIComponent(item.notice)}`).then(title, () => '') || '(title not read)'
    }
  }
  return out
}

const papers = new Map()
for (const [url, { entries }] of cited()) {
  const doi = doiOf(url)?.toLowerCase()
  if (!doi) continue
  if (!papers.has(doi)) papers.set(doi, new Set())
  for (const e of entries) papers.get(doi).add(e.kind === 'events' ? e.id : `${e.kind}/${e.id}`)
}
const named = process.argv.slice(2).map((d) => (doiOf(d) ?? d).toLowerCase())
const list = named.length ? named : [...papers.keys()].sort()

fs.mkdirSync(CACHE, { recursive: true })
const failed = []
const warned = []
const unchecked = []
let clean = 0
const answers = new Map()
for (const batch of batches(list)) {
  try { for (const [doi, held] of await notices(batch)) answers.set(doi, held) } catch (e) { for (const doi of batch) answers.set(doi, e) }
}
for (const doi of list) {
  const ids = [...papers.get(doi) ?? []]
  const who = ids.join(', ') || 'no entry cites it'
  const held = answers.get(doi)
  if (!held || held instanceof Error) {
    unchecked.push(`${doi} (${who}): ${held ? held.message : 'Crossref has no record of it'}`)
    continue
  }
  const found = [...held.values()]
  if (!found.length) clean++
  for (const f of found) {
    const line = `${who}\n      paper  ${doi}\n      ${f.type.replace(/_/g, ' ')}  ${f.notice}: ${f.title}`
    const excused = ids.length && ids.every((id) => ABOUT_A_RETRACTION[id]?.includes(doi))
    if (RETRACTED.test(f.type) && !LISTED.has(doi)) failed.push(`${line}\n      add it to "retracted" in data/source-ranks.json`)
    else if (RETRACTED.test(f.type) && !excused) failed.push(line)
    else warned.push(line)
  }
}
if (warned.length) console.log(`warning, read the notice:\n  ${warned.join('\n  ')}`)
if (unchecked.length) console.log(`warning, not checked:\n  ${unchecked.join('\n  ')}`)
if (failed.length) console.error(`retracted:\n  ${failed.join('\n  ')}`)
console.log(`${list.length} papers: ${clean} with no notice, ${list.length - clean - unchecked.length} with notices, ${unchecked.length} not checked, ${failed.length} retraction${failed.length === 1 ? '' : 's'}.`)
process.exit(failed.length ? 1 : 0)
