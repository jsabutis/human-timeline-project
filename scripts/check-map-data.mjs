// Fails the build when the packed map data is wrong. Run after npm run map-data.
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { geoArea, geoEqualEarth, geoPath } from 'd3-geo'
import { groups } from '../src/data/groups.ts'
import { inside, neighbors, signedArea } from './map-geometry.mjs'
import { LINE_START, readEvents } from './events.mjs'
import { projection } from './map-projection.mjs'
import { readPeoples } from './peoples.mjs'
import { readRoutes } from './routes.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const OUT = path.resolve(process.env.MAP_OUT ?? path.join(ROOT, 'public/map-data'))
const peoples = readPeoples()
const text = (f) => fs.readFileSync(path.join(OUT, f), 'utf8')
const baseText = text('base.json'), statesText = text('states.json'), peoplesText = text('peoples.json')
const base = JSON.parse(baseText), states = JSON.parse(statesText), layer = JSON.parse(peoplesText)

let failed = 0
const check = (name, bad, note = '') => {
  if (bad.length) failed++
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name}${note ? ` (${note})` : ''}`)
  for (const b of bad.slice(0, 15)) console.log(`       ${b}`)
  if (bad.length > 15) console.log(`       and ${bad.length - 15} more`)
}

function decode(p) {
  const out = [[p[0], p[1]]]
  for (let i = 2; i < p.length; i += 2) out.push([out.at(-1)[0] + p[i], out.at(-1)[1] + p[i + 1]])
  return out
}
const rings = states.rings.map(decode)
const { entities, records } = states
const label = (r) => `${entities[r[0]]?.name} ${r[1]} to ${r[2]}`

/** Even-odd area: nesting depth decides whether a ring adds or cuts. */
function area(list) {
  let sum = 0
  list.forEach((r, i) => {
    const mid = [(r[0][0] + r[1][0]) / 2 + 0.01, (r[0][1] + r[1][1]) / 2 + 0.013]
    const depth = list.filter((o, j) => j !== i && Math.abs(signedArea(o)) > Math.abs(signedArea(r)) && inside(mid, [o])).length
    sum += (depth % 2 ? -1 : 1) * Math.abs(signedArea(r))
  })
  return sum
}
// Square kilometers in one square map unit, from the Earth's radius alone.
const scale = geoEqualEarth().fitWidth(base.w, { type: 'Sphere' }).scale()
const KM2 = (6371.0072 / scale) ** 2

// ── Structure ───────────────────────────────────────────────────────────────

const groupIds = new Set(groups.map((g) => g.id))
check('entities', entities.filter((e) => !e.name || !groupIds.has(e.group) || !(e.shade >= 0 && e.shade < groups[0].shades.length)).map((e) => e.name), `${entities.length}`)
check('records point at real entities and rings', records.filter((r) => !entities[r[0]] || !r[6].length || r[6].some((k) => !rings[k])).map(label), `${records.length}`)
check('years are valid, ordered and never zero', records.filter((r) => r[1] > r[2] || !r[1] || !r[2]).map(label))
check('records are sorted by first year', records.filter((r, i) => i && records[i - 1][1] > r[1]).map(label))
check('whole numbers only', [...states.rings, ...base.land].filter((p) => p.some((v) => !Number.isInteger(v))).map((_, i) => `ring ${i}`))
const spans = new Map()
for (const r of records) { if (!spans.has(r[0])) spans.set(r[0], []); spans.get(r[0]).push(r) }
check('no state is drawn twice in one year', [...spans.values()].flatMap((l) => l.filter((r, i) => i && l[i - 1][2] >= r[1])).map(label))

// ── Peoples ─────────────────────────────────────────────────────────────────

const theirRings = layer.rings.map(decode)
const theirName = (r) => `${layer.entities[r[0]]?.name} ${r[1]} to ${r[2]}`
const TODAY = 2026
const phases = peoples.flatMap((p) => p.phases.map((f) => ({ p, f, name: `${p.name} ${f.from} to ${f.to}` })))

check('peoples have unique ids and names', peoples.filter((p, i) => peoples.findIndex((q) => q.id === p.id || q.name === p.name) !== i).map((p) => p.id), `${peoples.length}`)
check('peoples years are valid, ordered and never zero', phases.filter(({ f }) => !(f.from <= f.to && f.from && f.to && f.to <= TODAY && Number.isInteger(f.from) && Number.isInteger(f.to))).map((x) => x.name), `${phases.length} phases`)
check('phases of one people never overlap', phases.filter(({ p, f }) => p.phases.some((g) => g !== f && g.from <= f.to && g.to >= f.from)).map((x) => x.name))

/** Do the two edges cross, away from their ends? */
const cross = (a, b, c, d) => {
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}
check('outlines are closed shapes that never cross themselves', phases.filter(({ f }) => {
  const s = f.shape.map(([lon, lat], i) => [i && lon < f.shape[0][0] - 180 ? lon + 360 : lon, lat])
  const distinct = new Set(s.map(String)).size
  return distinct < 3 || distinct !== s.length || s.some((a, i) => s.some((c, j) => j > i && cross(a, s[(i + 1) % s.length], c, s[(j + 1) % s.length])))
}).map((x) => x.name))
check('every people has a source', peoples.filter((p) => !p.sources.some((s) => s.title && /^https:\/\//.test(s.url))).map((p) => p.name))
check('every people carries its file name', layer.entities.filter((e, i) => e.id !== peoples[i]?.id).map((e) => e.name))
check('no dashes in peoples copy', peoples.filter((p) => /[\u2013\u2014]/.test(p.name + p.desc + p.sources.map((s) => s.title).join(''))).map((p) => p.name))
check('every phase is packed with rings', layer.records.length === phases.length ? layer.records.filter((r) => !layer.entities[r[0]] || !r[6].length || r[6].some((k) => !theirRings[k] || theirRings[k].length < 3)).map(theirName) : [`${layer.records.length} packed for ${phases.length} phases, run npm run map-data`])
check('peoples labels sit inside their outline', layer.records.filter((r) => !inside([r[4] + 0.001, r[5] + 0.001], r[6].map((k) => theirRings[k])) && r[3] > 5000).map(theirName))

const stateSpans = (name) => records.filter((r) => entities[r[0]].name === name)
check('state borders win for their years', phases.filter(({ p, f }) => (p.same ?? []).some((n) => !stateSpans(n).length || stateSpans(n).some((r) => r[1] <= f.to && r[2] >= f.from))).map((x) => x.name))

const shown = (year) => layer.records.filter((r) => r[1] <= year && r[2] >= year).map((r) => layer.entities[r[0]].name)
check('known moments', [[500, 'Nazca'], [500, 'Early Ghana'], [-3000, 'Caral-Supe'], [-5000, 'Chinchorro'], [-1000, 'Cupisnique'], [500, 'Casarabe'], [1000, 'Sicán (Lambayeque)'], [1450, 'Mapuche']].filter(([y, n]) => !shown(y).includes(n)).map(([y, n]) => `${n} missing in ${y}`))

// ── True scale ──────────────────────────────────────────────────────────────

const errors = records.filter((r) => r[3] > 50000).map((r) => ({ r, e: area(r[6].map((k) => rings[k])) * KM2 / r[3] - 1 }))
const sorted = errors.map((x) => Math.abs(x.e)).sort((a, b) => a - b)
check('states over 50,000 square km are within 2% of their true area', errors.filter((x) => Math.abs(x.e) > 0.02).sort((a, b) => Math.abs(b.e) - Math.abs(a.e)).map((x) => `${label(x.r)}: ${(x.e * 100).toFixed(1)}%`),
  `${errors.length} records, median ${(sorted[sorted.length >> 1] * 100).toFixed(2)}%, worst ${(sorted.at(-1) * 100).toFixed(2)}%`)

// Compared with areas measured on the sphere, which no flat map can distort.
const project = geoEqualEarth().rotate([-11, 0]).fitWidth(base.w, { type: 'Sphere' })
const cached = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, '.cache', `${f}.geojson`), 'utf8')).features
const onSphere = (f) => { const a = geoArea(f); return Math.min(a, 4 * Math.PI - a) * 6.3710072 ** 2 }
const landTrue = cached('ne_50m_land').reduce((s, f) => s + onSphere(f), 0)
const landDrawn = area(base.land.map(decode)) * KM2 / 1e6
check('all land within 1% of its area on the sphere', Math.abs(landDrawn / landTrue - 1) > 0.01 ? [`${landDrawn.toFixed(1)} against ${landTrue.toFixed(1)}`] : [], `${landDrawn.toFixed(1)} million square km`)
const drawn = (pick) => cached('ne_50m_admin_0_countries').filter((f) => pick(f.properties)).reduce((s, f) => s + Math.min(geoPath(project).area(f), geoPath(project).area({ type: 'Sphere' }) - geoPath(project).area(f)) * KM2 / 1e6, 0)
const africa = drawn((p) => p.CONTINENT === 'Africa'), greenland = drawn((p) => p.NAME === 'Greenland')
check('Africa is about 14 times Greenland', Math.abs(africa / greenland - 14) > 0.5 ? [`${(africa / greenland).toFixed(1)} times`] : [], `${africa.toFixed(1)} and ${greenland.toFixed(2)} million square km, ${(africa / greenland).toFixed(1)} times`)
const height = geoPath(project).bounds({ type: 'Sphere' })[1][1]
check('sheet size', Math.abs(height - base.h) > 1 ? [`${height} against ${base.h}`] : [])

// ── Reading the map ─────────────────────────────────────────────────────────

check('labels sit inside their state', records.filter((r) => !inside([r[4] + 0.001, r[5] + 0.001], r[6].map((k) => rings[k])) && r[3] > 5000).map(label))
// States and peoples together: a people touching a state must differ too.
const nE = entities.length, nR = rings.length
const all = [...entities, ...layer.entities]
const together = [...records, ...layer.records.map((r) => [r[0] + nE, r[1], r[2], r[3], r[4], r[5], r[6].map((k) => k + nR)])].sort((a, b) => a[1] - b[1])
const linked = new Set(peoples.flatMap((p, i) => (p.same ?? []).map((n) => `${entities.findIndex((e) => e.name === n)} ${nE + i}`)))
const clash = []
for (const [a, set] of neighbors(together, [...rings, ...theirRings])) for (const b of set) if (a < b && !linked.has(`${a} ${b}`) && all[a].group === all[b].group && all[a].shade === all[b].shade) clash.push(`${all[a].name} and ${all[b].name}`)
check('neighbors never share a color', clash)
check('peoples use real colors', layer.entities.filter((e) => !groupIds.has(e.group) || !(e.shade >= 0 && e.shade < groups[0].shades.length)).map((e) => e.name))

const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
check('color contrast', groups.flatMap((g) => g.shades.flatMap((s, i) => [
  ratio('#111111', s.fill) < 4.5 && `${g.id} ${i} text ${ratio('#111111', s.fill).toFixed(2)}`,
  ...['#FAFAF8', '#E9EEF0', s.fill].map((b) => ratio(s.line, b) < 3 && `${g.id} ${i} line on ${b} ${ratio(s.line, b).toFixed(2)}`),
])).filter(Boolean))
const kb = (gzipSync(baseText).length + gzipSync(statesText).length + gzipSync(peoplesText).length) / 1e6
check('under 2 MB compressed', kb > 2 ? [`${kb.toFixed(2)} MB`] : [], `${kb.toFixed(2)} MB`)

// ── Coast, ice, finds, routes and World Heritage ────────────────────────────

const load = (n) => JSON.parse(text(`${n}.json`))
const coast = load('coast'), ice = load('ice'), finds = load('finds'), heritage = load('heritage'), writing = load('heritage-text'), routes = load('routes').routes
/** Is this place dry in this year, counting only land that is sea today? */
const bands = coast.steps.map((b) => ({ until: b.until, rings: b.rings.map(decode) }))
const dry = (place, year) => { const [x, y] = projection(place); return bands.some((b) => b.until >= year && inside([x + 0.013, y + 0.017], b.rings)) }
const PLACES = {
  Beringia: [[-169.5, 66], -20000, -8000], Doggerland: [[3, 55], -10000, -5000], 'Torres Strait': [[142.2, -10.3], -15000, -5000],
  'the Java Sea': [[111, -5], -18000, -7000], 'the Persian Gulf': [[51, 28], -16000, -6000], 'Bass Strait': [[146, -39.7], -18000, -8000],
}
check('land bridges open and close on time', Object.entries(PLACES).flatMap(([name, [at, open, shut]]) => [!dry(at, open) && `${name} should be dry in ${open}`, dry(at, shut) && `${name} should be sea in ${shut}`]).filter(Boolean),
  `Beringia last dry about ${-bands.find((b) => { const [x, y] = projection(PLACES.Beringia[0]); return inside([x + 0.013, y + 0.017], b.rings) }).until} BC`)
check('coast bands are in order', coast.steps.filter((b, i) => i && b.until <= coast.steps[i - 1].until).map((b) => b.until), `${coast.steps.length} steps`)
const iceAt = (place, year) => { const [x, y] = projection(place); return ice.steps.find((b) => b.from <= year && b.to >= year)?.rings.some((r) => inside([x + 0.013, y + 0.017], [decode(r)])) ?? false }
const ICED = [['Hudson Bay', [-85, 60], -18000, true], ['Stockholm', [18, 59.3], -18000, true], ['Stockholm', [18, 59.3], 1500, false], ['Chicago', [-87.7, 41.9], -5000, false], ['central Greenland', [-40, 73], 2000, true], ['the South Pole', [0, -89], 2000, true], ['Paris', [2.3, 48.9], -18000, false]]
check('ice covers the right places', ICED.filter(([, at, year, want]) => iceAt(at, year) !== want).map(([name, , year, want]) => `${name} in ${year} should ${want ? '' : 'not '}be under ice`), `${ice.steps.length} steps`)
check('ice and find years leave no gap', [ice, finds].flatMap((f) => f.steps.filter((b, i) => i && b.from - f.steps[i - 1].to !== 1 && !(f.steps[i - 1].to === -1 && b.from === 1)).map((b, i) => `before ${b.from}`)))
const findSites = finds.at.length / 2
check('finds point at real places', finds.steps.filter((b) => { let v = 0; return b.ids.some((d) => (v += d) >= findSites) }).map((b) => b.from), `${finds.dates} dates at ${findSites} places`)

const sites = heritage.sites
check('every World Heritage site is on the map once', [
  sites.length < 1273 && `only ${sites.length} of at least 1273`,
  ...sites.filter((s, i) => sites.findIndex((o) => o[0] === s[0]) !== i).map((s) => `${s[0]} twice`),
  ...sites.filter((s) => !(s[2] > 0 && s[2] < base.w && s[3] > 0 && s[3] < base.h)).map((s) => `${s[1]} is off the sheet`),
  ...sites.filter((s) => !s[1] || !s[7].length || s[7].some((k) => !heritage.states[k]) || !(s[5] >= 1978)).map((s) => `${s[0]} lacks a name, country or year`),
  ...sites.filter((s) => !writing.text[s[0]]).map((s) => `${s[1]} has no text entry`),
].filter(Boolean), `${sites.length} sites, ${sites.filter((s) => !writing.text[s[0]]?.[0]).length} without a description`)
const dated = JSON.parse(fs.readFileSync(new URL('../data/heritage-dates.json', import.meta.url), 'utf8'))
check('every site people made has the first year from data/heritage-dates.json', sites.filter((s) => (s[4] === 1 ? s[8] !== null : !s[8] || s[8] !== dated[s[0]]?.from)).map((s) => `${s[0]} ${s[1]}: ${s[8]}, run npm run map-layers -- heritage`),
  `${Object.keys(dated).length} dated, ${Object.values(dated).filter((d) => d.estimate).length} of them our own estimate`)
check('known first years', [[373, -3100], [252, 1631], [274, 1450], [166, 1959], [114, -518], [80, 1000], [307, 1886]].filter(([id, y]) => sites.find((s) => s[0] === id)?.[8] !== y).map(([id]) => id))
check('no dashes or tags in World Heritage copy', sites.filter((s) => /[\u2013\u2014]|<\/?[a-z]/i.test(s[1] + writing.text[s[0]]?.[0])).map((s) => s[1]))
const KNOWN = { 274: [-72.5, -13.2], 86: [31.1, 30], 252: [78, 27.2], 437: [117, 36], 154: [147, -18] }
check('known sites are in the right place', Object.entries(KNOWN).filter(([id, at]) => { const s = sites.find((o) => o[0] === Number(id)), [x, y] = projection(at); return !s || Math.hypot(s[2] - x, s[3] - y) > 120 }).map(([id]) => id))
check('routes match data/routes', routes.length === readRoutes().length ? [] : ['run npm run map-layers'], `${routes.length} routes`)
check('route lines have rising years on the sheet', routes.filter((r) => !r.lines.length || r.lines.some((l) => l.some((v, i) => (i % 3 === 0 ? v < 0 || v > base.w : i % 3 === 1 ? v < 0 || v > base.h : i > 2 && v < l[i - 3])))).map((r) => r.name))

// ── Human remains ───────────────────────────────────────────────────────────

const marks = load('remains').remains
// Records with no published place stay off the map on purpose, and so do those before the line.
const placed = readEvents(undefined, { rank: false }).filter((e) => e.remains?.at && e.year >= LINE_START)
const recordOf = new Map(placed.map((e) => [e.id, e]))
check('remains.json matches data/events: the same ids, every on-line record with a place', [
  ...placed.filter((e) => !marks.some((m) => m.id === e.id)).map((e) => `${e.id} is missing, run npm run map-layers -- remains`),
  ...marks.filter((m) => !recordOf.has(m.id)).map((m) => `${m.id} has no record with a place on the line`),
  ...marks.filter((m, i) => marks.findIndex((o) => o.id === m.id) !== i).map((m) => `${m.id} twice`),
  ...marks.filter((m) => { const e = recordOf.get(m.id); return e && (m.label !== e.label || m.desc !== e.desc || m.year !== e.year || m.site !== e.remains.site || m.found !== e.remains.found) }).map((m) => `${m.id} differs from its record, run npm run map-layers -- remains`),
], `${marks.length} marks`)
check('every remains mark lands on the sheet, at its own place', marks.filter((m) => {
  const e = recordOf.get(m.id), [x, y] = e ? projection(e.remains.at) : [NaN, NaN]
  return !(m.x > 0 && m.x < base.w && m.y > 0 && m.y < base.h) || !(Math.hypot(m.x - x, m.y - y) < 1)
}).map((m) => m.id))
// From the start of the date range, and a tenth of the age past the year, so Play never skips one.
check('every remains mark shows long enough to be seen', marks.filter((m) => !(Number.isInteger(m.from) && Number.isInteger(m.to) && m.from <= m.year && m.to - m.year >= Math.round((2000 - m.year) / 10))).map((m) => m.id))
check('every remains mark has sources and no dashes', marks.filter((m) => !m.sources.length || !m.sources.every((s) => /^https?:\/\//.test(s.url)) || /[\u2013\u2014]/.test([m.label, m.when, m.one, m.site, m.desc, ...m.sources.map((s) => s.title)].join(' '))).map((m) => m.id))
// A mark is ink with a rim of paper. The picked frame is red, on paper inside and out.
const GROUND = { paper: '#FAFAF8', land: '#F6F4EC', water: '#E9EEF0', 'old land': '#E6DCC0', ice: '#FFFFFF' }
check('remains ink keeps 7:1 on paper, land, water, old land and ice', Object.entries(GROUND).filter(([, c]) => ratio('#111111', c) < 7).map(([n, c]) => `${n} ${c} ${ratio('#111111', c).toFixed(2)}`),
  `lowest ${Math.min(...Object.values(GROUND).map((c) => ratio('#111111', c))).toFixed(2)}, the red frame on paper ${ratio('#C4211A', GROUND.paper).toFixed(2)}`)
const more = ['coast', 'ice', 'finds', 'heritage', 'routes', 'remains'].reduce((s, n) => s + gzipSync(text(`${n}.json`)).length, 0) / 1e6
check('the extra layers stay under 0.7 MB compressed', more > 0.7 ? [`${more.toFixed(2)} MB`] : [], `${more.toFixed(2)} MB`)

console.log(failed ? `\n${failed} checks failed` : '\nall checks passed')
process.exit(failed ? 1 : 0)
