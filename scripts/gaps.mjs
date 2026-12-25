// Shows where the record is thin, to pick what to add next: events in each stretch of time, and
// peoples and states alive on each continent. Run "npm run gaps". It only reports and never fails.
// For entries with weak or missing sources, see rank-report.mjs.
import fs from 'node:fs'
import path from 'node:path'
import { MARKER, readEvents } from './events.mjs'
import { continentOf, homeOf } from '../src/map/alive.ts'

const read = (f) => JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../public/map-data', f), 'utf8'))
const CONTINENTS = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania']
const STRETCHES = [[-100000, -40001], [-40000, -10001], [-10000, -5001], [-5000, -3001], [-3000, -2001], [-2000, -1001], [-1000, -1],
  [1, 499], [500, 999], [1000, 1499], [1500, 1799], [1800, 1899], [1900, new Date().getFullYear()]]
const year = (y) => `${Math.abs(y)} ${y < 0 ? 'BC' : 'AD'}`

const base = read('base.json')
const kinds = [['peoples', read('peoples.json')], ['states', read('states.json')]]
const lands = kinds.flatMap(([kind, d]) => d.records.map(([e, from, to, , x, y]) => {
  const { name } = d.entities[e]
  return { kind, name, from, to, continent: continentOf(...homeOf(name, x, y, base.w, base.h, from)) }
}))
const events = readEvents().filter((e) => e.id !== MARKER)

const table = STRETCHES.map(([a, b]) => {
  const names = (kind, c) => new Set(lands.filter((l) => l.kind === kind && l.continent === c && l.from <= b && l.to >= a).map((l) => l.name)).size
  return { a, b, events: events.filter((e) => e.year >= a && e.year <= b).length, cells: CONTINENTS.map((c) => [names('peoples', c), names('states', c)]) }
})

console.log('Events, then peoples + states on record on each continent\n')
console.log(['Years'.padEnd(24), 'Events'.padStart(6), ...CONTINENTS.map((c) => c.padStart(15))].join(''))
for (const r of table) console.log([`${year(r.a)} to ${year(r.b)}`.padEnd(24), String(r.events).padStart(6), ...r.cells.map(([p, s]) => `${p} + ${s}`.padStart(15))].join(''))

// A continent with nobody drawn reads as empty land, though people lived there.
const blank = table.filter((r) => r.b >= -10000).flatMap((r) => r.cells.flatMap(([p, s], i) => p + s ? [] : [`${CONTINENTS[i]}, ${year(r.a)} to ${year(r.b)}`]))
console.log(`\nNo people or state on record, after 10,000 BC:\n  ${blank.join('\n  ') || 'none'}`)

const waits = events.slice(1).map((e, i) => ({ from: events[i], to: e, years: e.year - events[i].year }))
const longest = (from) => waits.filter((w) => w.from.year >= from).sort((x, y) => y.years - x.years).slice(0, 5)
console.log(`\nLongest waits between events, since 10,000 BC:\n  ${longest(-10000).map((w) => `${w.years} years, ${w.from.label} to ${w.to.label}`).join('\n  ')}`)

// Named remains: which groups and continents they cover, and which fields are still open.
const remains = events.filter((e) => e.remains)
const kindsFile = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../data/kinds.json'), 'utf8'))
const count = (list, key) => Object.entries(list.reduce((m, e) => ({ ...m, [key(e)]: (m[key(e)] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')
console.log(`\nNamed remains: ${remains.length}, ${remains.filter((e) => e.year < -100000).length} of them before the line`)
console.log(`  by group: ${count(remains, (e) => kindsFile[e.remains.kind]?.name ?? e.remains.kind)}`)
console.log(`  by continent: ${count(remains.filter((e) => e.remains.at), (e) => continentOf(...e.remains.at))}`)
console.log(`  on the line with no published place, so off the map: ${remains.filter((e) => e.year >= -100000 && !e.remains.at).map((e) => e.label).join(', ') || 'none'}`)
console.log(`  no year found: ${remains.filter((e) => !e.remains.found).map((e) => e.label).join(', ') || 'none'}`)
