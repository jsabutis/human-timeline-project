// The one projection every packed map file shares, and the helpers that turn geometry into
// whole-number rings.
import { geoEqualEarth, geoPath } from 'd3-geo'
import { signedArea } from './map-geometry.mjs'

export const W = 16384
export const projection = geoEqualEarth().rotate([-11, 0]).precision(0).fitWidth(W, { type: 'Sphere' })
export const curved = geoEqualEarth().rotate([-11, 0]).precision(0.2).fitWidth(W, { type: 'Sphere' })
export const H = Math.ceil(geoPath(projection).bounds({ type: 'Sphere' })[1][1])

/** Projected geometry as absolute point lists, via a recording canvas context. */
export function trace(object, proj = projection) {
  const parts = []
  let cur = null
  const ctx = {
    beginPath() {}, arc() {},
    moveTo(x, y) { cur = [[x, y]]; parts.push(cur) },
    lineTo(x, y) { cur.push([x, y]) },
    closePath() {},
  }
  geoPath(proj, ctx)(object)
  return parts
}

/** Whole units, no repeats, no needless points on straight runs. */
export function tidy(points, closed) {
  let r = []
  for (const [x, y] of points) {
    const p = [Math.round(x), Math.round(y)]
    const q = r.at(-1)
    if (!q || q[0] !== p[0] || q[1] !== p[1]) r.push(p)
  }
  if (closed && r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]) r.pop()
  if (closed && r.length < 3) return null
  if (r.length < 2) return null
  return r
}

/** Same ring, same start and direction, so equal borders are stored once. */
export function canonical(r) {
  let s = 0
  for (let i = 1; i < r.length; i++) if (r[i][0] < r[s][0] || (r[i][0] === r[s][0] && r[i][1] < r[s][1])) s = i
  r = [...r.slice(s), ...r.slice(0, s)]
  return signedArea(r) < 0 ? [r[0], ...r.slice(1).reverse()] : r
}

export function encode(r) {
  const out = [r[0][0], r[0][1]]
  for (let i = 1; i < r.length; i++) out.push(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1])
  return out
}

export const polygonsOf = (g) => !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates
  : g.type === 'GeometryCollection' ? g.geometries.flatMap(polygonsOf) : []

/** Long edges get in-between points, so straight lines in longitude and latitude bend with the map. */
export function densify(ring) {
  const out = []
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1]
    out.push(a)
    const [p, q] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a]
    const k = Math.ceil(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])) / 2)
    const mid = []
    for (let s = 1; s < k; s++) mid.push([p[0] + (q[0] - p[0]) * s / k, p[1] + (q[1] - p[1]) * s / k])
    out.push(...(p === a ? mid : mid.reverse()))
  }
  out.push(ring.at(-1))
  return out
}

/** d3 wants outer rings clockwise and holes counterclockwise. */
export function rewind(geometry) {
  const coordinates = polygonsOf(geometry).map((poly) => poly.map((ring, i) => {
    const cw = signedArea(ring) < 0
    return densify(cw === (i === 0) ? ring : [...ring].reverse())
  }))
  return { type: 'MultiPolygon', coordinates }
}
