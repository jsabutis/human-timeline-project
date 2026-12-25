// Builds the layers that lie under and over the states and peoples: old coastlines, ice, dated
// finds, movement routes, World Heritage sites and named human remains. Raw downloads are kept in .cache.
//   npm run map-layers                 all of them
//   npm run map-layers -- coast ice    only these
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { geoArea } from 'd3-geo'
import { signedArea } from './map-geometry.mjs'
import { W, encode, projection, tidy, trace } from './map-projection.mjs'
import { openZip } from './remote-zip.mjs'
import { LINE_START, loadKinds, readEvents } from './events.mjs'
import { readHeritageDates } from './heritage-dates.mjs'
import { readRoutes } from './routes.mjs'
import { forSite } from './source-rank.mjs'
import { ringsOf, thinArc, thinRing } from './simplify.mjs'

const run = promisify(execFile)
const ROOT = path.resolve(import.meta.dirname, '..')
const CACHE = path.join(ROOT, '.cache')
const OUT = path.resolve(process.env.MAP_OUT ?? path.join(ROOT, 'public/map-data'))
fs.mkdirSync(CACHE, { recursive: true })
fs.mkdirSync(OUT, { recursive: true })
const cache = (f) => path.join(CACHE, f)
const t0 = Date.now()
const log = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`)

async function cached(file, get) {
  if (!fs.existsSync(cache(file))) {
    const data = await get()
    fs.mkdirSync(path.dirname(cache(file)), { recursive: true })
    fs.writeFileSync(cache(file), data)
  }
  return cache(file)
}
const fetched = (file, url, options) => cached(file, async () => {
  const res = await fetch(url, options)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return Buffer.from(await res.arrayBuffer())
})
function save(name, data) {
  const text = JSON.stringify(data)
  fs.writeFileSync(path.join(OUT, `${name}.json`), text)
  log(`${name}.json ${(text.length / 1e6).toFixed(2)} MB, ${(gzipSync(text).length / 1e6).toFixed(2)} MB gzipped`)
}

/** Years before 1950, as dating laboratories count them, to calendar years with no year 0. */
const calendar = (bp) => { const y = Math.round(1950 - bp); return y < 1 ? y - 1 : y }

/** Patches smaller than `least` cells join whichever neighbor they touch most. */
function sieve(grid, cols, rows, least) {
  const seen = new Uint8Array(grid.length)
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i]
    if (seen[i] || v === 0 || v === 53) continue
    const patch = [i], beside = new Map()
    seen[i] = 1
    for (let k = 0; k < patch.length; k++) {
      const c = patch[k], x = c % cols
      for (const j of [x ? c - 1 : -1, x < cols - 1 ? c + 1 : -1, c - cols, c + cols]) {
        if (j < 0 || j >= grid.length) continue
        if (grid[j] !== v) beside.set(grid[j], (beside.get(grid[j]) ?? 0) + 1)
        else if (!seen[j]) { seen[j] = 1; patch.push(j) }
      }
    }
    if (patch.length >= least) continue
    // Beside today's land alone, a patch stays: it is a small real shelf.
    beside.delete(0)
    const to = [...beside].sort((a, b) => b[1] - a[1])[0]?.[0]
    if (to !== undefined) for (const c of patch) grid[c] = to
  }
}

// ── Old coastlines ──────────────────────────────────────────────────────────

/**
 * The raster gives, for each patch of sea floor, the last 500 year step in which it was dry.
 * Each step becomes one band of land, drawn until that step has passed. The map in a given year is
 * today's land and every band still dry.
 */
async function coast() {
  const zip = await fetched('coast-age-tiles.zip', 'https://ndownloader.figshare.com/files/35777678')
  const dir = cache('coast-age')
  if (!fs.existsSync(dir)) { fs.mkdirSync(dir); await run('unzip', ['-qo', zip, '-d', dir]) }
  const SEA = 53
  let COLS = 10800, ROWS = 5400
  let grid = new Uint8Array(COLS * ROWS).fill(SEA)
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.asc'))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8')
    const head = Object.fromEntries([...text.slice(0, 400).matchAll(/^([A-Za-z_]+)\s+(\S+)/gm)].map((m) => [m[1].toLowerCase(), Number(m[2])]))
    const values = text.slice(text.indexOf('\n', text.toLowerCase().indexOf('nodata_value')) + 1).split(/\s+/)
    const { ncols, nrows, cellsize } = head
    if (values.filter(Boolean).length !== ncols * nrows) throw new Error(`${f}: ${values.length} values for ${ncols} by ${nrows}`)
    let k = values[0] === '' ? 1 : 0
    const left = Math.round((head.xllcorner + 180) / cellsize), top = Math.round((90 - head.yllcorner) / cellsize) - nrows
    for (let r = 0; r < nrows; r++) for (let c = 0; c < ncols; c++, k++) {
      const v = Number(values[k]), y = top + r, x = left + c
      if (y < 0 || y >= ROWS || x < 0 || x >= COLS) continue
      grid[y * COLS + x] = v < 0 ? SEA : Math.round(v / 5)
    }
  }
  log('coast tiles read')

  // Half the detail, about 7 km a cell: as fine as the map can show.
  const FINE = COLS
  COLS /= 2
  ROWS /= 2
  const half = new Uint8Array(COLS * ROWS)
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const i = y * 2 * FINE + x * 2
    half[y * COLS + x] = [grid[i], grid[i + 1], grid[i + FINE], grid[i + FINE + 1]].sort((a, b) => a - b)[1]
  }
  grid = half

  // A median over nine cells clears specks. Land of today is left as it is.
  for (let pass = 0; pass < 2; pass++) {
    const next = grid.slice(), near = new Uint8Array(9)
    for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) {
      const i = y * COLS + x, v = grid[i]
      if (v === 0) continue
      const up = i - COLS, down = i + COLS
      if (v === SEA && grid[i - 1] === SEA && grid[i + 1] === SEA && grid[up] === SEA && grid[down] === SEA) continue
      let n = 0
      for (const j of [up - 1, up, up + 1, i - 1, i, i + 1, down - 1, down, down + 1]) near[n++] = grid[j]
      near.sort()
      next[i] = Math.max(1, near[4])
    }
    grid = next
  }
  sieve(grid, COLS, ROWS, 14)
  // Bands reach two cells under today's land, so no sliver of sea shows between them.
  for (let pass = 0; pass < 2; pass++) {
    const next = grid.slice()
    for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) {
      const i = y * COLS + x
      if (grid[i] !== 0) continue
      let v = SEA
      for (const j of [i - COLS, i + COLS, i - 1, i + 1]) if (grid[j] > 0 && grid[j] < v) v = grid[j]
      if (v < SEA) next[i] = v
    }
    grid = next
  }
  const place = ([c, r]) => projection([Math.max(-180, Math.min(180, c / 15 - 180)), 90 - r / 15])
  const SEAM = (11 - 180) * 15 + 180 * 15 // the column where the sheet is cut, 169 degrees west
  const parts = [[0, SEAM], [SEAM, COLS]]
  const bands = Array.from({ length: SEA }, () => [])
  for (const [from, to] of parts) {
    const cols = to - from, side = new Uint8Array(cols * ROWS)
    for (let y = 0; y < ROWS; y++) side.set(grid.subarray(y * COLS + from, y * COLS + to), y * cols)
    ringsOf(side, cols, ROWS, SEA - 1).forEach((rings, v) => {
      for (const arcs of rings) {
        // Nudged off the cut itself, where one longitude is both edges of the sheet.
        const nudge = (c) => c + from === SEAM ? SEAM + (from === SEAM ? 1e-4 : -1e-4) : c + from
        const points = arcs.flatMap((arc) => thinArc(arc.map(([c, r]) => place([nudge(c), r])), 3.4).slice(0, -1))
        const ring = tidy(points, true)
        if (ring && Math.abs(signedArea(ring)) >= 6) bands[v].push(encode(ring))
      }
    })
  }
  const steps = bands.map((rings, v) => ({ until: calendar(v * 500), rings })).filter((b) => b.rings.length).reverse()
  log(`${steps.length} bands of old land, ${steps.reduce((s, b) => s + b.rings.length, 0)} rings`)
  save('coast', { v: 1, first: calendar(26000), steps })
}

// ── Ice ─────────────────────────────────────────────────────────────────────

const ICE = 'https://hs.pangaea.de/Maps/Global_Ice_Sheets/Gowan_ice_reconstruction.zip'
const ICE_REGIONS = ['North_America', 'Eurasia', 'Patagonia', 'Antarctica']

async function ice() {
  const ages = Array.from({ length: 33 }, (_, i) => i * 2500)
  const files = ages.flatMap((age) => ICE_REGIONS.map((region) => ({ age, region, name: `ice/${region}-${age}.gmt` })))
  const missing = files.filter((f) => !fs.existsSync(cache(f.name)))
  if (missing.length) {
    const zip = await openZip(ICE)
    log(`fetching ${missing.length} ice margins`)
    const work = async () => { for (let f; (f = missing.pop());) await cached(f.name, () => zip.read(`ice_reconstruction/margins/${f.region}/${f.age}.gmt`)) }
    await Promise.all([1, 2, 3, 4].map(work))
  }
  const steps = ages.map((age) => {
    const rings = []
    for (const f of files.filter((f) => f.age === age)) {
      for (const block of fs.readFileSync(cache(f.name), 'utf8').split(/^>.*$/m).slice(1)) {
        const points = []
        for (const line of block.split('\n')) {
          if (!line || line[0] === '#') continue
          const [lon, lat] = line.trim().split(/\s+/).map(Number), last = points.at(-1)
          // The files hold a point every 500 m. The map shows about 2,400 m.
          if (!last || Math.hypot((lon - last[0]) * Math.cos(lat * Math.PI / 180), lat - last[1]) > 0.04) points.push([lon, lat])
        }
        if (points.length < 4) continue
        points.push(points[0])
        let shape = { type: 'Polygon', coordinates: [points] }
        // Rings turn either way in the files. The ice is always the smaller side.
        if (geoArea(shape) > 2 * Math.PI) shape = { type: 'Polygon', coordinates: [[...points].reverse()] }
        for (const r of trace(shape)) {
          if (r.length < 4) continue
          const ring = tidy(thinRing(r, 2), true)
          if (ring && Math.abs(signedArea(ring)) > 150) rings.push(encode(signedArea(ring) < 0 ? [...ring].reverse() : ring))
        }
      }
    }
    return { age, rings }
  })
  // A step stands for the years nearest to it.
  const out = steps.map(({ age, rings }) => ({ from: calendar(age + 1250), to: age ? calendar(age - 1250) - 1 : 9999, rings })).reverse()
  log(`${out.length} ice steps, ${out.reduce((s, b) => s + b.rings.length, 0)} rings`)
  save('ice', { v: 1, first: out[0].from, steps: out })
}

// ── Dated finds ─────────────────────────────────────────────────────────────

/** Splits one CSV line, minding quotes. */
function cells(line) {
  const out = []
  let cur = '', quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) { if (c !== '"') cur += c; else if (line[i + 1] === '"') { cur += '"'; i++ } else quoted = false }
    else if (c === '"') quoted = true
    else if (c === ',') { out.push(cur); cur = '' } else cur += c
  }
  return [...out, cur]
}

/** Laboratory years drift from calendar years. IntCal20 gives the calendar age for each. */
async function calibration() {
  const file = await fetched('intcal20.14c', 'https://intcal.org/curves/intcal20.14c')
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter((l) => /^\d/.test(l)).map((l) => l.split(',').map(Number)).sort((a, b) => a[0] - b[0])
  // The curve wiggles, so an age can match several years. The middle one is used.
  return (age) => {
    const hits = []
    for (let i = 1; i < rows.length; i++) {
      const [c0, r0] = rows[i - 1], [c1, r1] = rows[i]
      if ((r0 <= age && r1 >= age) || (r0 >= age && r1 <= age)) hits.push(r1 === r0 ? c0 : c0 + (c1 - c0) * (age - r0) / (r1 - r0))
    }
    return hits.length ? hits[hits.length >> 1] : null
  }
}

async function finds() {
  const [file, calibrate] = await Promise.all([
    fetched('p3k14c.csv', 'https://raw.githubusercontent.com/people3k/p3k14c/main/inst/p3k14c_scrubbed_fuzzed.csv'), calibration(),
  ])
  const memo = new Map(), sites = new Map(), bins = new Map()
  let used = 0, left = 0
  // Fields may hold line breaks, so a line with an open quote continues on the next.
  const rows = []
  let open = ''
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    open = open ? `${open} ${line}` : line
    if ((open.match(/"/g)?.length ?? 0) % 2) continue
    if (open) rows.push(open)
    open = ''
  }
  const head = cells(rows[0]), col = (n) => { const i = head.indexOf(n); if (i < 0) throw new Error(`p3k14c has no ${n} column`); return i }
  const [A, E, X, Y, L] = ['Age', 'Error', 'Long', 'Lat', 'LocAccuracy'].map(col)
  for (const row of rows.slice(1)) {
    const c = cells(row), age = Number(c[A]), error = Number(c[E]), lon = Number(c[X]), lat = Number(c[Y])
    // Dates too young, past the reach of the curve, too vague, or without a place are left out.
    const ok = c[A] && c[X] && c[Y] && c[L] !== '0' && age >= 200 && age <= 50000 && error > 0 && error <= Math.max(200, age * 0.1) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90 && (lon || lat)
    if (!memo.has(age)) memo.set(age, ok ? calibrate(age) : null)
    const bp = ok ? memo.get(age) ?? calibrate(age) : null
    if (bp === null) { left++; continue }
    used++
    const size = bp < 12000 ? 200 : 1000, bin = Math.floor(bp / size) * size
    // One dot for each tenth of a degree, about 11 km.
    const key = `${Math.round(lon * 10)},${Math.round(lat * 10)}`
    if (!sites.has(key)) sites.set(key, projection([Math.round(lon * 10) / 10, Math.round(lat * 10) / 10]).map(Math.round))
    if (!bins.has(bin)) bins.set(bin, new Set())
    bins.get(bin).add(key)
  }
  const order = [...sites.keys()].sort((a, b) => sites.get(a)[0] - sites.get(b)[0] || sites.get(a)[1] - sites.get(b)[1])
  const index = new Map(order.map((k, i) => [k, i]))
  const at = []
  let x = 0
  for (const k of order) { const [px, py] = sites.get(k); at.push(px - x, py); x = px }
  const steps = [...bins].sort((a, b) => b[0] - a[0]).map(([bp, set]) => {
    const ids = [...set].map((k) => index.get(k)).sort((a, b) => a - b)
    return { from: calendar(bp + (bp < 12000 ? 200 : 1000)), to: calendar(bp) - 1 || -1, ids: ids.map((v, i) => v - (ids[i - 1] ?? 0)) }
  })
  log(`${used} dates at ${order.length} places in ${steps.length} steps, ${left} dates left out`)
  save('finds', { v: 1, dates: used, first: steps[0].from, at, steps })
}

// ── World Heritage ──────────────────────────────────────────────────────────

const WHC = 'https://data.unesco.org/api/explore/v2.1/catalog/datasets/whc001/exports/json?select=id_no,name_en,short_description_en,date_inscribed,danger,category,criteria_txt,states_names,coordinates,components_count'
const AGENT = { headers: { 'User-Agent': 'map-data-build/1.0', Accept: 'application/sparql-results+json, application/json' } }
const wikidata = (q) => `https://query.wikidata.org/sparql?query=${encodeURIComponent(q)}`

