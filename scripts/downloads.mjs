// The files on /research/, made from data/ at build time and by the dev server. They are never
// committed. Nothing here touches the disk, and no quoted passage ("says"), state border or
// UNESCO text goes in. It imports TypeScript, so it runs through Vite and not plain node.
import { bibtex, cslJson, keys, linkOf, ris } from '../src/shared/cite'
import { csv, eventsCsv, REMAINS_HEAD, remainsCells, remainsCsv } from '../src/shared/csv'
import { recordPath, SITE_NAME, SITE_URL } from '../src/shared/site'
import { kindOf, KINDS } from '../src/record/render'
import { claimOf, decide } from './source-rank.mjs'

const LICENSE = 'https://creativecommons.org/licenses/by/4.0/'
const address = (kind, id) => SITE_URL + recordPath(kind, id)
const json = (v) => `${JSON.stringify(v, null, 1)}\n`

// ── GeoJSON (RFC 7946) ────────────────────────────────────────────────────

const round = (v) => Math.round(v * 1e4) / 1e4
const same = (a, b) => a[0] === b[0] && a[1] === b[1]

/** Longitudes that run on past 180 degrees, so a shape that crosses it stays in one piece. */
function unwrap(points) {
  const out = [points[0]]
  for (const [lon, ...rest] of points.slice(1)) {
    const prev = out.at(-1)[0]
    out.push([lon + Math.round((prev - lon) / 360) * 360, ...rest])
  }
  return out
}

/** The part of an open ring on one side of a meridian. */
function half(ring, edge, keep) {
  const out = []
  ring.forEach((b, i) => {
    const a = ring.at(i - 1)
    if (keep(a[0]) !== keep(b[0])) out.push([edge, round(a[1] + (b[1] - a[1]) * (edge - a[0]) / (b[0] - a[0]))])
    if (keep(b[0])) out.push(b)
  })
  return out
}

/** Twice the area, positive for counterclockwise. */
const area = (ring) => ring.reduce((sum, b, i) => { const a = ring.at(i - 1); return sum + a[0] * b[1] - b[0] * a[1] }, 0)

/** Which 360 degree windows, counted from the one around 0, the longitudes reach. */
function windows(points) {
  const lons = points.map((p) => p[0])
  const first = Math.floor((Math.min(...lons) + 180) / 360), last = Math.ceil((Math.max(...lons) - 180) / 360)
  return Array.from({ length: last - first + 1 }, (_, i) => first + i)
}

/** An outline as a Polygon, cut in two where it crosses the antimeridian, outer rings counterclockwise. */
function polygon(shape) {
  const open = unwrap(same(shape[0], shape.at(-1)) ? shape.slice(0, -1) : shape)
  const rings = windows(open).map((k) => {
    const west = k * 360 - 180, east = west + 360
    const ring = half(half(open, west, (x) => x >= west), east, (x) => x <= east)
      .map(([x, y]) => [round(x - k * 360), y])
      .filter((p, i, all) => !same(p, all.at(i - 1)))
    if (ring.length < 3 || !area(ring)) return null
    if (area(ring) < 0) ring.reverse()
    return [...ring, ring[0]]
  }).filter(Boolean)
  return rings.length === 1 ? { type: 'Polygon', coordinates: [rings[0]] } : { type: 'MultiPolygon', coordinates: rings.map((r) => [r]) }
}

/** A line of [lon, lat, year], cut at the antimeridian. The point added at the cut gets a year in between. */
function cutLine(line) {
  const pts = unwrap(line)
  const shift = (p) => Math.floor((p[0] + 180) / 360)
  const pieces = []
  let piece = [], k = shift(pts[0])
  const local = ([x, y, year]) => [round(x - k * 360), y, year]
  pts.forEach((b, i) => {
    const a = pts[i - 1]
    // Going east, a point on 180 itself still belongs to the western window.
    const to = a && b[0] > a[0] ? Math.ceil((b[0] - 180) / 360) : shift(b)
    while (a && to !== k) {
      const step = Math.sign(to - k), edge = k * 360 + 180 * step
      const t = (edge - a[0]) / (b[0] - a[0])
      const at = [edge, round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t) || 1]
      if (!same(local(at), piece.at(-1))) piece.push(local(at))
      pieces.push(piece)
      k += step
      piece = [local(at)]
    }
    if (!piece.length || !same(local(b), piece.at(-1))) piece.push(local(b))
  })
  pieces.push(piece)
  return pieces.filter((p) => p.length > 1)
}

const collection = (features) => json({ type: 'FeatureCollection', features })

function peoplesGeo(peoples) {
  return peoples.flatMap((p) => p.phases.map((f) => ({
    type: 'Feature',
    properties: { id: p.id, name: p.name, from: f.from, to: f.to, certainty: f.certainty ?? p.certainty, record: address('peoples', p.id) },
    geometry: polygon(f.shape),
  })))
}

