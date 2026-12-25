// Builds public/map-data from Cliopatria (CC BY 4.0), Natural Earth (public domain) and our own
// outlines in data/peoples. Raw downloads are kept in .cache.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { geoEqualEarth, geoGraticule10 } from 'd3-geo'
import mapshaper from 'mapshaper'
import { groups } from '../src/data/groups.ts'
import { inside, neighbors, signedArea } from './map-geometry.mjs'
import { H, W, canonical, curved, encode, polygonsOf, projection, rewind, tidy, trace } from './map-projection.mjs'
import { readPeoples } from './peoples.mjs'
import { forSite } from './source-rank.mjs'

const run = promisify(execFile)
const ROOT = path.resolve(import.meta.dirname, '..')
const CACHE = path.join(ROOT, '.cache')
// Set MAP_OUT to build somewhere else and check it before it goes on the page.
const OUT = path.resolve(process.env.MAP_OUT ?? path.join(ROOT, 'public/map-data'))
const peoples = readPeoples()
const MAPSHAPER = path.join(ROOT, 'node_modules/.bin/mapshaper-xl')
const VERSION = 'v0.2.2'
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'
const NE_FILES = ['ne_50m_land', 'ne_50m_lakes', 'ne_50m_rivers_lake_centerlines', 'ne_50m_admin_0_boundary_lines_land', 'ne_50m_admin_0_countries']

fs.mkdirSync(CACHE, { recursive: true })
fs.mkdirSync(OUT, { recursive: true })
const cache = (f) => path.join(CACHE, f)
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))

async function fetchTo(url, file) {
  if (fs.existsSync(cache(file))) return
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  fs.writeFileSync(cache(file), Buffer.from(await res.arrayBuffer()))
}

const touchesDateline = (g) => polygonsOf(g).some((p) => p[0].some(([x]) => Math.abs(x) > 179.99))

/** Merges pieces that Natural Earth and Cliopatria split at 180 degrees, one record at a time. */
async function mergeSeams(items) {
  const out = new Map()
  for (const { id, rings } of items) {
    const outers = rings.filter((r) => signedArea(r) > 0), holes = rings.filter((r) => signedArea(r) <= 0)
    const close = (r) => [...r, r[0]]
    const coordinates = outers.map((o) => [close(o), ...holes.filter((h) => inside(h[0], [o])).map(close)])
    const input = { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates } }
    const res = await mapshaper.applyCommands('-i in.json snap snap-interval=1.5 -dissolve2 -o out.json format=geojson precision=1', { 'in.json': input })
    const json = JSON.parse(res['out.json'])
    const geoms = json.features ? json.features.map((f) => f.geometry) : json.geometries ?? [json]
    out.set(id, geoms.flatMap(polygonsOf).flat().map((r) => tidy(r, true)).filter(Boolean))
  }
  return out
}

/** A roomy point inside the largest part: the middle of the widest clear row. */
function labelPoint(rings) {
  const big = rings.reduce((a, b) => Math.abs(signedArea(b)) > Math.abs(signedArea(a)) ? b : a)
  let y0 = Infinity, y1 = -Infinity
  for (const [, y] of big) { y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  let best = null
  for (let k = 1; k < 24; k++) {
    const t = k / 24, y = Math.floor(y0 + (y1 - y0) * t) + 0.5
    if (y >= y1) continue
    const crossings = (list) => {
      const xs = []
      for (const r of list) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        if ((r[i][1] > y) !== (r[j][1] > y)) xs.push((r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0])
      }
      return xs.sort((a, b) => a - b)
    }
    const own = crossings([big]), all = crossings(rings)
    for (let i = 0; i + 1 < all.length; i += 2) {
      const mid = (all[i] + all[i + 1]) / 2
      if (own.filter((x) => x < mid).length % 2 === 0) continue
      const score = (all[i + 1] - all[i]) * (1 - Math.abs(t - 0.5) * 0.8)
      if (!best || score > best.score) best = { score, x: mid, y }
    }
  }
  return best ? [best.x, best.y] : big[0]
}

// ── Regions ─────────────────────────────────────────────────────────────────

