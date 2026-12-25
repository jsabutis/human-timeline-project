// /map-data/spans.json, which /research/compare/ reads in place of the 9 MB states file: when each
// state and people is on record, one [first year, last year] per unbroken stretch. The Vite build
// and dev server make it from the map files, so it is never committed and cannot go stale.
//   node scripts/build-spans.mjs      prints its size
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { continentOf, homeOf } from '../src/map/alive.ts'
import { slugsFor } from '../src/shared/slugs.ts'

/** The year after, with no year 0. */
const after = (y) => (y === -1 ? 1 : y + 1)

/** states.json, peoples.json and base.json, parsed → the list the compare page reads. */
export function buildSpans({ states, peoples, base }) {
  const names = [...states.entities, ...peoples.entities].map((e) => e.name)
  const slugs = slugsFor(names)
  const list = (data, kind, offset) => {
    const own = data.entities.map(() => [])
    for (const r of data.records) own[r[0]].push(r)
    return data.entities.flatMap((e, i) => {
      if (!own[i].length) return []
      const spans = [], years = {}
      for (const [, from, to, , x, y, , disputed] of own[i].sort((a, b) => a[1] - b[1] || a[2] - b[2])) {
        const flag = disputed ? 1 : 0
        const last = spans.findLast((s) => (s[2] ?? 0) === flag)
        if (last && from <= after(last[1])) last[1] = Math.max(last[1], to)
        else spans.push(flag ? [from, to, 1] : [from, to])
        // The continent it spent most years on, judged as the map judges it.
        const continent = continentOf(...homeOf(e.name, x, y, base.w, base.h, from))
        years[continent] = (years[continent] ?? 0) + to - from + 1
      }
      return [{
        id: slugs[offset + i],
        name: e.name,
        kind,
        continent: Object.keys(years).sort((a, b) => years[b] - years[a])[0],
        ...(kind === 'people' ? { record: e.id, certainty: e.certainty } : {}),
        spans: spans.sort((a, b) => a[0] - b[0]),
      }]
    })
  }
  return {
    v: 1,
    statesTo: states.records.reduce((m, r) => Math.max(m, r[2]), 0),
    entries: [...list(states, 'state', 0), ...list(peoples, 'people', states.entities.length)],
  }
}

/** The file as it is served, read from a map-data folder. */
export function spansFile(dir) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'))
  return JSON.stringify(buildSpans({ states: read('states'), peoples: read('peoples'), base: read('base') }))
}

if (process.argv[1] === import.meta.filename) {
  const at = performance.now()
  const body = spansFile(path.resolve(import.meta.dirname, '../public/map-data'))
  console.log(`spans.json: ${JSON.parse(body).entries.length} entries, ${body.length} bytes, ${zlib.gzipSync(body).length} gzipped, ${Math.round(performance.now() - at)} ms`)
}
