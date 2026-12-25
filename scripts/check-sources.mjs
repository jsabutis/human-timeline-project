// Opens every source in data/events, and every peoples and routes source with "says", and looks
// for the words the entry quotes from it. It warns when the years in "gives" are not among
// those words. A paper
// (a doi.org link) must also go by its published title, so that a reader can look it up.
// A missing quote fails. A site that is down or refuses a script is only a warning, because
// that says nothing about the entry. Name ids to check only those, as <id> for events and as
// peoples/<id> or routes/<id>; --fresh ignores the cache.
import { readEvents } from './events.mjs'
import { readPeoples } from './peoples.mjs'
import { readRoutes } from './routes.mjs'
import { cutWords, decode, quoted, readSource } from './source.mjs'

const words = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? []
/** The first line of a paper's record is its title. One word in ten may differ, for dashes and typos. */
function titled(title, page) {
  const mine = new Set(words(title))
  const theirs = words(decode(page.split('\n')[0]))
  return theirs.filter((w) => mine.has(w)).length >= theirs.length * 0.9
}

const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
/** The ways a page may write a year: its digits, years ago, BP, ka, million years or a century. */
function stated(y, says) {
  if (y === 2026) return true
  const abs = Math.abs(y)
  const hay = says.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1')
  const ages = y < 0 ? [abs, abs + 2000, abs + 1950] : [abs, 2000 - y, 1950 - y].filter((n) => n > 0)
  const forms = [...ages.map(String), ...ages.filter((n) => n >= 1000).map((n) => `${n / 1000}`)]
  if (abs >= 1e6) forms.push(`${abs / 1e6} million`)
  const century = Math.ceil((y < 0 ? abs : y) / 100)
  return forms.some((f) => new RegExp(`(^|[^\\d.])${f.replace('.', '\\.')}(?![\\d])`).test(hay))
    || hay.includes(`${ordinal(century)} centur`) || hay.includes(`${ordinal(century)}-centur`)
    || hay.includes(`${ordinal(Math.ceil(abs / 1000))} millenni`)
}

const args = process.argv.slice(2)
const fresh = args.includes('--fresh')
const names = args.filter((a) => !a.startsWith('--'))
const eventIds = names.filter((a) => !a.includes('/'))
const idsOf = (kind) => names.length ? names.filter((n) => n.startsWith(`${kind}/`)).map((n) => n.slice(kind.length + 1)) : undefined
const wanted = (kind, list) => list.filter((e) => !names.length || names.includes(`${kind}/${e.id}`)).map((e) => ({ ...e, id: `${kind}/${e.id}` }))
const entries = [
  ...(!names.length || eventIds.length ? readEvents(eventIds) : []),
  ...wanted('peoples', readPeoples(undefined, { ids: idsOf('peoples') })),
  ...wanted('routes', readRoutes(undefined, { ids: idsOf('routes') })),
]
const sources = entries.flatMap((e) => (e.sources ?? []).map((s) => ({ id: e.id, ...s })))
const jobs = sources.filter((s) => s.says)
const unquoted = new Set(sources.filter((s) => !s.says).map((s) => s.id))
const unsaid = jobs.flatMap((j) => (j.gives ?? []).filter((y) => y !== null && !stated(y, j.says)).map((y) => `${j.id}: ${y} is in "gives" but not clearly in "says" for ${j.url}`))
const bad = []
const named = []
const cut = []
const warn = []
let next = 0
await Promise.all(Array.from({ length: 12 }, async () => {
  while (next < jobs.length) {
    const j = jobs[next++]
    try {
      const page = await readSource(j.url, { fresh })
      if (!quoted(page, j.says)) bad.push(`${j.id}: quote not on ${j.url}\n      "${j.says}"`)
      else for (const part of cutWords(page, j.says)) cut.push(`${j.id}: "${part.length > 90 ? `${part.slice(0, 40)} ... ${part.slice(-40)}` : part}"`)
      if (/\/\/doi\.org\//.test(j.url) && !titled(j.title, page)) named.push(`${j.id}: ${j.url}\n      ours:      ${j.title}\n      published: ${page.split('\n')[0]}`)
    } catch (e) {
      warn.push(`${j.id}: could not open ${j.url} (${e.message})`)
    }
  }
}))
if (unquoted.size) console.log(`${unquoted.size} peoples and routes have a source with no "says", so it was not checked.`)
if (unsaid.length) console.log(`warning, year not found in the quote:\n  ${unsaid.sort().join('\n  ')}`)
if (warn.length) console.log(`warning, not opened:\n  ${warn.sort().join('\n  ')}`)
if (bad.length) console.error(`quote not found:\n  ${bad.sort().join('\n  ')}`)
if (cut.length) console.error(`quote stops inside a word:\n  ${cut.sort().join('\n  ')}`)
if (named.length) console.error(`title is not the published one:\n  ${named.sort().join('\n  ')}`)
console.log(`${jobs.length} sources for ${new Set(jobs.map((j) => j.id)).size} entries: ${jobs.length - bad.length - warn.length} quotes found, ${bad.length} missing, ${warn.length} not opened, ${named.length} misnamed, ${cut.length} cut inside a word.`)
process.exit(bad.length || named.length || cut.length ? 1 : 0)