/** Plain text in the house style: no tags, and commas or "to" where UNESCO sets a dash. */
function plain(s) {
  return (s ?? '').replace(/<br\s*\/?>|<\/p>/gi, ' ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&(rsquo|#39|lsquo);/g, '’').replace(/&(quot|ldquo|rdquo);/g, '"')
    .replace(/(\d)(st|nd|rd|th)?\s*[\u2013\u2014]\s*(?=\d)/g, '$1$2 to ')
    .replace(/(\p{L})[\u2013\u2014](?=\p{L})/gu, '$1-')
    .replace(/\s*[\u2013\u2014]\s*/g, ', ').replace(/,\s*([,.;:])/g, '$1').replace(/\s+/g, ' ').replace(/ ([,.;:])(?= |$)/g, '$1').trim()
}
const plainName = (s) => plain((s ?? '').replace(/\s+[\u2013\u2014]\s+/g, ': '))

/** The names people use, for the few that UNESCO gives in their long form. */
const SHORT = {
  'United Kingdom of Great Britain and Northern Ireland': 'United Kingdom', 'United States of America': 'United States',
  "Lao People's Democratic Republic": 'Laos', 'Republic of Korea': 'South Korea', "Democratic People's Republic of Korea": 'North Korea',
  'United Republic of Tanzania': 'Tanzania', 'Syrian Arab Republic': 'Syria', 'Republic of Moldova': 'Moldova', 'Russian Federation': 'Russia',
  'Viet Nam': 'Vietnam', 'Democratic Republic of the Congo': 'DR Congo',
}
const country = (n) => SHORT[n.replace(/’/g, "'")] ?? plain(n).replace(/ \((Islamic Republic|Plurinational State|Bolivarian Republic|Federated States|Kingdom)( of)?( the)?\)/, '').replace(/^(.*) \(the\)$/, '$1')

async function heritage() {
  const [listFile, linkFile, placeFile] = await Promise.all([
    fetched('whc.json', WHC, AGENT),
    fetched('whc-wikipedia.json', wikidata('SELECT ?id ?t WHERE { ?i wdt:P757 ?id . ?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?t . }'), AGENT),
    fetched('whc-places.json', wikidata('SELECT ?id ?c WHERE { ?i wdt:P757 ?id ; wdt:P625 ?c . FILTER(STRSTARTS(?id,"868-")) }'), AGENT),
  ])
  const list = JSON.parse(fs.readFileSync(listFile, 'utf8')).sort((a, b) => Number(a.id_no) - Number(b.id_no))
  const rowsOf = (f) => JSON.parse(fs.readFileSync(f, 'utf8')).results.bindings

  // Article for the whole site: the same number, or the number with "bis" and the like.
  const articles = new Map()
  for (const { id, t } of rowsOf(linkFile)) {
    const m = /^(\d+)(bis|ter|quater|quinquies|sexies|septies|rev)*$/i.exec(id.value)
    if (m) articles.set(m[1], [...(articles.get(m[1]) ?? []), t.value])
  }
  const words = (s) => new Set(s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])
  const closest = (name, titles) => {
    const own = words(name)
    const score = (t) => { const w = [...words(t)]; return w.filter((x) => own.has(x)).length / Math.max(1, w.length) }
    return [...titles].sort((a, b) => score(b) - score(a) || a.length - b.length || (a < b ? -1 : 1))[0]
  }
  // Sites Wikidata does not number: an article whose title, or redirect, is the UNESCO name.
  const unlinked = list.filter((s) => !articles.has(s.id_no))
  const byName = JSON.parse(fs.readFileSync(await cached('whc-titles.json', async () => {
    const found = {}
    for (let i = 0; i < unlinked.length; i += 50) {
      const titles = unlinked.slice(i, i + 50).map((s) => s.name_en.replace(/[|#<>[\]{}_]/g, ' ').trim())
      let res
      // Wikipedia asks fast readers to wait. Try again a few times before giving up.
      for (let turn = 0; turn < 6; turn++) {
        res = await fetch(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', redirects: '1', prop: 'pageprops', ppprop: 'disambiguation', titles: titles.join('|') })}`, AGENT)
        if (res.status !== 429) break
        await new Promise((r) => setTimeout(r, 1000 * (Number(res.headers.get('retry-after')) || 15)))
      }
      if (!res.ok) throw new Error(`${res.status} from Wikipedia`)
      const { query } = await res.json()
      const step = (from, moves) => (moves ?? []).find((m) => m.from === from)?.to ?? from
      const good = new Set(Object.values(query.pages).filter((p) => p.pageid && !p.pageprops).map((p) => p.title))
      titles.forEach((t, k) => { const at = step(step(t, query.normalized), query.redirects); if (good.has(at)) found[unlinked[i + k].id_no] = at })
      await new Promise((r) => setTimeout(r, 3000))
    }
    return JSON.stringify(found)
  }), 'utf8'))

  // UNESCO gives no position for two sites made of many parts. Wikidata places the parts of one.
  const extra = new Map()
  for (const { id, c } of rowsOf(placeFile)) {
    const k = id.value.split('-')[0], [, lon, lat] = /Point\((\S+) (\S+)\)/.exec(c.value)
    extra.set(k, [...(extra.get(k) ?? []), [Number(lon), Number(lat)]])
  }

  // This one has no numbered parts in Wikidata. Seven of its 139 cemeteries and memorials stand for it:
  // Langemark, Tyne Cot, the Menin Gate, Neuve-Chapelle, Notre-Dame-de-Lorette, Thiepval, Douaumont.
  if (!extra.has('1567')) extra.set('1567', [[2.917, 50.921], [2.999, 50.888], [2.891, 50.852], [2.775, 50.575], [2.719, 50.401], [2.686, 50.051], [5.424, 49.208]])
  const states = [], stateOf = new Map(), marks = [], text = {}
  let parts = 0
  const dates = readHeritageDates(list.map((s) => ({ id: s.id_no, name: s.name_en, natural: s.category === 'Natural', text: plain(s.short_description_en) })))
  for (const s of list) {
    const g = s.coordinates?.geometry
    const places = !g ? extra.get(s.id_no) ?? [] : g.type === 'Point' ? [g.coordinates] : g.coordinates
    if (!places.length) throw new Error(`${s.id_no} ${s.name_en}: no position`)
    const spots = places.map((p) => projection(p).map((v) => Math.round(v * 2) / 2))
    // The mark sits on a real part, the one with the least distance to all the others.
    const total = (p) => spots.reduce((sum, q) => sum + Math.hypot(p[0] - q[0], p[1] - q[1]), 0)
    const main = spots.reduce((a, b) => (total(b) < total(a) ? b : a))
    const where = (s.states_names ?? []).map((n) => { if (!stateOf.has(n)) { stateOf.set(n, states.length); states.push(country(n)) } return stateOf.get(n) })
    const kind = ['Cultural', 'Natural', 'Mixed'].indexOf(s.category)
    if (kind < 0) throw new Error(`${s.id_no}: category ${s.category}`)
    const rest = [...new Set(spots.filter((p) => p !== main).map((p) => p.join()))].filter((p) => p !== main.join())
    parts += rest.length
    marks.push([Number(s.id_no), plainName(s.name_en), main[0], main[1], kind, Number(s.date_inscribed), s.danger === 'true' || s.danger === true ? 1 : 0, where, dates[s.id_no]?.from ?? null])
    const wiki = articles.has(s.id_no) ? closest(s.name_en, articles.get(s.id_no)) : byName[s.id_no] ?? ''
    text[s.id_no] = [plain(s.short_description_en), (s.criteria_txt ?? '').replace(/[()]/g, ' ').trim().split(/\s+/).join(', '), wiki, rest.flatMap((p) => p.split(',').map(Number)), s.id_no === '1567' ? 139 : Math.max(1, Number(s.components_count) || 1), dates[s.id_no]?.estimate ? 1 : dates[s.id_no]?.wikipedia ?? 0]
  }
  log(`${marks.length} World Heritage sites, ${parts} further parts, ${Object.values(text).filter((t) => t[2]).length} with a Wikipedia article`)
  const source = { name: 'UNESCO World Heritage List', url: 'https://data.unesco.org/explore/dataset/whc001/', license: 'CC BY-SA 4.0', changes: 'Tags and dashes removed from names and descriptions. First years added from data/heritage-dates.json.' }
  save('heritage', { v: 1, source, states, sites: marks })
  save('heritage-text', { v: 1, source, text })
}

// ── Routes ──────────────────────────────────────────────────────────────────

/** A smooth line through the waypoints, with a year at every point, cut where the sheet ends. */
function routeLines(points) {
  const p = points.map(([lon, lat, year]) => [lon, lat, year])
  for (let i = 1; i < p.length; i++) p[i][0] += Math.round((p[i - 1][0] - p[i][0]) / 360) * 360
  // Gentle bends: a third of the usual slope at each waypoint, so sharp turns do not loop.
  const curve = (a, b, c, d, t) => {
    const m = (c - a) * 0.33, n = (d - b) * 0.33
    return (2 * t ** 3 - 3 * t * t + 1) * b + (t ** 3 - 2 * t * t + t) * m + (3 * t * t - 2 * t ** 3) * c + (t ** 3 - t * t) * n
  }
  const line = []
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, d] = [p[i - 1] ?? p[i], p[i], p[i + 1], p[i + 2] ?? p[i + 1]]
    const n = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 1.2))
    for (let s = i ? 1 : 0; s <= n; s++) line.push([curve(a[0], b[0], c[0], d[0], s / n), Math.max(-89, Math.min(89, curve(a[1], b[1], c[1], d[1], s / n))), b[2] + (c[2] - b[2]) * s / n])
  }
  const out = [[]]
  let last = null
  for (const [lon, lat, year] of line) {
    const [x, y] = projection([((lon + 180) % 360 + 360) % 360 - 180, lat])
    if (last !== null && Math.abs(x - last) > W / 3) out.push([])
    out.at(-1).push(Math.round(x), Math.round(y), Math.round(year))
    last = x
  }
  return out.filter((l) => l.length >= 6)
}

