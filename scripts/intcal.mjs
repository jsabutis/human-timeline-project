// Packs the IntCal20 curve for /research/dates/ into src/dates/intcal20.json, which is committed.
//   node scripts/intcal.mjs
// The raw file is the one build-map-layers.mjs keeps in .cache, fetched from intcal.org when missing.
// IntCal20: Reimer and others 2020, https://doi.org/10.1017/RDC.2020.41
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

const root = path.resolve(import.meta.dirname, '..')
const raw = path.join(root, '.cache/intcal20.14c')
if (!fs.existsSync(raw)) {
  const res = await fetch('https://intcal.org/curves/intcal20.14c')
  if (!res.ok) throw new Error(`${res.status} from intcal.org`)
  fs.mkdirSync(path.dirname(raw), { recursive: true })
  fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()))
}
// Columns: calendar age BP, radiocarbon age BP, its error. Youngest first here.
const rows = fs.readFileSync(raw, 'utf8').split('\n').filter((l) => /^\d/.test(l)).map((l) => l.split(',').slice(0, 3).map(Number)).sort((a, b) => a[0] - b[0])
if (rows.length < 9000 || rows.some((r) => r.some((v) => !Number.isInteger(v)))) throw new Error('not the IntCal20 file we expect')

// Every column as differences, which repeat and so pack small. The full resolution is kept.
const diff = (i) => rows.map((r, k) => r[i] - (k ? rows[k - 1][i] : 0))
const text = JSON.stringify({ name: 'IntCal20', doi: '10.1017/RDC.2020.41', cal: diff(0), age: diff(1), error: diff(2) })
fs.writeFileSync(path.join(root, 'src/dates/intcal20.json'), text + '\n')
console.log(`${rows.length} points, ${(text.length / 1024).toFixed(1)} KB, ${(gzipSync(text).length / 1024).toFixed(1)} KB gzipped`)
