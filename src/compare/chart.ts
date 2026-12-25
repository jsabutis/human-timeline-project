// The chart, as SVG text with every style written on it, so the page and Save SVG draw it alike.
import { formatYear } from '../data/events'
import { recordPath, SITE_NAME, SITE_URL } from '../shared/site'
import { mapPath, ord, rangeWords, stretches, together, yearAt, yearWords, type Entry } from './spans'

export interface ChartEvent { id: string; year: number; label: string; major: boolean }

const INK = '#111111', MUTED = '#555555', LINE = '#c9c9c6', RED = '#c4211a', GROUND = '#fafaf8', HALO = '#e4e4e1'
const SANS = "'Instrument', 'Helvetica Neue', Arial, sans-serif", MONO = "'Plex Mono', ui-monospace, Menlo, monospace"
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const r = (v: number) => Math.round(v * 10) / 10

const pen = document.createElement('canvas').getContext('2d')!
const widthOf = (s: string, size: number, mono = false, weight = 400) => {
  pen.font = `${weight} ${size}px ${mono ? MONO : SANS}`
  return pen.measureText(s).width
}

interface Type { size?: number; mono?: boolean; weight?: number; fill?: string; anchor?: 'middle' | 'end'; max?: number; under?: boolean }
function text(x: number, y: number, s: string, { size = 12, mono = true, weight = 400, fill = INK, anchor, max, under }: Type = {}) {
  // Too long for its room: set smaller, and pressed narrower only past 11 px.
  let at = size, squeeze = ''
  if (max) {
    const w = widthOf(s, size, mono, weight)
    if (w > max) at = Math.max(11, Math.floor((size * max) / w * 10) / 10)
    if (widthOf(s, at, mono, weight) > max) squeeze = ` textLength="${r(max)}" lengthAdjust="spacingAndGlyphs"`
  }
  return `<text x="${r(x)}" y="${r(y)}" font-family="${mono ? MONO : SANS}" font-size="${at}" font-weight="${weight}" fill="${fill}"${anchor ? ` text-anchor="${anchor}"` : ''}${under ? ' text-decoration="underline"' : ''}${squeeze}>${esc(s)}</text>`
}

const HATCH = `<defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="7" fill="${INK}"/></pattern></defs>`

/** A state is solid with a crisp edge. A people is pale with a dotted edge. Disputed is hatched and dashed, as on the map. */
function bar(x: number, y: number, w: number, kind: Entry['kind'], disputed: boolean): string {
  const rect = (more: string) => `<rect x="${r(x)}" y="${r(y)}" width="${r(Math.max(w, 2))}" height="14" ${more}/>`
  if (disputed) return rect(`fill="${HALO}"`) + rect(`fill="url(#hatch)" stroke="${INK}" stroke-width="1.7" stroke-dasharray="5 4"`)
  if (kind === 'state') return rect(`fill="${MUTED}" stroke="${INK}" stroke-width="1"`)
  return rect(`fill="${HALO}" stroke="${HALO}" stroke-width="7"`) + rect(`fill="${HALO}" stroke="${INK}" stroke-width="1.7" stroke-linecap="round" stroke-dasharray="0.1 3.6"`)
}

/** Round years, at least `apart` pixels from each other. There is no year 0, so it reads 1 AD. */
function ticks(lo: number, hi: number, width: number, apart = 100): number[] {
  const least = (hi - lo) / Math.max(2, Math.floor(width / apart))
  const step = [1, 2, 3, 4, 5, 6, 7].flatMap((e) => [1, 2, 5].map((k) => k * 10 ** e)).find((s) => s >= least) ?? 100000
  const out: number[] = []
  for (let v = Math.ceil(yearAt(lo) / step) * step; v <= yearAt(hi); v += step) out.push(v || 1)
  return out
}

/** Words into lines that fit, and never a last line of fewer than five words. */
function wrap(s: string, size: number, max: number): string[] {
  const lines: string[][] = [[]]
  for (const word of s.split(' ')) {
    const line = lines.at(-1)!
    if (line.length && widthOf([...line, word].join(' '), size) > max) lines.push([word])
    else line.push(word)
  }
  for (let i = lines.length - 1; i > 0; i--) while (lines[i].length < 5 && lines[i - 1].length > 5) lines[i].unshift(lines[i - 1].pop()!)
  return lines.map((l) => l.join(' '))
}

export interface Drawn { body: string; height: number; events: ChartEvent[]; from: number; to: number }