function routesGeo(routes) {
  return routes.map((r) => {
    const lines = r.lines.flatMap(cutLine)
    return {
      type: 'Feature',
      properties: { id: r.id, name: r.name, kind: r.kind, from: r.from, to: r.to, certainty: r.certainty, years: lines.map((l) => l.map((p) => p[2])), record: address('routes', r.id) },
      geometry: { type: 'MultiLineString', coordinates: lines.map((l) => l.map(([x, y]) => [x, y])) },
    }
  })
}

/** One point for each record with a remains block and a published place, early records too. The properties are the columns of remains.csv. */
function remainsGeo(events, kinds) {
  return events.filter((e) => e.remains?.at).map((e) => {
    const cells = remainsCells(e, kinds)
    return {
      type: 'Feature',
      properties: Object.fromEntries(REMAINS_HEAD.map((h, i) => [h, cells[i] ?? null]).filter(([h]) => h !== 'lon' && h !== 'lat')),
      geometry: { type: 'Point', coordinates: e.remains.at },
    }
  })
}

// ── Every file ────────────────────────────────────────────────────────────

/** name → { body, type, count, unit }, in the order the research page lists them. */
export function downloads({ events, peoples, routes, bibliography, kinds }) {
  // "Today" marks the end of the ruler and claims nothing, so it is not in the data.
  const dated = events.filter((e) => e.id !== 'today-2026').sort((a, b) => a.year - b.year || a.id.localeCompare(b.id))
  const item = (s) => bibliography[s.url] ?? { type: 'webpage', title: s.title, URL: s.url }
  // Evidence only: no wiki, no retracted paper and nothing from "reading".
  const evidence = (sources) => sources.filter((s) => KINDS.includes(kindOf(s.url, item(s))))
  const links = (sources) => evidence(sources).map(({ title, url }) => ({ title, url }))

  const entries = [
    ...dated.map((e) => ['events', e.id, e.label, e]),
    ...peoples.map((p) => ['peoples', p.id, p.name, p]),
    ...routes.map((r) => ['routes', r.id, r.name, r]),
  ]
  const rows = entries.flatMap(([kind, id, name, e]) => {
    const { sources, sets } = decide(claimOf(kind, e), e.sources, bibliography, { estimate: e.estimate === true })
    return evidence(sources).map((s) => {
      const [from, to = from] = s.gives ?? []
      return [kind, id, name, kindOf(s.url, item(s)), s.title, item(s).DOI ?? '', s.url, from ?? '', to ?? '', s.read ?? '', s === sets ? 'yes' : 'no', address(kind, id)]
    })
  })

  const found = new Map()
  for (const [, , , e] of entries) {
    for (const s of evidence(e.sources)) {
      const work = item(s)
      found.set(linkOf(work).toLowerCase(), work)
    }
  }
  const list = [...found.values()].sort((a, b) => linkOf(a).localeCompare(linkOf(b)))
  const key = keys(list)
  const works = list.map((w, i) => ({ ...w, id: key[i] }))

  const eventList = dated.map((e) => ({
    id: e.id, year: e.year, when: e.when ?? null, label: e.label, tier: e.tier, text: e.desc,
    sources: links(e.sources), ...(e.choice && { choice: e.choice }), ...(e.estimate && { estimate: true }), record: address('events', e.id),
  }))

  const withRemains = dated.filter((e) => e.remains)
  const placed = remainsGeo(withRemains, kinds)

  const file = (body, type, count, unit) => ({ body, type, count, unit })
  return {
    'events.csv': file(eventsCsv(dated), 'text/csv', dated.length, 'events'),
    'events.json': file(json({ dataset: SITE_NAME, url: `${SITE_URL}/research/`, license: LICENSE, events: eventList }), 'application/json', dated.length, 'events'),
    'sources.csv': file(csv(['entry_kind', 'entry_id', 'entry_name', 'source_kind', 'title', 'doi', 'link', 'gives_from', 'gives_to', 'read', 'sets_date', 'record'], rows), 'text/csv', rows.length, 'rows'),
    'peoples.geojson': file(collection(peoplesGeo(peoples)), 'application/geo+json', peoples.reduce((n, p) => n + p.phases.length, 0), 'outlines'),
    'routes.geojson': file(collection(routesGeo(routes)), 'application/geo+json', routes.length, 'routes'),
    'bibliography.bib': file(bibtex(works), 'application/x-bibtex', works.length, 'works'),
    'bibliography.ris': file(ris(works), 'application/x-research-info-systems', works.length, 'works'),
    'bibliography.json': file(cslJson(works), 'application/vnd.citationstyles.csl+json', works.length, 'works'),
    'remains.csv': file(remainsCsv(withRemains, kinds), 'text/csv', withRemains.length, 'remains'),
    'remains.geojson': file(collection(placed), 'application/geo+json', placed.length, 'remains'),
  }
}