function regionOf([lon, lat]) {
  if (lon < -140 && lat < 30) return 'southeast-asia' // Hawaii is Polynesia
  if (lon < -30) {
    if (lat > 60 && lon > -58) return 'north-america'
    if (lat < 13 && lon > -82) return 'south-america'
    if (lat < 24 || (lat < 28 && lon < -97)) return lat < 7 ? 'south-america' : 'mesoamerica'
    return 'north-america'
  }
  if (lat < 37.5 && lon < 34 && !(lat > 34.4 && lon > 11.5)) {
    if (lat > 18 && !(lon < -5 && lat < 21)) return 'north-africa'
    if (lat > 12 && lon > 24) return 'north-africa'
    if (lon < 16 && lat > 3.5) return 'west-africa'
    return 'south-africa'
  }
  if (lon < 52 && lat < 12 || (lon < 43 && lat < 18 && lon < 39.5)) return 'south-africa'
  if (lon < 26 && lat >= 34) {
    if (lon < 5.6 && lat < 60) return 'west-europe'
    return lon < 14 || lat > 55 ? 'central-europe' : 'east-europe'
  }
  if (lon < 45 && lat > 44) return 'east-europe'
  if (lat < 42.5 && lon < 60.5) return 'middle-east'
  if (lat > 50 && lon < 60) return 'east-europe'
  if (lon < 92.5 && lat < 35 && lon >= 60.5) return lon < 78 || lat < 29 ? 'south-asia' : 'east-asia'
  if (lon >= 92.5 && lat < 21 || lat < 0) return 'southeast-asia'
  if (lon >= 98 && lat < 45) return 'east-asia'
  if (lon >= 122 && lat < 50) return 'east-asia'
  return 'steppe'
}

// ── Steps ───────────────────────────────────────────────────────────────────

const t0 = Date.now()
const log = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`)

await Promise.all([
  fetchTo(`https://raw.githubusercontent.com/Seshat-Global-History-Databank/cliopatria/${VERSION}/cliopatria.geojson.zip`, `cliopatria-${VERSION}.zip`),
  ...NE_FILES.map((f) => fetchTo(`${NE}${f}.geojson`, `${f}.geojson`)),
])
if (!fs.existsSync(cache('cliopatria.geojson'))) await run('unzip', ['-o', cache(`cliopatria-${VERSION}.zip`), 'cliopatria.geojson', '-d', CACHE])
log('sources ready')

async function buildBase() {
  const simp = (f, args) => run(MAPSHAPER, [cache(`${f}.geojson`), ...args, '-o', cache(`${f}-s.json`), 'format=geojson', 'force'])
  await Promise.all([
    simp('ne_50m_land', ['-simplify', 'weighted', 'interval=2500', 'keep-shapes']),
    simp('ne_50m_lakes', ['-filter', 'this.area > 4e8', '-simplify', 'weighted', 'interval=2500', 'keep-shapes']),
    simp('ne_50m_rivers_lake_centerlines', ['-filter', 'scalerank <= 5', '-simplify', 'interval=4000']),
    simp('ne_50m_admin_0_boundary_lines_land', ['-simplify', 'interval=3000']),
  ])
  const load = (f) => readJson(cache(`${f}-s.json`))
  const geoms = (j) => (j.features ? j.features.map((f) => f.geometry) : j.geometries).filter(Boolean)
  const areas = (f) => geoms(load(f)).flatMap((g) => trace(rewind(g))).map((r) => tidy(r, true)).filter(Boolean)
  const lines = (f) => geoms(load(f)).flatMap((g) => trace(g)).map((r) => tidy(r, false)).filter(Boolean)
  const land = (await mergeSeams([{ id: 0, rings: areas('ne_50m_land') }])).get(0)
  const base = {
    v: 1, w: W, h: H,
    sphere: encode(tidy(trace({ type: 'Sphere' }, curved)[0], true)),
    land: land.map(encode),
    lakes: areas('ne_50m_lakes').map(encode),
    rivers: lines('ne_50m_rivers_lake_centerlines').map(encode),
    graticule: trace(geoGraticule10(), curved).map((r) => encode(tidy(r, false))),
    modern: lines('ne_50m_admin_0_boundary_lines_land').map(encode),
  }
  return base
}