/** Events over one row for each entry, on one axis. `base` is put before every link. */
export function draw(picked: Entry[], events: ChartEvent[], width: number, base = ''): Drawn {
  const first = Math.min(...picked.map((e) => ord(e.spans[0][0])))
  const last = Math.max(...picked.flatMap((e) => e.spans.map((s) => ord(s[1]) + 1)))
  const pad = Math.max(1, (last - first) * 0.012)
  const lo = first - pad, hi = last + pad
  const x = (o: number) => ((o - lo) / (hi - lo)) * width
  const out: string[] = []

  // Events: major ones are placed first, and a label that would touch another is left out.
  const lanes: [number, number][][] = [[], [], []]
  const placed: { e: ChartEvent; lane: number; at: number; flip: boolean }[] = []
  const inside = events.filter((e) => ord(e.year) >= first && ord(e.year) < last)
  for (const e of [...inside].sort((a, b) => Number(b.major) - Number(a.major) || a.year - b.year)) {
    const at = x(ord(e.year)), w = widthOf(e.label, 12, false, 500) + 8
    const flip = at + w > width
    const [a, b] = flip ? [at - w, at] : [at, at + w]
    if (a < 0 || b > width) continue
    const lane = lanes.findIndex((l) => l.every(([c, d]) => b + 6 < c || a - 6 > d))
    if (lane < 0) continue
    lanes[lane].push([a, b])
    placed.push({ e, lane, at, flip })
  }
  const axis = 3 * 18 + 26, rows = axis + 10, ROW = 74
  const height = rows + picked.length * ROW

  const years = ticks(lo, hi, width)
  for (const y of years) {
    const at = x(ord(y))
    out.push(`<line x1="${r(at)}" y1="${axis}" x2="${r(at)}" y2="${height}" stroke="${LINE}"/>`)
    const label = formatYear(y), half = widthOf(label, 12, true) / 2
    out.push(text(Math.min(width - half, Math.max(half, at)), axis - 7, label, { fill: MUTED, anchor: 'middle' }))
  }
  out.push(`<line x1="0" y1="${axis}" x2="${width}" y2="${axis}" stroke="${INK}"/>`)

  const shared = picked.length > 1 ? together(picked.map((e) => e.spans)) : []
  for (const [a, b] of shared) {
    const left = x(ord(a)), w = Math.max(2, x(ord(b) + 1) - left)
    out.push(`<g class="band"><rect x="${r(left)}" y="${axis}" width="${r(w)}" height="${height - axis}" fill="${RED}" fill-opacity="0.09"/><rect x="${r(left)}" y="${axis}" width="${r(w)}" height="4" fill="${RED}"/></g>`)
  }

  out.push('<g class="marks">')
  for (const { e, lane, at, flip } of placed) {
    const y = 14 + lane * 18
    out.push(`<g><title>${esc(`${e.label}, ${formatYear(e.year)}`)}</title><line x1="${r(at)}" y1="${y - 8}" x2="${r(at)}" y2="${y + 4}" stroke="${INK}"/>${text(flip ? at - 4 : at + 4, y, e.label, { mono: false, weight: 500, anchor: flip ? 'end' : undefined })}</g>`)
  }
  out.push('</g>')

  picked.forEach((e, i) => {
    const y = rows + i * ROW
    const runs = stretches(e.spans)
    const dates = runs.length > 2 ? `${runs.length} stretches, ${rangeWords([runs[0][0], runs.at(-1)![1]])}` : runs.map(rangeWords).join(', ')
    const room = width - (e.record ? 70 : 4)
    const linked = Math.min(room, Math.max(44, widthOf(e.name, 15, false, 600), widthOf(dates, 12, true)) + 8)
    out.push(`<g class="row" data-id="${e.id}"><a href="${esc(base + mapPath(e))}"><rect class="hit" x="0" y="${y}" width="${r(linked)}" height="44" fill="${GROUND}" fill-opacity="0"/>${text(1, y + 19, `${e.name} `, { size: 15, mono: false, weight: 600, max: room - 2, under: true })}${text(1, y + 37, dates, { fill: MUTED, max: room - 2 })}</a>`)
    if (e.record) out.push(`<a href="${esc(base + recordPath('peoples', e.record))}" aria-label="${esc(`Record page of ${e.name}`)}"><rect class="hit" x="${width - 60}" y="${y}" width="60" height="44" fill="${GROUND}" fill-opacity="0"/>${text(width - 1, y + 19, 'Record', { anchor: 'end', under: true })}</a>`)
    runs.slice(1).forEach(([from], k) => {
      const a = x(ord(runs[k][1]) + 1), b = x(ord(from))
      out.push(`<line class="gap" x1="${r(a)}" y1="${y + 55}" x2="${r(b)}" y2="${y + 55}" stroke="${MUTED}" stroke-dasharray="2 3"/>`)
      if (b - a > widthOf('no record', 11, true) + 8) out.push(`<rect x="${r((a + b) / 2 - 34)}" y="${y + 48}" width="68" height="14" fill="${GROUND}"/>${text((a + b) / 2, y + 59, 'no record', { size: 11, fill: MUTED, anchor: 'middle' })}`)
    })
    for (const [from, to, disputed] of e.spans) out.push(bar(x(ord(from)), y + 48, x(ord(to) + 1) - x(ord(from)), e.kind, !!disputed))
    out.push('</g>')
  })

  // The key, on as many lines as the width needs.
  const keys: [label: string, swatch: (kx: number, ky: number) => string][] = []
  if (picked.some((e) => e.kind === 'state')) keys.push(['State, from Cliopatria', (kx, ky) => bar(kx, ky, 26, 'state', false)])
  if (picked.some((e) => e.kind === 'people')) keys.push(['People, our own years', (kx, ky) => bar(kx + 4, ky, 18, 'people', false)])
  if (picked.some((e) => e.spans.some((s) => s[2]))) keys.push(['Disputed years', (kx, ky) => bar(kx, ky, 26, 'people', true)])
  if (shared.length) keys.push(['All on record together', (kx, ky) => `<rect x="${kx}" y="${ky}" width="26" height="14" fill="${RED}" fill-opacity="0.09"/><rect x="${kx}" y="${ky}" width="26" height="4" fill="${RED}"/>`])
  if (picked.some((e) => stretches(e.spans).length > 1)) keys.push(['A gap is no record, not nobody', (kx, ky) => `<line x1="${kx}" y1="${ky + 7}" x2="${kx + 26}" y2="${ky + 7}" stroke="${MUTED}" stroke-dasharray="2 3"/>`])
  let kx = 4, ky = height + 14
  for (const [label, swatch] of keys) {
    const w = 34 + widthOf(label, 12, true)
    if (kx > 4 && kx + w > width) { kx = 4; ky += 24 }
    out.push(swatch(kx, ky), text(kx + 34, ky + 11, label, { fill: MUTED, max: width - 40 }))
    kx += w + 24
  }

  return { body: HATCH + out.join(''), height: ky + 22, events: placed.map((p) => p.e).sort((a, b) => a.year - b.year), from: yearAt(first), to: yearAt(last - 1) }
}

