// Checks "Alive at the same time" and the moments against the packed map data.
// Reads public/map-data as it is now, so run npm run map-data first after editing the data.
import fs from 'node:fs'
import path from 'node:path'
import { geoEqualEarth } from 'd3-geo'
import { continentOf, contemporaries, distanceKm, homeOf, lonLat } from '../src/map/alive.ts'
import { moments, wellKnown } from '../src/data/moments.ts'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'public/map-data', f), 'utf8'))
const base = read('base.json'), states = read('states.json'), peoples = read('peoples.json')

let failed = 0
const check = (name, bad, note = '') => {
  if (bad.length) failed++
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name}${note ? ` (${note})` : ''}`)
  for (const b of bad.slice(0, 15)) console.log(`       ${b}`)
  if (bad.length > 15) console.log(`       and ${bad.length - 15} more`)
}

const layers = [[states, false], [peoples, true]]
const exists = (name) => layers.some(([d]) => d.entities.some((e) => e.name === name))

/** Everything on the map in one year, shaped as the page hands it over. */
function livingIn(year) {
  return layers.flatMap(([d, people]) => d.records.filter((r) => r[1] <= year && r[2] >= year)
    .map((r) => ({ i: r[0], name: d.entities[r[0]].name, x: r[4], y: r[5], area: r[3], people, sea: r[8] === 1 })))
}

// ── Projection ──────────────────────────────────────────────────────────────

const projection = geoEqualEarth().rotate([-11, 0]).precision(0).fitWidth(base.w, { type: 'Sphere' })
let worst = 0, points = 0
const off = []
for (let lon = -180; lon <= 180; lon += 2.5) for (let lat = -90; lat <= 90; lat += 2.5) {
  const [x, y] = projection([lon, lat])
  const [a, b] = lonLat(x, y, base.w, base.h)
  // Longitude has no meaning at a pole, and 180 and -180 are one meridian.
  const dLon = Math.abs(lat) === 90 ? 0 : Math.abs(((a - lon + 540) % 360) - 180)
  const error = Math.max(dLon, Math.abs(b - lat))
  worst = Math.max(worst, error)
  points++
  if (!(error < 0.05)) off.push(`${lon}, ${lat} came back as ${a.toFixed(3)}, ${b.toFixed(3)}`)
}
check('inverse projection matches d3-geo within 0.05 degrees', off, `${points} points, worst ${worst.toExponential(1)}`)

// ── Distances ───────────────────────────────────────────────────────────────

const pairs = [
  ['London to Paris', [-0.128, 51.507], [2.352, 48.857], 344],
  ['London to New York', [-0.128, 51.507], [-74.006, 40.713], 5570],
  ['Sydney to Santiago', [151.209, -33.869], [-70.669, -33.449], 11340],
  ['a quarter of the equator', [0, 0], [90, 0], 10008],
  ['across the date line', [179, 0], [-179, 0], 222],
  ['pole to pole', [0, 90], [0, -90], 20015],
]
check('distances between known places', pairs.filter(([, a, b, km]) => Math.abs(distanceKm(a, b) / km - 1) > 0.005).map(([n, a, b, km]) => `${n}: ${distanceKm(a, b).toFixed(0)}, expected ${km}`), `${pairs.length} pairs`)

// ── Continents ──────────────────────────────────────────────────────────────

const byContinent = {
  Africa: ['Old Kingdom of Egypt', 'New Kingdom of Egypt', 'Kingdom of Kush', 'Carthage', 'Kingdom of Axum', 'Mali Empire',
    'Great Zimbabwe', 'Early Ghana', 'Garamantes', 'Nok', 'Merina Kingdom', 'Morocco', 'Republic of Tunisia'],
  Asia: ['Sumerian City-States', 'Hittites', 'Sultanate of Rum', 'Ottoman Empire', 'Caucasian Iberia', 'Caucasian Albania',
    'Kingdom of Armenia', 'Han Dynasty', 'Gupta Empire', 'Mataram Kingdom', 'Singhasari', 'Jōmon', 'Natufians', 'Kingdom of Cyprus'],
  Europe: ['Roman Republic', 'Kingdom of France', 'Novgorod Republic', 'Khanate of Kazan', 'Malta', 'Kingdom of Iceland', 'Linear Pottery farmers'],
  'North America': ['Taíno', 'Inuit', 'Dorset', 'Olmec', 'Poverty Point', 'Hopewell', 'Republic of Panama', 'Republic of Costa Rica', 'Republic of Cuba'],
  'South America': ['Nazca', 'Moche', 'Tiwanaku', 'Valdivia', 'Caral-Supe', 'Muisca', 'Marajoara', 'Republic of Venezuela'],
  Oceania: ['Aboriginal Australians', 'New Guinea highlanders', 'Tonga', 'Rapa Nui', 'Māori', 'Lapita', "Republic of Hawai'i", 'Kingdom of Fiji'],
}
const wrong = []
let named = 0
for (const [expected, names] of Object.entries(byContinent)) for (const name of names) {
  named++
  const found = layers.flatMap(([d]) => d.records.filter((r) => d.entities[r[0]].name === name))
  if (!found.length) { wrong.push(`${name}: not in the data`); continue }
  // Every label the entry ever has, apart from empires that moved their weight abroad.
  const got = continentOf(...lonLat(found[0][4], found[0][5], base.w, base.h))
  if (got !== expected) wrong.push(`${name}: ${got}, expected ${expected}`)
}
check('continents of real label points', wrong, `${named} names`)

const borders = [
  ['west of the Urals', 56, 58, 'Europe'], ['east of the Urals', 62, 58, 'Asia'],
  ['north of the Caucasus', 43, 44, 'Europe'], ['Tbilisi', 44.8, 41.7, 'Asia'], ['Baku', 49.9, 40.4, 'Asia'],
  ['old Istanbul', 28.95, 41.015, 'Europe'], ['across the Bosporus', 29.1, 41.0, 'Asia'], ['Troy', 26.24, 39.96, 'Asia'],
  ['Athens', 23.7, 38, 'Europe'], ['Crete', 25, 35.2, 'Europe'], ['Valletta', 14.5, 35.9, 'Europe'], ['Tunis', 10.2, 36.8, 'Africa'],
  ['Gibraltar', -5.35, 36.14, 'Europe'], ['Tangier', -5.8, 35.77, 'Africa'], ['Cairo', 31.2, 30, 'Africa'], ['Sinai', 33.8, 29, 'Asia'],
  ['Mecca', 39.8, 21.4, 'Asia'], ['Sanaa', 44.2, 15.35, 'Asia'], ['Djibouti', 43.1, 11.6, 'Africa'], ['Reykjavik', -21.9, 64.1, 'Europe'],
  ['Nuuk', -51.7, 64.2, 'North America'], ['northeast Greenland', -20, 76, 'North America'], ['Panama City', -79.5, 9, 'North America'],
  ['Cartagena', -75.5, 10.4, 'South America'], ['Galapagos', -90.5, -0.6, 'South America'], ['Chukotka', -172, 66, 'Asia'],
  ['Aleutians', -176.6, 51.9, 'North America'], ['Santo Antao, Cabo Verde', -25.1, 17.1, 'Africa'], ['the Azores', -28, 38.6, 'Europe'], ['Manila', 121, 14.6, 'Asia'], ['Jakarta', 106.8, -6.2, 'Asia'],
  ['Timor', 125.6, -8.6, 'Asia'], ['Port Moresby', 147.2, -9.4, 'Oceania'], ['Guam', 144.8, 13.5, 'Oceania'],
]
check('continent borders', borders.filter(([, lon, lat, c]) => continentOf(lon, lat) !== c).map(([n, lon, lat, c]) => `${n}: ${continentOf(lon, lat)}, expected ${c}`), `${borders.length} places`)

// ── Homes ───────────────────────────────────────────────────────────────────

// Where each state in the capital table belongs. A misspelled name falls back to the point
// handed in, here a corner of the sheet, and fails.
const atHome = {
  Africa: ['Carthage', 'Ptolemaic Kingdom', 'Hyksos', 'Fatimid Caliphate', 'Mamluk Sultanate', 'Muhammad Ali Dynasty',
    'Kingdom of Axum', 'Almoravid Dynasty', 'Almohad Caliphate'],
  Asia: ['Assyria', 'Phoenicia', 'Palmyrene Empire', 'Umayyad Caliphate', 'Abbasid Caliphate', 'Zengid Dynasty',
    'Yarubid Dynasty', 'French India', 'French Indochina', 'Dutch East India Company', 'Dutch East Indies'],
  Europe: ['Roman Republic', 'Roman Empire', 'Kingdom of Italy', 'Eastern Roman Empire', 'Byzantine Empire', 'Latin Empire',
    'Ottoman Empire', 'Tsardom of Russia', 'Russian Empire', 'Russian Republic', 'Union of Soviet Socialist Republics',
    'Republics of the Soviet Union', 'Russian Federation', 'Kingdom of Portugal', 'Portuguese Empire', 'Portuguese Republic',
    'Estado Novo', 'Spanish Empire', 'Second Spanish Republic', 'British Empire', 'British Colonial Empire',
    'English Colonial Empire', 'First French colonial empire', 'French Fifth Republic', 'Vichy France', 'Dutch Republic',
    'Batavian Republic', 'Kingdom of Belgium', 'Denmark', 'Brandenburg-Prussia', 'Republic of Genoa', 'Golden Horde',
    'Macedonian Empire', 'Kingdom of Lysimachus', 'Greek City-States', 'Caliphate of Córdoba'],
  'North America': ['New France', 'New Netherland'],
  Oceania: ['New Caledonia'],
}
const astray = []
let homes = 0
for (const [expected, names] of Object.entries(atHome)) for (const name of names) {
  homes++
  const got = continentOf(...homeOf(name, 0, base.h / 2, base.w, base.h))
  if (!exists(name)) astray.push(`${name}: not in the data`)
  else if (got !== expected) astray.push(`${name}: ${got}, expected ${expected}`)
}
check('capitals put states on their home continent', astray, `${homes} states`)

// States left to their label points although those cross continents: no clear capital.
const NO_CAPITAL = ['Viking settlements', 'Kimek-Kipchak confederation', 'Free French']
const seen = new Map()
for (const r of states.records) {
  const { name } = states.entities[r[0]]
  if (!seen.has(name)) seen.set(name, new Set())
  seen.get(name).add(continentOf(...homeOf(name, r[4], r[5], base.w, base.h)))
}
check('no other state changes continent with its borders', [...seen].filter(([n, set]) => set.size > 1 && !NO_CAPITAL.includes(n)).map(([n, set]) => `${n}: ${[...set].join(' and ')}`), `${seen.size} states`)

const homeIn = (name, year) => {
  const l = livingIn(year).find((x) => x.name === name)
  return l ? continentOf(...homeOf(name, l.x, l.y, base.w, base.h, year)) : 'not alive'
}
check('Rome in 200 BC and Portugal in 1700 are in Europe', [['Roman Republic', -200], ['Kingdom of Portugal', 1700], ['Portuguese Empire', 1700]]
  .filter(([n, y]) => homeIn(n, y) !== 'Europe').map(([n, y]) => `${n} ${y}: ${homeIn(n, y)}`))
const moves = [
  ['Ottoman Empire', 1350, 'Asia'], ['Ottoman Empire', 1400, 'Europe'], ['Ottoman Empire', 1500, 'Europe'],
  ['Umayyad Caliphate', 740, 'Asia'], ['Umayyad Caliphate', 753, 'Europe'], ['Fatimid Caliphate', 950, 'Africa'],
  ['Kingdom of Portugal', 1807, 'Europe'], ['Kingdom of Portugal', 1815, 'South America'], ['Kingdom of Portugal', 1821, 'Europe'],
  ['Portuguese Empire', 1815, 'South America'],
]
check('capitals that moved are followed', moves.filter(([n, y, c]) => homeIn(n, y) !== c).map(([n, y, c]) => `${n} ${y}: ${homeIn(n, y)}, expected ${c}`), `${moves.length} years`)
const nazca = peoples.records.find((r) => peoples.entities[r[0]].name === 'Nazca')
check('a name without a capital keeps its label point', String(homeOf('Nazca', nazca[4], nazca[5], base.w, base.h)) === String(lonLat(nazca[4], nazca[5], base.w, base.h)) ? [] : ['Nazca moved'])

// ── Moments ─────────────────────────────────────────────────────────────────

const missing = []
for (const m of moments) {
  const alive = new Set(livingIn(m.year).map((l) => l.name))
  for (const name of m.names) if (!alive.has(name)) missing.push(`${m.year} ${m.title}: ${name}`)
}
check('every moment name is alive in its year', missing, `${moments.reduce((s, m) => s + m.names.length, 0)} names`)
check('eight moments, oldest first, never year 0', moments.length === 8 && moments.every((m, i) => m.year && (!i || moments[i - 1].year < m.year)) ? [] : [moments.map((m) => m.year).join(', ')])
check('no dashes in moment copy', moments.filter((m) => /[\u2013\u2014]/.test(m.title + m.note)).map((m) => m.title))
check('well known names are in the data', wellKnown.filter((n) => !exists(n)), `${wellKnown.length} names`)
check('well known names are listed once', wellKnown.filter((n, i) => wellKnown.indexOf(n) !== i))

// ── Contemporaries ──────────────────────────────────────────────────────────

const homeContinent = (l, year) => continentOf(...homeOf(l.name, l.x, l.y, base.w, base.h, year))
const ORDER = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania']
const subjects = [
  ['Nazca', 500], ['Inca Empire', 1450], ['Caral-Supe', -2600], ['Kingdom of Axum', 500], ['Māori', 1450],
  ['Ming Dynasty', 1450], ['Roman Republic', -200], ['Taíno', 1450], ['Olmec', -1200],
  ['Han Dynasty', -200], ['Kingdom of Portugal', 1700], ['Portuguese Empire', 1700], ['Mapuche', 1700],
  ['Kingdom of Portugal', 1815], ['Ottoman Empire', 1350],
]
/** A fixed shuffle, so a failure can be repeated. */
function shuffled(list, seed) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    seed = (seed * 48271) % 2147483647
    const j = seed % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
const problems = []
const shown = []
for (const [name, year] of subjects) {
  const living = livingIn(year)
  const subject = living.find((l) => l.name === name)
  if (!subject) { problems.push(`${name} is not alive in ${year}`); continue }
  const result = contemporaries(subject, living, base.w, base.h, year)
  const own = homeContinent(subject, year)
  const got = result.map((c) => c.continent)
  const present = new Set(living.filter((l) => l.name !== subject.name).map((l) => homeContinent(l, year)))
  for (const seed of [1, 7, 99]) {
    if (JSON.stringify(contemporaries(subject, shuffled(living, seed), base.w, base.h, year)) !== JSON.stringify(result)) problems.push(`${name} ${year}: the order of the input changes the answer`)
  }
  if (result.some((c) => c.name === subject.name)) problems.push(`${name} ${year}: lists itself`)
  if (got.includes(own)) problems.push(`${name} ${year}: lists its own continent, ${own}`)
  if (got.join() !== ORDER.filter((c) => c !== own && present.has(c)).join()) problems.push(`${name} ${year}: wants one for each other continent in order, got ${got.join(', ')}`)
  shown.push(`${name} in ${year} (${own}): ${result.map((c) => `${c.name}, ${c.continent}, ${c.km} km`).join('; ')}`)
}
check('contemporaries: one per other continent, never itself, always the same', problems, `${subjects.length} subjects`)
for (const line of shown) console.log(`     ${line}`)

console.log(failed ? `\n${failed} checks failed` : '\nall checks passed')
process.exit(failed ? 1 : 0)
