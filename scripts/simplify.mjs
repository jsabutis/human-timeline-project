// Turns a grid of numbered cells into rings, and thins rings without opening gaps between them.

const farthest = (pts, a, b) => {
  const [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, len = Math.hypot(dx, dy)
  let best = 0, at = -1
  for (let i = a + 1; i < b; i++) {
    const px = pts[i][0] - ax, py = pts[i][1] - ay
    const d = len ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py)
    if (d > best) { best = d; at = i }
  }
  return [best, at]
}

/** Douglas-Peucker on an open line. Both ends stay. */
export function thin(pts, tolerance) {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]]
  keep[0] = keep[pts.length - 1] = 1
  while (stack.length) {
    const [a, b] = stack.pop(), [d, i] = farthest(pts, a, b)
    if (i > 0 && d > tolerance) { keep[i] = 1; stack.push([a, i], [i, b]) }
  }
  return pts.filter((_, i) => keep[i])
}

/** The same for a closed ring, split at the point farthest from its start. */
export function thinRing(ring, tolerance) {
  let far = 0, best = -1
  ring.forEach(([x, y], i) => { const d = Math.hypot(x - ring[0][0], y - ring[0][1]); if (d > best) { best = d; far = i } })
  return [...thin(ring.slice(0, far + 1), tolerance), ...thin([...ring.slice(far), ring[0]], tolerance).slice(1, -1)]
}

/**
 * Rings around every value from 1 to `max` in a grid, as [column, row] corners, cell edges only.
 * Each ring is a list of arcs, and an arc shared by two values has the same points in both, so
 * thinning arc by arc keeps neighbors joined.
 */
export function ringsOf(grid, cols, rows, max) {
  const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : grid[y * cols + x])
  const id = (x, y) => y * (cols + 1) + x
  const edges = Array.from({ length: max + 1 }, () => new Map())
  const link = (v, a, b) => { const m = edges[v], had = m.get(a); if (had === undefined) m.set(a, b); else m.set(a, Array.isArray(had) ? [...had, b] : [had, b]) }
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = grid[y * cols + x]
    if (v < 1 || v > max) continue
    if (at(x, y - 1) !== v) link(v, id(x, y), id(x + 1, y))
    if (at(x + 1, y) !== v) link(v, id(x + 1, y), id(x + 1, y + 1))
    if (at(x, y + 1) !== v) link(v, id(x + 1, y + 1), id(x, y + 1))
    if (at(x - 1, y) !== v) link(v, id(x, y + 1), id(x, y))
  }
  /** Corners where three or more areas meet, or where two touch only by a point. */
  const joint = (p) => {
    const x = p % (cols + 1), y = Math.floor(p / (cols + 1))
    const a = at(x - 1, y - 1), b = at(x, y - 1), c = at(x, y), d = at(x - 1, y)
    return new Set([a, b, c, d]).size > 2 || (a === c && b === d && a !== b)
  }
  const point = (p) => [p % (cols + 1), Math.floor(p / (cols + 1))]
  return edges.map((m) => {
    const rings = []
    while (m.size) {
      const start = m.keys().next().value, ring = []
      let p = start
      do {
        ring.push(p)
        const next = m.get(p)
        if (Array.isArray(next)) { const q = next.pop(); if (next.length === 1) m.set(p, next[0]); p = q } else { m.delete(p); p = next }
      } while (p !== start)
      let first = ring.findIndex(joint)
      // A ring with no joint starts at its lowest corner, so its twin on the other side starts there too.
      if (first < 0) first = ring.indexOf(ring.reduce((a, b) => Math.min(a, b), Infinity))
      const turned = [...ring.slice(first), ...ring.slice(0, first), ring[first]]
      const arcs = []
      let arc = [turned[0]]
      for (let i = 1; i < turned.length; i++) {
        arc.push(turned[i])
        if (i === turned.length - 1 || joint(turned[i])) { arcs.push(arc.map(point)); arc = [turned[i]] }
      }
      rings.push(arcs)
    }
    return rings
  })
}

/** Thins one arc the same way whichever direction it is walked in. */
export function thinArc(arc, tolerance) {
  const a = arc[0], b = arc.at(-1), closed = a[0] === b[0] && a[1] === b[1]
  if (closed) {
    const flip = arc.length > 3 && (arc[1][0] > arc.at(-2)[0] || (arc[1][0] === arc.at(-2)[0] && arc[1][1] > arc.at(-2)[1]))
    const ring = flip ? [...arc].reverse() : arc
    const out = thinRing(ring.slice(0, -1), tolerance)
    out.push(out[0])
    return flip ? out.reverse() : out
  }
  const flip = a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])
  const out = thin(flip ? [...arc].reverse() : arc, tolerance)
  return flip ? out.reverse() : out
}