async function buildStates() {
  const features = readJson(cache('cliopatria.geojson')).features.filter((f) => f.properties.Type === 'POLITY' && f.geometry)
  const fixYear = (y, end) => y === 0 ? (end ? -1 : 1) : y

  // Umbrella records such as "(Spring and Autumn States)" sit on top of their own members.
  const members = new Map()
  for (const f of features) for (const m of (f.properties.MemberOf || '').split(';').filter(Boolean)) {
    if (!members.has(m)) members.set(m, [])
    members.get(m).push(f.properties)
  }
  let umbrellas = 0
  const kept = features.filter(({ properties: p }) => {
    if (!p.Components) return true
    const covered = [p.FromYear, p.ToYear].every((y) => {
      const sum = (members.get(p.Name) ?? []).filter((m) => m.FromYear <= y && y <= m.ToYear).reduce((s, m) => s + m.Area, 0)
      return sum >= p.Area * 0.8
    })
    if (covered) umbrellas++
    return !covered
  })
  log(`${features.length} state records, ${umbrellas} umbrella records dropped, ${kept.length} kept`)

  fs.writeFileSync(cache('states-in.json'), JSON.stringify({ type: 'FeatureCollection', features: kept.map((f, id) => ({ type: 'Feature', properties: { id }, geometry: f.geometry })) }))
  await run(MAPSHAPER, [cache('states-in.json'), '-simplify', 'weighted', 'interval=2400', 'keep-shapes', '-o', cache('states-s.json'), 'format=geojson', 'force'], { maxBuffer: 1e8 })
  const simplified = new Map(readJson(cache('states-s.json')).features.map((f) => [f.properties.id, f.geometry]))
  log('states simplified')

  const shapes = new Map(), seams = []
  for (const [id, g] of simplified) {
    const rings = trace(rewind(g)).map((r) => tidy(r, true)).filter(Boolean)
    if (touchesDateline(g)) seams.push({ id, rings })
    shapes.set(id, rings)
  }
  for (const [id, rings] of await mergeSeams(seams)) shapes.set(id, rings)
  log(`projected, ${seams.length} records joined across the date line`)

  const entities = [], entityOf = new Map(), rings = [], ringOf = new Map(), points = [], records = []
  let lost = 0
  const order = kept.map((f, id) => ({ p: f.properties, id })).sort((a, b) => a.p.FromYear - b.p.FromYear || b.p.Area - a.p.Area)
  for (const { p, id } of order) {
    const shape = (shapes.get(id) ?? []).map(canonical)
    if (!shape.length) { lost++; continue }
    const [lx, ly] = labelPoint(shape)
    const name = p.Name.replace(/^\((.*)\)$/, '$1')
    if (!entityOf.has(name)) {
      entityOf.set(name, entities.length)
      entities.push({ name, group: regionOf(projection.invert([lx, ly])), shade: 0, wiki: p.Wikipedia || '' })
    }
    const idx = shape.map((r) => {
      const key = r.join(' ')
      if (!ringOf.has(key)) { ringOf.set(key, rings.length); rings.push(encode(r)); points.push(r) }
      return ringOf.get(key)
    })
    records.push([entityOf.get(name), fixYear(p.FromYear, false), fixYear(p.ToYear, true), Math.round(p.Area), Math.round(lx * 10) / 10, Math.round(ly * 10) / 10, idx])
  }
  log(`${entities.length} names, ${records.length} records, ${rings.length} shared rings, ${lost} too small to draw`)
  shade(entities, records, points)
  return {
    points,
    data: {
      v: 1,
      source: { name: 'Cliopatria', version: VERSION, license: 'CC BY 4.0', url: 'https://github.com/Seshat-Global-History-Databank/cliopatria' },
      entities, records, rings,
    },
  }
}

/** Neighbors in any shared year get different shades of their region's color. */
function shade(entities, records, points) {
  const next = neighbors(records, points)
  const SHADES = groups[0].shades.length
  const state = entities.map((e, i) => ({ i, near: [...(next.get(i) ?? [])].filter((j) => entities[j].group === e.group), used: new Set(), done: false }))
  const moved = []
  for (let n = 0; n < state.length; n++) {
    let s = null
    for (const c of state) if (!c.done && (!s || c.used.size > s.used.size || (c.used.size === s.used.size && c.near.length > s.near.length))) s = c
    let k = 0
    while (s.used.has(k)) k++
    if (k >= SHADES) { moved.push(entities[s.i].name); k = SHADES - 1 }
    entities[s.i].shade = k
    s.done = true
    for (const j of s.near) state[j].used.add(k)
  }
  log(moved.length ? `NO FREE SHADE for ${moved.length}: ${moved.slice(0, 12).join(', ')}` : 'every neighbor pair has its own shade')
}

// ── Peoples ─────────────────────────────────────────────────────────────────

/** Longitudes that run on past 180 degrees, so a shape may cross the date line. */
function unwrap(shape) {
  const out = [[...shape[0]]]
  for (const [lon, lat] of shape.slice(1)) {
    const prev = out.at(-1)[0]
    out.push([lon + Math.round((prev - lon) / 360) * 360, lat])
  }
  return out
}

/** Cuts a shape to the same coast that is drawn. */
async function toLand(ring, land) {
  const input = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }
  const res = await mapshaper.applyCommands('-i shape.json -clip land.json -o out.json format=geojson', { 'shape.json': input, 'land.json': land })
  const json = JSON.parse(res['out.json'])
  const geoms = json.features ? json.features.map((f) => f.geometry) : json.geometries ?? [json]
  return { type: 'MultiPolygon', coordinates: geoms.flatMap(polygonsOf) }
}

