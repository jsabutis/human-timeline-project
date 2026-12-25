// Ring helpers shared by the map build and its check. Rings are absolute point lists.

export function signedArea(r) {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return a / 2
}

/** Even-odd test against a set of rings. */
export function inside([x, y], rings) {
  let c = false
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c
    }
  }
  return c
}

/** Entity pairs whose land meets or overlaps while both exist. */
export function neighbors(records, points) {
  const CELL = 4
  const near = new Map(), pairSeen = new Set()
  const link = (a, b) => {
    const [ea, fa, ta] = records[a], [eb, fb, tb] = records[b]
    if (ea === eb || fa > tb || fb > ta) return
    const key = ea < eb ? ea * 1e5 + eb : eb * 1e5 + ea
    if (pairSeen.has(key)) return
    pairSeen.add(key)
    for (const [p, q] of [[ea, eb], [eb, ea]]) { if (!near.has(p)) near.set(p, new Set()); near.get(p).add(q) }
  }
  const ringRecords = points.map(() => [])
  records.forEach((r, i) => r[6].forEach((k) => ringRecords[k].push(i)))
  const cells = new Map()
  points.forEach((r, k) => {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [x0, y0] = r[j], [x1, y1] = r[i], steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / CELL))
      for (let s = 0; s < steps; s++) {
        const c = Math.floor((x0 + (x1 - x0) * s / steps) / CELL) * 8192 + Math.floor((y0 + (y1 - y0) * s / steps) / CELL)
        const list = cells.get(c)
        if (!list) cells.set(c, [k]); else if (list.at(-1) !== k && !list.includes(k)) list.push(k)
      }
    }
  })
  const ringPairs = new Set()
  for (const list of cells.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) ringPairs.add(list[i] < list[j] ? list[i] * 1e6 + list[j] : list[j] * 1e6 + list[i])
  for (const key of ringPairs) for (const a of ringRecords[Math.floor(key / 1e6)]) for (const b of ringRecords[key % 1e6]) link(a, b)
  for (const list of ringRecords) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) link(list[i], list[j])
  // One area wholly inside another never shares an edge, so test a point.
  const boxes = records.map((r) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const k of r[6]) for (const [x, y] of points[k]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y) } return [a, b, c, d] })
  for (let i = 0; i < records.length; i++) for (let j = 0; j < records.length; j++) {
    const p = records[i], q = records[j], b = boxes[j]
    if (q[1] > p[2]) break
    if (p[0] === q[0] || q[2] < p[1] || p[4] < b[0] || p[4] > b[2] || p[5] < b[1] || p[5] > b[3]) continue
    const key = p[0] < q[0] ? p[0] * 1e5 + q[0] : q[0] * 1e5 + p[0]
    if (!pairSeen.has(key) && inside([p[4], p[5]], q[6].map((k) => points[k]))) link(i, j)
  }
  return near
}
