// Which source wins. Events, peoples and routes all go through this one file, and it never
// touches the network: the rank of a source comes from data/bibliography.json and the reviewed
// list in data/source-ranks.json. Rules: CONTRIBUTING.md.
//
//   rank 1  peer reviewed papers and scholarly books; an original document, for what it records
//   rank 2  museums, public bodies and signed scholarly reference works
//   rank 3  news, general reference, research not yet peer reviewed, and anything not reviewed
//   none    wikis and retracted papers, which are never evidence
//
// Fields on a source: gives (the years it states for this entry, [y], [from, to], [from, null]
// or [null, to]), read ("abstract", "full" or "page") and argued (true when its words say the
// date is argued over). On an entry: choice, estimate and reading.
import fs from 'node:fs'
import path from 'node:path'
import { isWiki } from '../src/shared/wiki.ts'

/** Rank problems stop the build like any other. Set false only to list them all without stopping. */
export const RANK_ERRORS = true

const DATA = path.resolve(import.meta.dirname, '../data')
const load = (name) => JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8'))
let ranksHeld, bibliographyHeld
export const loadRanks = () => (ranksHeld ??= load('source-ranks.json'))
export const loadBibliography = () => (bibliographyHeld ??= load('bibliography.json'))

export const READ = ['abstract', 'full', 'page']
const PAPERS = 'Papers and scholarly books'
const GENERAL = 'News and general reference'
const TODAY = 2026
const text = (v) => typeof v === 'string' && v.trim().length > 0

