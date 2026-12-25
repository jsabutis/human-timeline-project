// /research/dates/: the converter, the calibration and their place in the address.
import '../shared/wipe'
import { keepLines, setLines } from '../shared/lines'
import { SITE_NAME, SITE_URL } from '../shared/site'
import { formatYear } from '../data/events'
import { calibrate, unpack, type Range, type Result } from './calibrate'
import { chart } from './chart'
import { readDate, valueOf, SCALES, type Scale } from './convert'
import { bpWords, calWords, percent } from './words'
import packed from './intcal20.json'

const curve = unpack(packed)
const NOW = new Date().getFullYear()
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const said = $('said')

/** One change to the address, keeping what the other calculator put there. */
function address(set: Record<string, string>) {
  const q = new URLSearchParams(location.search)
  for (const [k, v] of Object.entries(set)) v ? q.set(k, v) : q.delete(k)
  history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}${location.hash}`)
}
const link = (q: Record<string, string>) => `${SITE_URL}/research/dates/?${new URLSearchParams(q)}`

/** Spoken once typing stops. */
let pending = 0
function announce(text: string) {
  clearTimeout(pending)
  said.textContent = ''
  pending = window.setTimeout(() => { said.textContent = text }, 600)
}

function copyButton(button: HTMLButtonElement, sentence: () => string) {
  button.addEventListener('click', async () => {
    const label = button.firstChild!
    try {
      await navigator.clipboard.writeText(sentence())
      announce('Copied to the clipboard.')
      label.textContent = 'Copied'
      setTimeout(() => { label.textContent = 'Copy' }, 2000)
    } catch {
      // No clipboard here, so show the sentence selected for the reader to copy.
      const p = document.createElement('p')
      p.className = 'd-sentence'
      p.textContent = sentence()
      button.after(p)
      getSelection()!.selectAllChildren(p)
      announce('The sentence is selected. Copy it with your keyboard.')
    }
  })
}

// ── Convert ───────────────────────────────────────────────────────────────

const fields = Object.fromEntries(SCALES.map((s) => [s, $<HTMLInputElement>(`c-${s}`)])) as Record<Scale, HTMLInputElement>
document.querySelector('.d-now')!.textContent = String(NOW)
let year: number | null = null

const count = (v: number) => v.toLocaleString('en-US')
const convSentence = (y: number) =>
  `${formatYear(y)} is ${count(valueOf('bp', y, NOW))} BP (before 1950), ${count(valueOf('ago', y, NOW))} years ago (counted from ${NOW}) and ${count(valueOf('b2k', y, NOW))} b2k (before AD 2000).`

/** Fills every field but the one being typed in. */
function show(from: Scale | null) {
  for (const s of SCALES) {
    if (s === from) continue
    fields[s].value = year === null ? '' : s === 'year' ? formatYear(year) : count(valueOf(s, year, NOW))
    fields[s].removeAttribute('aria-invalid')
  }
  const out = $('conv-out')
  out.replaceChildren()
  $('conv-copy').hidden = year === null
  if (year === null) return
  const p = document.createElement('p')
  p.className = 'd-sentence'
  p.textContent = convSentence(year)
  out.append(p)
  setLines(p)
}

function convert(from: Scale) {
  const input = fields[from]
  const read = input.value.trim() ? readDate(input.value, from, NOW) : null
  const refused = read && 'refused' in read ? read.refused : ''
  year = read && 'year' in read ? read.year : null
  input.toggleAttribute('aria-invalid', false)
  if (refused) input.setAttribute('aria-invalid', 'true')
  $('conv-error').textContent = refused
  $('conv-note').textContent = read && 'note' in read ? read.note ?? '' : ''
  show(from)
  address({ y: year === null ? '' : String(year) })
  announce(refused || (year === null ? '' : convSentence(year)))
}

for (const s of SCALES) {
  fields[s].addEventListener('input', () => convert(s))
  // Leaving a field writes what was understood in its own terms.
  fields[s].addEventListener('change', () => { if (year !== null) { show(null); $('conv-note').textContent = '' } })
}
$('convert').addEventListener('submit', (e) => e.preventDefault())
copyButton($<HTMLButtonElement>('conv-copy'), () => `${convSentence(year!)} Converted with the date calculator of ${SITE_NAME}, ${link({ y: String(year) })}`)

// ── Calibrate ─────────────────────────────────────────────────────────────

const ageInput = $<HTMLInputElement>('r-age'), errorInput = $<HTMLInputElement>('r-err')
let result: Result | null = null

/** A plain number, with or without commas and a unit. NaN for anything else. */
function number(text: string) {
  const s = text.trim().replace(/\u2212/g, '-').replace(/,(?=\d{3}(?!\d))/g, '').replace(/^(±|\+\/-|\+-)\s*/, '').replace(/\s*(14c\s*)?(years?|yrs?|bp|b\.p\.)(\s*(years?|bp))?$/i, '')
  return /^-?(\d+(\.\d+)?|\.\d+)$/.test(s) ? Number(s) : NaN
}

/** "4500 ± 30 BP" pasted into either field fills both. */
function split() {
  for (const input of [ageInput, errorInput]) {
    const m = /^(.*\d.*?)\s*(?:±|\+\/-|\+-)\s*(\d[\d.,]*)\s*(.*)$/.exec(input.value.trim())
    if (m) { ageInput.value = `${m[1]} ${m[3]}`.trim(); errorInput.value = m[2] }
  }
}

const rangeText = (list: Range[]) => list.map((g) => `${calWords(g)} (${percent(g.p)})`).join(', or ')
const calSentence = (r: Result) =>
  `${r.age} ± ${r.error} BP, calibrated with IntCal20 (Reimer and others 2020) to ${rangeText(r.two)} at 95.4% probability, and to ${rangeText(r.one)} at 68.3%.`
  + (r.cutYoung || r.cutOld ? ' The range is cut off by the end of the curve.' : '')

const list = (title: string, ranges: Range[]) => `<div><h3>${title} probability</h3><ul>${ranges.map((g) =>
  `<li><span>${calWords(g)}</span><span class="d-bp">${bpWords(g)}</span><span class="d-share">${percent(g.p)}</span></li>`).join('')}</ul></div>`

function draw() {
  if (!result) return
  const host = $('cal-chart')
  host.innerHTML = chart(curve, result, host.clientWidth,
    `Calibration of ${result.age} ± ${result.error} BP with IntCal20`,
    `At 95.4% probability: ${rangeText(result.two)}.`)
}

function run() {
  split()
  const empty = !ageInput.value.trim() || !errorInput.value.trim()
  const age = number(ageInput.value), error = number(errorInput.value)
  const found = empty ? null : calibrate(curve, age, error)
  const refused = found && 'refused' in found ? found.refused : ''
  result = found && !('refused' in found) ? found : null
  $('cal-error').textContent = refused
  ageInput.toggleAttribute('aria-invalid', false)
  errorInput.toggleAttribute('aria-invalid', false)
  if (refused) {
    if (!(age >= 0) || (error > 0 && error <= 5000)) ageInput.setAttribute('aria-invalid', 'true')
    if (!(error > 0 && error <= 5000)) errorInput.setAttribute('aria-invalid', 'true')
  }
  address(result ? { age: String(result.age), err: String(result.error) } : { age: '', err: '' })
  $('cal-out').hidden = !result
  if (!result) return announce(refused)
  const ends = [result.cutOld && 'the old end of the curve at 55,000 cal BP', result.cutYoung && 'the young end of the curve at AD 1950'].filter(Boolean)
  const cut = $('cal-cut')
  cut.replaceChildren()
  if (ends.length) {
    const p = document.createElement('span')
    p.textContent = `Cut off: the result runs into ${ends.join(' and ')}, so the true range may reach further and the probabilities are only of what the curve holds.`
    cut.append(p)
  }
  $('cal-ranges').innerHTML = list('68.3%', result.one) + list('95.4%', result.two)
  draw()
  announce(calSentence(result))
}

ageInput.addEventListener('input', run)
errorInput.addEventListener('input', run)
$('cal').addEventListener('submit', (e) => e.preventDefault())
copyButton($<HTMLButtonElement>('cal-copy'), () =>
  `${calSentence(result!)} Calculated with the date calculator of ${SITE_NAME}, ${link({ age: String(result!.age), err: String(result!.error) })}`)

// ── Start ─────────────────────────────────────────────────────────────────

const q = new URLSearchParams(location.search)
const y = Number(q.get('y'))
if (Number.isInteger(y) && y !== 0 && Math.abs(y) <= 2e9) { year = y; show(null) }
if (q.has('age')) {
  ageInput.value = q.get('age')!
  errorInput.value = q.get('err') ?? ''
  run()
}

let width = innerWidth
addEventListener('resize', () => { if (width !== (width = innerWidth)) draw() })
keepLines('.m-lede, .m-text p, .d-help, .d-result figcaption, .d-noscript, .site-foot p')