async function buildPeoples(states) {
  const land = readJson(cache('ne_50m_land-s.json'))
  // Square kilometers in one square map unit, from the Earth's radius alone.
  const km2 = (6371.0072 / geoEqualEarth().fitWidth(W, { type: 'Sphere' }).scale()) ** 2
  const rings = [], ringOf = new Map(), points = [], entities = [], records = []

  for (const [e, person] of peoples.entries()) {
    const { id, name, group, certainty, desc, phases } = person
    entities.push({ id, name, group, shade: 0, certainty, desc, ...forSite('peoples', person) })
    for (const phase of phases) {
      const ring = unwrap([...phase.shape, phase.shape[0]])
      const geometry = phase.sea ? { type: 'Polygon', coordinates: [ring] } : await toLand(ring, land)
      const traced = trace(rewind(geometry)).map((r) => tidy(r, true)).filter((r) => r && Math.abs(signedArea(r)) >= 2)
      if (!traced.length) throw new Error(`${name} ${phase.from}: nothing left to draw`)
      const area = Math.abs(traced.reduce((sum, r) => sum + signedArea(r), 0)) * km2
      const shape = traced.map(canonical)
      const [lx, ly] = labelPoint(shape)
      const idx = shape.map((r) => {
        const key = r.join(' ')
        if (!ringOf.has(key)) { ringOf.set(key, rings.length); rings.push(encode(r)); points.push(r) }
        return ringOf.get(key)
      })
      const disputed = (phase.certainty ?? certainty) === 'disputed' ? 1 : 0
      records.push([e, phase.from, phase.to, Math.round(area), Math.round(lx * 10) / 10, Math.round(ly * 10) / 10, idx, disputed, phase.sea ? 1 : 0])
    }
  }
  records.sort((a, b) => a[1] - b[1] || b[3] - a[3])
  log(`${entities.length} peoples, ${records.length} phases, ${rings.length} rings`)
  shadePeoples(states, { entities, records, points })
  return { v: 1, entities, records, rings }
}

/**
 * Each people takes a shade that nothing touching it has. States keep theirs, except where the
 * same people's later state would need another color to stay clear of its neighbors.
 */
function shadePeoples(states, mine) {
  const nS = states.data.entities.length, nR = states.points.length
  const entities = [...states.data.entities, ...mine.entities]
  const points = [...states.points, ...mine.points]
  const records = [...states.data.records, ...mine.records.map((r) => [r[0] + nS, r[1], r[2], r[3], r[4], r[5], r[6].map((k) => k + nR)])]
    .sort((a, b) => a[1] - b[1])
  const next = neighbors(records, points)
  const done = new Set(states.data.entities.map((_, i) => i))
  const SHADES = groups[0].shades.length
  const short = []

  /** Shades in use around a family: a people and the states that are the same people. */
  const taken = (family) => new Set(family.flatMap((i) => [...(next.get(i) ?? [])]
    .filter((j) => done.has(j) && !family.includes(j) && entities[j].group === entities[i].group)
    .map((j) => entities[j].shade)))
  const paint = (family, used, wanted) => {
    let k = wanted
    if (k === undefined || used.has(k)) { k = 0; while (used.has(k)) k++ }
    if (k >= SHADES) { short.push(entities[family[0]].name); k = SHADES - 1 }
    for (const i of family) { entities[i].shade = k; done.add(i) }
  }

  // The same people under a state keeps one color for its whole life.
  for (const [i, person] of peoples.entries()) {
    if (!person.same?.length) continue
    const same = person.same.map((n) => {
      const j = states.data.entities.findIndex((x) => x.name === n)
      if (j < 0) throw new Error(`${person.name}: no state called ${n}`)
      return j
    })
    const family = [nS + i, ...same]
    paint(family, taken(family), entities[same[0]].shade)
  }
  for (;;) {
    let best = -1, used = null
    for (let i = nS; i < entities.length; i++) {
      if (done.has(i)) continue
      const u = taken([i])
      if (best < 0 || u.size > used.size) { best = i; used = u }
    }
    if (best < 0) break
    paint([best], used)
  }
  log(short.length ? `NO FREE SHADE for ${short.length}: ${short.join(', ')}` : 'every people has its own shade among its neighbors')
}

const [base, built] = await Promise.all([buildBase(), buildStates()])
const people = await buildPeoples(built)
for (const [name, data] of [['base', base], ['states', built.data], ['peoples', people]]) {
  const text = JSON.stringify(data)
  fs.writeFileSync(path.join(OUT, `${name}.json`), text)
  log(`${name}.json ${(text.length / 1e6).toFixed(2)} MB, ${(gzipSync(text).length / 1e6).toFixed(2)} MB gzipped`)
}