function routes() {
  const list = readRoutes().map((route) => {
    const { lines, until, sources, reading, choice, estimate, ...r } = route
    return { ...r, ...forSite('routes', route), lines: lines.flatMap(routeLines) }
  })
  log(`${list.length} routes`)
  save('routes', { v: 1, routes: list.sort((a, b) => a.from - b.from) })
}

// ── Human remains ───────────────────────────────────────────────────────────

/**
 * Named remains that have a published place, from data/events. A mark shows from the start of its
 * date range and lingers for a tenth of its age after its year, so Play never skips one. Records
 * with no place, and those before the line, stay off the map on purpose.
 */
async function remains() {
  const { whenText } = await import('../src/data/events.ts')
  const kinds = loadKinds()
  const marks = readEvents(undefined, { rank: false }).filter((e) => e.remains?.at && e.year >= LINE_START).map((e) => {
    const { remains: r, year } = e
    const [x, y] = projection(r.at).map(Math.round)
    const { sources, reading } = forSite('events', e)
    return {
      id: e.id, label: e.label, year, when: whenText(e), one: kinds[r.kind].one, site: r.site, ...(r.found && { found: r.found }),
      x, y, from: e.when?.from ?? year, to: year + Math.round((2000 - year) / 10), desc: e.desc,
      sources: sources.map(({ title, url }) => ({ title, url })), ...(reading && { reading }),
    }
  })
  log(`${marks.length} human remains on the map`)
  save('remains', { v: 1, remains: marks })
}

const all = { coast, ice, finds, heritage, routes, remains }
const wanted = process.argv.slice(2)
for (const w of wanted) if (!all[w]) throw new Error(`No layer called ${w}. Use ${Object.keys(all).join(', ')}.`)
await Promise.all((wanted.length ? wanted : Object.keys(all)).map((w) => all[w]()))