/** A drawing that opens on its own: a title, what overlapped, the chart, the credits and the address. */
export function sheet(picked: Entry[], events: ChartEvent[], width: number, say: string, address: string): string {
  const inner = width - 48
  const chart = draw(picked, events, inner, SITE_URL)
  const credits = [
    ...(picked.some((e) => e.kind === 'state') ? ['State years and borders are from Cliopatria, CC BY 4.0. Borders before about 1650 are one interpretation.'] : []),
    ...(picked.some((e) => e.kind === 'people') ? ['The years of peoples are our own reading of the sources, CC BY 4.0.'] : []),
  ].flatMap((c) => wrap(c, 12, inner))
  const lines = wrap(say, 16, inner)
  const top = 66 + lines.length * 22 + 16
  const foot = top + chart.height + 16
  const height = foot + credits.length * 18 + 40
  const title = `${SITE_NAME}: what overlapped, ${formatYear(chart.from)} to ${yearWords(chart.to)}`
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<title>${esc(title)}</title>
<rect width="${width}" height="${height}" fill="${GROUND}"/>
${text(24, 40, title, { size: 20, mono: false, weight: 600, max: inner })}
${lines.map((l, i) => text(24, 68 + i * 22, l, { size: 16, mono: false })).join('\n')}
<g transform="translate(24 ${top})">${chart.body}</g>
<line x1="24" y1="${foot - 8}" x2="${width - 24}" y2="${foot - 8}" stroke="${RED}" stroke-width="2"/>
${credits.map((l, i) => text(24, foot + 12 + i * 18, l, { mono: false, fill: MUTED })).join('\n')}
${text(24, foot + 16 + credits.length * 18, address, { fill: MUTED, max: inner })}
</svg>
`
}