const doiIn = (url) => {
  const doi = /^https?:\/\/(?:dx\.)?doi\.org\/(10\.[^#?]+)/.exec(url)?.[1]
  return doi && decodeURIComponent(doi).toLowerCase()
}

// ── Rank ────────────────────────────────────────────────────────────────────

const found = (entry) => ({ rank: entry.rank, kind: entry.kind, reason: entry.reason, reviewed: true })
const unlisted = (what) => ({ rank: 3, kind: GENERAL, reason: `${what} is not in data/source-ranks.json yet.`, reviewed: false })
const own = (list, key) => (key && list && Object.hasOwn(list, key) ? list[key] : undefined)

export function rankOf(url, item, ranks = loadRanks()) {
  if (isWiki(url)) return { rank: null, kind: 'Wiki', reason: 'Anyone can edit a wiki, so it helps find sources and is never evidence.', reviewed: true }
  const doi = doiIn(url)
  if (doi) {
    const gone = Object.entries(ranks.retracted ?? {}).find(([d]) => d.toLowerCase() === doi)
    if (gone) return { rank: null, kind: 'Retracted paper', reason: gone[1].reason, reviewed: true }
    const journal = item?.['container-title']
    const listed = own(ranks.journals, journal)
    if (listed) return found(listed)
    if (/^10\.48550\/arxiv/.test(doi) || (item?.type === 'article' && !journal)) {
      return { rank: 3, kind: GENERAL, reason: 'A preprint has not been peer reviewed.', reviewed: true }
    }
    if (item?.type !== 'article-journal') {
      const house = own(ranks.publishers, item?.publisher)
      if (house) return found(house)
      return unlisted(item?.publisher ? `The publisher "${item.publisher}"` : 'This DOI')
    }
    return unlisted(journal ? `The journal "${journal}"` : 'This DOI')
  }
  let at
  try { at = new URL(url) } catch { return unlisted('This address') }
  const host = at.hostname.replace(/^www\./, '')
  const whole = `${host}${at.pathname}${at.search}`
  const listed = own(ranks.sites, whole) ?? own(ranks.sites, `${host}${at.pathname}`) ?? own(ranks.sites, host)
  return listed ? found(listed) : unlisted(`The site ${host}`)
}

// ── Shape of the new fields ─────────────────────────────────────────────────

const year = (v) => Number.isInteger(v) && v !== 0 && v <= TODAY

/** What is wrong with gives, read and argued on one source. These always stop the build. */
export function sourceShape(s) {
  const out = []
  if (s.gives !== undefined) {
    const g = s.gives
    const good = Array.isArray(g) && (g.length === 1 ? year(g[0]) : g.length === 2
      && g.every((v) => v === null || year(v)) && g.some((v) => v !== null)
      && (g[0] === null || g[1] === null || g[0] <= g[1]))
    if (!good) out.push('"gives" must be [year], [from, to], [from, null] or [null, to]. Negative is BC, there is no year 0, and from comes first.')
    if (!text(s.says)) out.push('"gives" needs "says": copy the words that state the date.')
  }
  if (s.read !== undefined && !READ.includes(s.read)) out.push(`"read" must be one of ${READ.join(', ')}.`)
  if (s.argued !== undefined && typeof s.argued !== 'boolean') out.push('"argued" must be true or false.')
  return out
}

/** What is wrong with choice, estimate and reading on an entry. */
export function entryShape(e) {
  const out = []
  if (e.choice !== undefined && (!text(e.choice) || /[–—]/.test(e.choice))) out.push('"choice" must be one plain sentence with no dashes.')
  if (e.estimate !== undefined && typeof e.estimate !== 'boolean') out.push('"estimate" must be true or false.')
  if (e.reading !== undefined) {
    const good = Array.isArray(e.reading) && e.reading.every((r) => r && text(r.title) && !/[–—]/.test(r.title)
      && /^https?:\/\/\S+$/.test(r.url ?? '') && Object.keys(r).every((k) => k === 'title' || k === 'url'))
    if (!good) out.push('"reading" must be a list of { "title", "url" }, with no dashes in a title.')
  }
  return out
}

// ── Claims ──────────────────────────────────────────────────────────────────

/** The years an entry claims: { point }, { start, end }, or null when it claims none. */
export function claimOf(type, e) {
  if (type === 'peoples') return { start: Math.min(...e.phases.map((f) => f.from)), end: Math.max(...e.phases.map((f) => f.to)) }
  if (type === 'routes') {
    const years = e.lines.flat().map((p) => p[2])
    return { start: Math.min(...years), end: e.until ?? Math.max(...years) }
  }
  const w = e.when
  if (w?.kind === 'unknown') return null
  if (w?.kind === 'range' || w?.kind === 'span') return { start: w.from, end: w.to }
  if (w?.kind === 'minimum') return { point: w.to }
  return { point: e.year }
}

const optionsOf = (type, e) => {
  const certainty = type === 'events' ? e.when?.certainty : e.certainty
  const disputed = certainty === 'disputed' || (type === 'peoples' && e.phases.some((f) => f.certainty === 'disputed'))
  return { certainty, disputed, estimate: e.estimate === true, choice: e.choice }
}

const said = (y) => (y < 0 ? `${-y} BC` : y < 1000 ? `${y} AD` : `${y}`)
function givesWords([a, b]) {
  if (b === undefined) return said(a)
  if (a === null) return `an end of ${said(b)}`
  if (b === null) return `a start of ${said(a)}`
  return `${said(a)} to ${said(b)}`
}
const yearsOf = (s) => s.gives.filter((v) => v !== null)
/** A date with one open end counts as the year it states. */
const spanOf = (s) => [Math.min(...yearsOf(s)), Math.max(...yearsOf(s))]
const startOnly = (s) => s.gives.length === 2 && s.gives[1] === null
const endOnly = (s) => s.gives.length === 2 && s.gives[0] === null
/** Two sources disagree when their dates share no year. A start and an end alone never do. */
export function disagree(a, b) {
  if ((startOnly(a) && endOnly(b)) || (endOnly(a) && startOnly(b))) return false
  const [a0, a1] = spanOf(a)
  const [b0, b1] = spanOf(b)
  return a1 < b0 || b1 < a0
}
const conflict = (list) => {
  for (let i = 0; i < list.length; i++) {
    for (let k = i + 1; k < list.length; k++) if (disagree(list[i], list[k])) return [list[i], list[k]]
  }
  return null
}

const ranked = (sources, bibliography, ranks) => sources.map((s) => ({ s, ...rankOf(s.url, bibliography[s.url], ranks) }))
const topOf = (list) => {
  if (!list.length) return []
  const best = Math.min(...list.map((x) => x.rank))
  return list.filter((x) => x.rank === best).map((x) => x.s)
}
/** The sides of a claim, each with the best ranked sources that date that side. */
function sidesOf(claim, dated) {
  const side = (name, value, has) => ({ name, value, top: topOf(dated.filter(({ s }) => has(s))) })
  if (claim.point !== undefined) return [side('date', claim.point, () => true)]
  return [side('start date', claim.start, (s) => !endOnly(s)), side('end date', claim.end, (s) => !startOnly(s))]
}
/** Events and routes must match their source exactly, so slack is 0 for them. */
const within = (y, [a, b], slack) => y >= a - slack && y <= b + slack
const hull = (list) => [Math.min(...list.flatMap(yearsOf)), Math.max(...list.flatMap(yearsOf))]

// ── Judge ───────────────────────────────────────────────────────────────────

/**
 * Problems, each { rule, text }, and notes, for one entry. Options are certainty, disputed,
 * estimate, choice, ranks, slack (years a date may miss by) and needSays.
 */
export function judge(claim, sources, bibliography, { certainty, disputed = certainty === 'disputed', estimate = false, choice, ranks = loadRanks(), slack = 0, needSays = false } = {}) {
  const problems = []
  const notes = []
  const add = (rule, words) => problems.push({ rule, text: words })
  const all = ranked(sources, bibliography, ranks)

  for (const x of all) {
    if (needSays && !text(x.s.says)) add('says', `${x.s.title} has no "says". Copy the passage that backs the entry.`)
    if (x.rank === null && x.kind === 'Wiki') add('wiki', `a wiki is listed under "sources": ${x.s.url}. Move it to "reading" and cite what backs the claim.`)
    else if (x.rank === null && x.s.gives) add('retracted', `${x.s.title} is retracted, so it cannot give a date. Remove "gives" and cite another source.`)
    else if (x.rank === null) notes.push(`${x.s.title} is retracted and counts for nothing.`)
    if (x.s.gives && !x.s.read) add('read', `${x.s.title} gives a date but has no "read". Say "abstract", "full" or "page".`)
  }

  const dated = all.filter((x) => x.rank !== null && x.s.gives)
  if (disputed) {
    const strong = dated.length && Math.min(...dated.map((x) => x.rank)) <= 2 ? topOf(dated) : []
    if (!conflict(strong) && !all.some((x) => x.rank !== null && x.rank <= 2 && x.s.argued)) {
      add('disputed', 'marked "disputed", but the best dated sources, of rank 1 or 2, do not disagree and none of rank 1 or 2 says the date is argued over. Use another certainty, or add a source of the same rank that disagrees.')
    }
  }
  if (!claim) return { problems, notes }

  if (estimate) {
    if (dated.length) add('estimate', `marked "estimate", but ${dated[0].s.title} gives ${givesWords(dated[0].s.gives)}. Remove "estimate" and use that date.`)
    else if (certainty !== 'approximate') add('estimate', 'an "estimate" must have the certainty "approximate".')
    return { problems, notes }
  }
  if (!dated.length) {
    add('no-date', 'no source gives a date. Add "gives" and "read" to the source that states it, or mark the entry "estimate" with the certainty "approximate".')
    return { problems, notes }
  }

  const sides = sidesOf(claim, dated)
  const covers = [claim.point ?? claim.start, claim.point ?? claim.end]
  let split = false
  for (const { name, value, top } of sides) {
    if (!top.length) {
      add('no-date', `no source gives the ${name}, ${said(value)}. Add "gives" to the source that states it, or cite one that does.`)
      continue
    }
    const pair = conflict(top)
    const [low, high] = hull(top)
    if (pair && !split) {
      split = true
      const both = `${pair[0].title} gives ${givesWords(pair[0].gives)}, and ${pair[1].title} gives ${givesWords(pair[1].gives)}.`
      const covered = disputed && pair.every((s) => yearsOf(s).every((y) => within(y, covers, slack)))
      const chosen = text(choice) && pair.some((s) => within(value, spanOf(s), slack))
      if (!covered && !chosen) add('conflict', `the best sources disagree. ${both} Cover both and mark it "disputed", or add "choice" and follow one of them.`)
    }
    if (!within(value, [low, high], slack)) {
      const best = top[0]
      const weaker = dated.find((x) => !top.includes(x.s) && within(value, spanOf(x.s), slack))
      add('outside', `the ${name} ${said(value)} is ${value < low ? 'earlier' : 'later'} than what the best source gives. ${best.title} gives ${givesWords(best.gives)}.${weaker ? ` ${weaker.s.title} ranks lower, so it cannot change that.` : ''} Change the date, or cite a source of the same rank or higher that gives it.`)
    } else if (name === 'start date' && value - low > 100) notes.push(`starts ${value - low} years after the ${said(low)} that ${(top.find((x) => spanOf(x)[0] === low) ?? top[0]).title} gives.`)
    else if (name === 'end date' && high - value > 100) notes.push(`ends ${high - value} years before the ${said(high)} that ${(top.find((x) => spanOf(x)[1] === high) ?? top[0]).title} gives.`)
  }
  return { problems, notes }
}

/** The sources in reading order, and which of them sets the date. */
export function decide(claim, sources, bibliography, { estimate = false, ranks = loadRanks(), slack = 0 } = {}) {
  const all = ranked(sources, bibliography, ranks)
  const dated = all.filter((x) => x.rank !== null && x.s.gives)
  let sets = null
  if (claim && !estimate && dated.length) {
    const side = sidesOf(claim, dated).find((x) => x.top.length)
    sets = side?.top.find((s) => within(side.value, spanOf(s), slack)) ?? side?.top[0] ?? null
  }
  const place = (x) => (x.s === sets ? 0 : x.rank ?? 4)
  return { sources: [...all].sort((a, b) => place(a) - place(b)).map((x) => x.s), sets }
}

/** Peoples end a year before the next begins, so their start and end may miss by one year. */
const slackOf = (type) => (type === 'peoples' ? 1 : 0)

/** judge() for one entry of data/events, data/peoples or data/routes. */
export function judgeEntry(type, e, bibliography = loadBibliography(), ranks = loadRanks()) {
  return judge(claimOf(type, e), e.sources ?? [], bibliography, { ...optionsOf(type, e), ranks, slack: slackOf(type), needSays: type !== 'events' })
}

/** What the site shows of an entry's sources. The quotes stay in data/. */
export function forSite(type, e, bibliography = loadBibliography(), ranks = loadRanks()) {
  const { sources, sets } = decide(claimOf(type, e), e.sources ?? [], bibliography, { estimate: e.estimate === true, ranks, slack: slackOf(type) })
  const out = { sources: sources.map((s) => ({ title: s.title, url: s.url, ...(s === sets && { sets: true }) })) }
  if (e.reading?.length) out.reading = e.reading.map(({ title, url }) => ({ title, url }))
  if (e.choice) out.choice = e.choice
  if (e.estimate) out.estimate = true
  return out
}

/** Rank problems of many entries, for the readers: thrown when RANK_ERRORS, counted otherwise. */
export function rankProblems(type, entries) {
  return entries.flatMap((e) => (e.id === 'today-2026' ? [] : judgeEntry(type, e).problems.map((p) => `${e.id}.json: ${p.text}`)))
}
