// Checks the research pages of a built site, on disk and in Chrome.
//   npm run build && npm run research-check        checks dist
//   npm run research-check -- <folder>             checks a site built elsewhere
// Each tool has its own section at the foot, so a new one is a new function and one line.
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { readEvents } from './events.mjs'
import { whenText } from '../src/data/events.ts'
import { readPeoples } from './peoples.mjs'
import { readRoutes } from './routes.mjs'
import { split } from '../src/shared/wiki.ts'

const root = path.resolve(import.meta.dirname, '..')
const dist = path.resolve(process.argv[2] ?? path.join(root, 'dist'))
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error(`${dist} holds no built site. Run "npm run build" first.`)
  process.exit(1)
}

let failed = 0
const check = (name, bad, note = '') => {
  if (bad.length) failed++
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name}${note ? ` (${note})` : ''}`)
  for (const b of bad.slice(0, 12)) console.log(`       ${b}`)
  if (bad.length > 12) console.log(`       and ${bad.length - 12} more`)
}

const server = await preview({ root, build: { outDir: dist }, preview: { port: 0 }, logLevel: 'error' })
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch({ channel: 'chrome' })

/** A page at one size, with its errors collected. */
async function open(url, { width = 1440, height = 900, js = true, permissions = [] } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', javaScriptEnabled: js, permissions })
  const page = await context.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  // The bot check is Cloudflare's script, and it never lets the network go quiet.
  await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }))
  await page.goto(base + url)
  await page.waitForLoadState('networkidle')
  return { context, page, errors }
}

/** What axe finds, and whether the page scrolls sideways. */
async function audit(page, tag) {
  await page.addScriptTag({ path: path.join(root, 'node_modules/axe-core/axe.min.js') })
  const found = await page.evaluate(async () => (await window.axe.run(document)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`))
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  return [...found.map((f) => `${tag}: ${f}`), ...(wide > 0 ? [`${tag}: scrolls ${wide} px sideways`] : [])]
}

/** Whether words are the title of a work we cite. A few entries quote one, and a citation must hold it. */
function titleTest() {
  const plain = (v) => v.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
  const titles = Object.values(JSON.parse(fs.readFileSync(path.join(root, 'data/bibliography.json'), 'utf8'))).map((w) => plain(w.title ?? ''))
  return (words) => titles.some((t) => t.includes(plain(words)))
}

// ── Citation files: small strict parsers ──────────────────────────────────

function parseBib(text) {
  let at = 0, count = 0
  const fail = (why) => { throw new Error(`${why} at ${at}`) }
  const take = (re) => { re.lastIndex = at; const m = re.exec(text); if (!m) fail(`expected ${re.source}`); at = re.lastIndex; return m }
  const keys = new Set()
  while (at < text.length) {
    const [, key] = take(/@[a-z]+\{([^,\s{}]+),\n/y)
    if (keys.has(key)) fail(`the key ${key} twice`)
    keys.add(key)
    for (;;) {
      take(/ {2}[a-z]+ = \{/y)
      let depth = 1
      while (depth) {
        if (at >= text.length) fail('a brace left open')
        if (text[at] === '\\') at++
        else if (text[at] === '{') depth++
        else if (text[at] === '}') depth--
        at++
      }
      if (take(/,\n|\n\}\n/y)[0] !== ',\n') break
    }
    count++
    if (at < text.length) take(/\n/y)
  }
  return count
}

function parseRis(text) {
  let open = false, count = 0
  for (const line of text.split('\r\n')) {
    if (!line) { if (open) throw new Error('an empty line inside a record'); continue }
    const m = /^([A-Z][A-Z0-9]) {2}- (.*)$/.exec(line)
    if (!m || (m[1] === 'TY') === open || (m[1] !== 'ER' && !m[2].trim())) throw new Error(`a bad line: "${line}"`)
    if (m[1] === 'TY') open = true
    if (m[1] === 'ER') { open = false; count++ }
  }
  if (open) throw new Error('a record with no ER line')
  return count
}

function parseCsl(text) {
  const items = JSON.parse(text)
  if (!Array.isArray(items) || !items.every((i) => i.id && i.type && i.title && /^https:\/\//.test(i.URL))) throw new Error('every item needs id, type, title and an https URL')
  return items.length
}

// ── Record pages ──────────────────────────────────────────────────────────

async function recordPages() {
  const entries = [
    ...readEvents().filter((e) => e.id !== 'today-2026').map((e) => ({ ...e, kind: 'events', name: e.label })),
    ...readPeoples().map((e) => ({ ...e, kind: 'peoples' })),
    ...readRoutes().map((e) => ({ ...e, kind: 'routes' })),
  ].map((e) => ({ ...e, path: `/${e.kind}/${e.id}/`, dir: path.join(dist, e.kind, e.id) }))

  const missing = [], wrong = [], files = [], titles = new Map()
  for (const e of entries) {
    let html
    try { html = fs.readFileSync(path.join(e.dir, 'index.html'), 'utf8') } catch { missing.push(e.path); continue }
    const title = /<title>(.*?)<\/title>/.exec(html)?.[1]
    titles.set(title, [...(titles.get(title) ?? []), e.path])
    if (!html.includes('<h1') || !html.includes(`<link rel="canonical"`) || !html.includes('citation_title') || (html.match(/class="cite-text"/g) ?? []).length !== 3) wrong.push(`${e.path}: the name, canonical link, citation tags or three citations are missing`)
    try { JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)[1]) } catch { wrong.push(`${e.path}: the JSON-LD does not parse`) }
    if (/<!--(RECORD|FOOTER)/.test(html)) wrong.push(`${e.path}: an unfilled slot`)
    const passages = (html.match(/<details class="passage"/g) ?? []).length
    const quoted = split(e.sources).sources.filter((s) => s.says).length
    // Wikis are further reading: never under "Sources", and never cited in the JSON-LD.
    const evidence = `${/<section class="m-block" id="sources".*?<\/section>/s.exec(html)?.[0] ?? ''}${/"citation":\[.*?\]/.exec(html)?.[0] ?? ''}`
    if (/wikipedia\.org/.test(evidence)) wrong.push(`${e.path}: a wiki is listed as a source`)
    if (passages !== quoted) wrong.push(`${e.path}: ${passages} passages, expected ${quoted}`)
    if (e.when?.kind === 'unknown' && (!html.includes('Age unknown') || /argue about the date|date is approximate|support for this date/.test(html))) wrong.push(`${e.path}: an unknown age must be said so, with no word on how sure a date is`)
    if (/<details[^>]*\sopen/.test(html)) wrong.push(`${e.path}: a passage starts open`)
    for (const [ext, parse] of [['bib', parseBib], ['ris', parseRis], ['json', parseCsl]]) {
      try {
        if (parse(fs.readFileSync(path.join(e.dir, `${e.id}.${ext}`), 'utf8')) !== 1) files.push(`${e.path}${e.id}.${ext}: not one record`)
      } catch (cause) { files.push(`${e.path}${e.id}.${ext}: ${cause.message}`) }
    }
  }
  check('every entry has a record page', missing, `${entries.length} entries`)
  check('each page has its parts, with passages closed', wrong)

  const caral = []
  {
    const html = fs.readFileSync(path.join(dist, 'events/caral-supe-civilization-3000bc/index.html'), 'utf8')
    if (!html.includes('<dd class="r-date">From 3000 to 1800 BC')) caral.push('the date does not start at 3000 BC')
    const first = /<h3>(.*?)<\/h3>\s*<ul class="refs"><li>.*?<\/li>/s.exec(html)
    if (first?.[1] !== 'Sets the date' || !first[0].includes('10.1038/nature03146')) caral.push('the Nature paper is not first, marked "Sets the date"')
  }
  check('Caral says 3000 BC, and its Nature paper sets the date', caral)
  check('page titles are unique', [...titles.values()].filter((v) => v.length > 1).map((v) => v.join(' and ')))
  check('every .bib, .ris and .json file parses', files, `${entries.length * 3} files`)
  check('the bare template is not in the build', fs.existsSync(path.join(dist, 'record')) ? ['record/ is still there'] : [])

  // One page of each kind, the event with the longest text, and one with a range.
  const events = entries.filter((e) => e.kind === 'events')
  const sample = [...new Set([
    [...events].sort((a, b) => b.desc.length - a.desc.length)[0],
    events.find((e) => e.when),
    entries.find((e) => e.kind === 'peoples'),
    [...entries.filter((e) => e.kind === 'routes')].sort((a, b) => b.name.length - a.name.length)[0],
  ].filter(Boolean))]

  const plain = []
  for (const e of sample) {
    const { context, page, errors } = await open(e.path, { js: false })
    if (!(await page.locator('h1').isVisible())) plain.push(`${e.path}: no name`)
    if (!(await page.locator('.cite-text').first().innerText()).includes(e.path)) plain.push(`${e.path}: no citation`)
    if (await page.locator('.copy:visible').count()) plain.push(`${e.path}: a Copy button that cannot work`)
    const passage = page.locator('.passage').first()
    if (await passage.count()) {
      if (await passage.locator('blockquote').isVisible()) plain.push(`${e.path}: the passage starts open`)
      await passage.locator('summary').click()
      if (!(await passage.locator('blockquote').isVisible())) plain.push(`${e.path}: the passage does not open`)
    }
    plain.push(...errors.map((x) => `${e.path}: ${x}`))
    await context.close()
  }
  check('record pages work with JavaScript off', plain, `${sample.length} pages`)

  const copy = []
  {
    const { context, page, errors } = await open(sample[0].path, { permissions: ['clipboard-read', 'clipboard-write'] })
    for (const [i, label] of ['APA', 'Chicago', 'MLA'].entries()) {
      // By keyboard, as someone without a mouse would.
      await page.locator('.copy').nth(i).press('Enter')
      await page.waitForFunction((l) => document.getElementById('copied').textContent.startsWith(l), label)
      const text = await page.evaluate(() => navigator.clipboard.readText())
      if (!text.includes(sample[0].path) || !/(Retrieved|Accessed) /.test(text)) copy.push(`${label}: copied "${text}"`)
    }
    copy.push(...errors)
    await context.close()
  }
  check('the Copy buttons copy a citation with its access date', copy, '3 styles')

  const axe = []
  for (const e of sample) {
    for (const [width, height] of [[1440, 900], [320, 640]]) {
      const { context, page, errors } = await open(e.path, { width, height })
      axe.push(...await audit(page, `${e.path} at ${width}`))
      for (const s of await page.locator('.passage summary').all()) await s.click()
      axe.push(...await audit(page, `${e.path} at ${width}, passages open`), ...errors.map((x) => `${e.path}: ${x}`))
      await context.close()
    }
  }
  check('axe is clean and nothing scrolls sideways', axe, `${sample.length} pages at 1440 and 320 px`)

  // The map link of every people and route picks that entry.
  const lost = []
  {
    const { context, page, errors } = await open('/#y=500')
    await page.waitForFunction(() => document.querySelectorAll('#alive li').length > 0)
    for (const e of entries.filter((x) => x.kind !== 'events')) {
      let hash
      try { hash = /href="\/#(y=[^"]*&amp;(?:who|route)=[^"]+)"/.exec(fs.readFileSync(path.join(e.dir, 'index.html'), 'utf8'))[1].replace('&amp;', '&') } catch { lost.push(`${e.path}: no map link`); continue }
      await page.evaluate((h) => { location.hash = h }, hash)
      const pick = hash.slice(hash.indexOf('&'))
      await page.waitForFunction(([p, name]) => location.hash.includes(p) && document.getElementById('panel').textContent.includes(name), [pick, e.name], { timeout: 3000 })
        .catch(() => lost.push(`${e.path}: #${hash} does not open it`))
    }
    lost.push(...errors)
    await context.close()
  }
  check('each map link picks its people or route', lost)
}

await recordPages()

// ── Index search and export ───────────────────────────────────────────────

/** RFC 4180, strictly: rows of cells, or a throw. */
function parseCsv(text) {
  const rows = [[]], re = /("(?:[^"]|"")*"|[^",\r\n]*)(,|\r\n|$)/y
  while (re.lastIndex < text.length) {
    const at = re.lastIndex, m = re.exec(text)
    if (!m) throw new Error(`a bad cell at ${at}`)
    rows.at(-1).push(m[1].startsWith('"') ? m[1].slice(1, -1).replace(/""/g, '"') : m[1])
    if (m[2] === '\r\n' && re.lastIndex < text.length) rows.push([])
  }
  return rows
}

async function indexSearch() {
  const all = readEvents()
  const ready = (page) => page.waitForSelector('.find:not([hidden])')
  const ids = (page) => page.$$eval('.row:not([hidden])', (els) => els.map((e) => e.dataset.id))

  const links = []
  {
    const html = fs.readFileSync(path.join(dist, 'events/index.html'), 'utf8')
    const found = [...html.matchAll(/class="row-rec" href="([^"]+)"/g)].map((m) => m[1])
    for (const href of found) if (!fs.existsSync(path.join(dist, href, 'index.html'))) links.push(`${href}: no page`)
    if (found.length !== all.length - 1) links.push(`${found.length} links for ${all.length - 1} record pages`)
    check('every index link to a record page resolves', links, `${found.length} links`)
  }

  {
    const { context, page } = await open('/events/', { js: false })
    const bad = []
    if (await page.locator('.find, .find-none').filter({ visible: true }).count()) bad.push('search controls show')
    if (await page.locator('.row:visible').count() !== all.length) bad.push('not every event shows')
    check('without JavaScript the whole index shows and no search controls', bad)
    await context.close()
  }

  const { context, page, errors } = await open('/events/')
  await ready(page)
  const bad = []
  const fill = async (name, value) => { await page.fill(`#find-${name}`, value) }
  await fill('q', 'Gobekli')
  if (!(await ids(page)).some((id) => id.startsWith('gobekli'))) bad.push('"Gobekli" does not find Göbekli Tepe')
  if (await page.locator('.ix-num').innerText() !== String((await ids(page)).length)) bad.push('the hero number differs from the list')
  if (await page.locator('.era:visible').count() !== 1) bad.push('empty eras still show')
  await fill('q', 'TEPE gobekli')
  if (!(await ids(page)).length) bad.push('two words in any order and case find nothing')
  check('search ignores case and accents, and every word must match', bad)

  const shared = '/events/?q=cave&to=-10000&paper=1'
  const again = []
  await page.goto(base + shared); await ready(page)
  const first = await ids(page)
  await page.reload(); await ready(page)
  if (!first.length || first.length === all.length || String(await ids(page)) !== String(first)) again.push(`${first.length} before reload, ${(await ids(page)).length} after`)
  if (await page.inputValue('#find-q') !== 'cave' || !(await page.isChecked('[name=paper]'))) again.push('the fields are not restored')
  await fill('q', 'cave art')
  await page.waitForFunction(() => location.search.includes('q=cave+art'), null, { timeout: 2000 }).catch(() => again.push(`the address is ${page.url()}`))
  await page.goto(base + '/events/?q=rome'); await ready(page)
  await page.goBack(); await ready(page)
  if (await page.inputValue('#find-q') !== 'cave art') again.push('going back does not restore the filter')
  check('a shared filter address gives the same results after reload and back', again)

  const years = []
  await page.goto(base + '/events/'); await ready(page)
  const range = (e) => e.when?.from !== undefined ? [e.when.from, e.when.to] : [e.year, e.year]
  for (const [from, to, a, b] of [['10000 BC', '', -10000, Infinity], ['', '-10000', -Infinity, -10000], ['500', '500 AD', 500, 500], ['AD 500', '1,000 CE', 500, 1000], ['9000 bce', '8500 B.C.', -9000, -8500]]) {
    await fill('from', from); await fill('to', to)
    const want = all.filter((e) => range(e)[1] >= a && range(e)[0] <= b).map((e) => e.id)
    if (String(await ids(page)) !== String(want)) years.push(`${from || '.'} to ${to || '.'}: ${(await ids(page)).length} shown, ${want.length} expected`)
  }
  await fill('to', '')
  for (const [typed, words] of [['0', 'no year 0'], ['0 BC', 'no year 0'], ['soon', 'Type a year'], ['-500 BC', 'Type a year']]) {
    await fill('from', typed)
    await page.waitForFunction((w) => document.getElementById('find-from-error').textContent.includes(w), words, { timeout: 2000 }).catch(() => years.push(`"${typed}" gives no message`))
    if ((await ids(page)).length !== all.length) years.push(`"${typed}" filters the list`)
  }
  check('the year fields read what people type and refuse year 0', years)

  const empty = []
  await fill('from', ''); await fill('q', 'zzzz')
  if (!(await page.locator('.find-none').isVisible()) || await page.locator('.era:visible').count()) empty.push('no empty state')
  if (!(await page.locator('[data-export=csv]').isDisabled())) empty.push('an empty list can be exported')
  await page.waitForFunction(() => document.getElementById('find-said').textContent.startsWith('0 of '), null, { timeout: 2000 }).catch(() => empty.push('the count is not announced'))
  await page.locator('.find-none button').click()
  if ((await ids(page)).length !== all.length || new URL(page.url()).search) empty.push('Clear does not restore the list')
  check('nothing found says so and Clear restores the list', empty)

  const keys = []
  await page.focus('#find-q')
  await page.keyboard.type('pyramid')
  await page.keyboard.press('Enter')
  const order = []
  for (let i = 0; i < 7; i++) { await page.keyboard.press('Tab'); order.push(await page.evaluate(() => document.activeElement.name || document.activeElement.textContent.trim().split(',')[0])) }
  if (order.join() !== 'from,to,major,paper,disputed,remains,Clear') keys.push(`the tab order is ${order.join()}`)
  await page.focus('[name=major]'); await page.keyboard.press('Space')
  await page.waitForFunction(() => location.search.includes('major=1'), null, { timeout: 2000 }).catch(() => keys.push('Space does not tick a choice'))
  check('search works from the keyboard', keys)

  {
    const { context, page, errors } = await open('/events/?remains=1')
    await ready(page)
    const shown = (await ids(page)).sort(), want = all.filter((e) => e.remains).map((e) => e.id).sort()
    check('?remains=1 shows exactly the records with remains', String(shown) === String(want) ? errors : [...errors, `${shown.length} rows shown for ${want.length} records with remains`], `${want.length} records`)
    await context.close()
  }

  const titled = titleTest()
  const files = []
  for (const query of ['?q=cave&to=-10000&paper=1', '?disputed=1', '']) {
    await page.goto(base + '/events/' + query); await ready(page)
    const shown = await ids(page)
    const cited = new Set(all.filter((e) => shown.includes(e.id)).flatMap((e) => split(e.sources ?? []).sources.map((s) => s.url))).size
    for (const [kind, parse] of [['csv', parseCsv], ['bib', parseBib], ['ris', parseRis]]) {
      const waiting = page.waitForEvent('download')
      await page.locator(`[data-export=${kind}]`).press('Enter')
      const text = fs.readFileSync(await (await waiting).path(), 'utf8')
      try {
        if (kind === 'csv') {
          if (text[0] !== '\ufeff') files.push('the CSV has no byte order mark')
          const [head, ...rows] = parse(text.slice(1))
          if (rows.length !== shown.length || String(rows.map((r) => r[0])) !== String(shown)) files.push(`${query}: ${rows.length} CSV rows for ${shown.length} events`)
          if (rows.some((r) => r.length !== head.length)) files.push('a CSV row is short or long')
          if (rows.some((r) => !/^-?\d+$/.test(r[1]) || r.some((c) => /^[=+@]|^-(?!\d+$)/.test(c)))) files.push('a CSV year is not a number, or a cell can run as a formula')
        } else {
          const n = parse(text)
          if (!n || n > cited) files.push(`${query}: ${n} ${kind} records for ${cited} addresses`)
          if (all.some((e) => e.sources?.some((s) => s.says?.length > 60 && !titled(s.says) && text.includes(s.says)))) files.push(`${kind} holds a quoted passage`)
        }
      } catch (cause) { files.push(`${query} ${kind}: ${cause.message}`) }
    }
  }
  check('exports match the screen and each file parses', files, '3 filters, 3 formats')

  const axe = [...errors]
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 800 })
    for (const query of ['', '?q=cave', '?q=zzzz&from=0']) {
      await page.goto(base + '/events/' + query); await ready(page)
      axe.push(...await audit(page, `/events/${query} at ${width}`))
    }
  }
  check('the index is axe clean and nothing scrolls sideways', axe, '1440 and 320 px')
  await context.close()
}

await indexSearch()

// ── Range bars and panel links ────────────────────────────────────────────

/** Red pixels in one row of the ruler, as [x, strength] in CSS pixels. The needle is left out. */
const redRow = (page, offset) => page.evaluate((dy) => {
  const c = document.getElementById('ruler'), dpr = c.width / c.clientWidth
  const ly = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--line-y'))
  const d = c.getContext('2d').getImageData(0, Math.round((ly + dy) * dpr), c.width, 1).data
  const out = []
  for (let i = 0; i < c.width; i++) {
    // a faded pixel keeps its color and loses alpha, so strength counts both
    const strength = (d[i * 4] - d[i * 4 + 1]) * d[i * 4 + 3] / 255
    const x = i / dpr
    if (strength > 25 && Math.abs(x - c.clientWidth / 2) > 3) out.push([x, strength])
  }
  return out
}, offset)

async function rangeBars() {
  // Records before the line are not on the ruler.
  const events = readEvents().filter((e) => e.year >= -100000)
  const of = (kind) => events.find((e) => e.when?.kind === kind && !(e.when.from < -100000))
  const settle = (page) => page.waitForTimeout(150)
  const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h }, hash); await settle(page) }
  const bad = [], { context, page, errors } = await open('/line/')
  const fit = async () => { await page.locator('#btn-fit').click(); await settle(page) }
  await page.mouse.move(0, 0)

  for (const kind of ['range', 'span', 'minimum', 'about', 'unknown']) {
    const e = of(kind)
    await go(page, `e=${e.id}`)
    for (const view of ['picked', 'whole line']) {
      if (view === 'whole line') await fit()
      const red = await redRow(page, 3)
      if (kind === 'unknown') { if (red.length) bad.push(`${e.id} (${kind}, ${view}): drew ${red.length} red pixels`); continue }
      if (red.length < 3) bad.push(`${e.id} (${kind}, ${view}): no bar`)
    }
    const words = await page.locator('#panel-year').innerText()
    const expected = whenText(e)
    if (words.replace(/\s+/g, ' ') !== expected) bad.push(`${e.id}: the panel says "${words}", expected "${expected}"`)
  }

  // Duration and doubt look different: a span is unbroken, a range is hatched.
  for (const [kind, solid] of [['span', true], ['range', false]]) {
    const e = events.filter((x) => x.when?.kind === kind && x.when.from > -100000).sort((a, b) => (b.when.to - b.when.from) - (a.when.to - a.when.from))[0]
    await go(page, `e=${e.id}`)
    const red = await redRow(page, 0)
    const reach = red.length ? red.at(-1)[0] - red[0][0] : 0
    const filled = reach ? red.length / (reach + 1) : 0
    if (reach < 20 || (solid ? filled < 0.9 : filled > 0.8)) bad.push(`${e.id} (${kind}): ${Math.round(filled * 100)}% filled over ${Math.round(reach)} px`)
  }

  // A minimum age fades into the past and ends hard at its youngest year.
  {
    const e = of('minimum')
    await go(page, `e=${e.id}`)
    const red = await redRow(page, 3)
    if (!(red.length > 40 && red[0][1] < 90 && red.at(-1)[1] > 150)) bad.push(`${e.id}: the left end does not fade`)
  }

  // Dates older than the ruler: the bar starts with an arrow left of the line's first year.
  const early = events.filter((e) => e.when?.from < -100000)
  for (const e of early) {
    await go(page, `e=${e.id}`)
    await fit()
    const red = await redRow(page, 0)
    // fitted, the first year sits at the left margin of 28 px
    if (!(red[0]?.[0] < 24)) bad.push(`${e.id}: nothing shows that it starts before the line`)
    if (!(await page.locator('#panel-how').innerText()).replace(/\s+/g, ' ').includes('runs off the start')) bad.push(`${e.id}: the panel does not say so`)
  }

  // Pointed at, not picked: the bar comes and goes with the pointer.
  {
    const e = of('span')
    await go(page, `y=${e.year}&z=0.05`)
    await page.reload()
    await page.waitForLoadState('networkidle')
    await settle(page)
    const ly = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--line-y')))
    if ((await redRow(page, 3)).length) bad.push('a bar shows with nothing picked')
    await page.mouse.move(720, ly - 30)
    await settle(page)
    if (!(await redRow(page, 3)).length) bad.push(`${e.id}: no bar under the pointer`)
    await page.mouse.move(0, 0)
    await settle(page)
    if ((await redRow(page, 3)).length) bad.push(`${e.id}: the bar stays after the pointer leaves`)
  }

  // Every event: the panel shows its own name and links to its own page.
  for (const e of events) {
    await page.evaluate((id) => { location.hash = `e=${id}` }, e.id)
    await page.waitForFunction((id) => location.hash === `#e=${id}`, e.id)
    const [name, href] = await page.evaluate(() => [document.getElementById('panel-title').textContent, document.getElementById('panel-record').hidden ? null : document.getElementById('panel-record').getAttribute('href')])
    const want = e.id === 'today-2026' ? null : `/events/${e.id}/`
    if (name !== e.label || href !== want) bad.push(`${e.id}: panel shows "${name}" and links to ${href}`)
    else if (want && !fs.existsSync(path.join(dist, want, 'index.html'))) bad.push(`${want}: no such page`)
  }
  bad.push(...errors)
  await context.close()
  check('the ruler draws each kind of date, and every panel links to its record', bad, `${events.length} events`)

  const narrow = []
  const longest = [...events].filter((e) => e.when).sort((a, b) => whenText(b).length - whenText(a).length)[0]
  for (const e of [longest, early[0]]) {
    const { context, page, errors } = await open(`/line/#e=${e.id}`, { width: 320, height: 640 })
    await settle(page)
    narrow.push(...await audit(page, `${e.id} at 320`), ...errors)
    if ((await page.locator('#panel-record').boundingBox()).height < 44) narrow.push(`${e.id}: the record link is under 44 px`)
    await context.close()
  }
  check('long dates fit the ruler panel on a small phone', narrow)

  // The map: all peoples and routes, picked by the link their record page carries.
  const lost = []
  {
    const { context, page, errors } = await open('/#y=500')
    await page.waitForFunction(() => document.querySelectorAll('#alive li').length > 0)
    const entries = [...readPeoples().map((e) => [`/peoples/${e.id}/`, e.name]), ...readRoutes().map((e) => [`/routes/${e.id}/`, e.name])]
    for (const [want, name] of entries) {
      const hash = /href="\/#(y=[^"]*)"/.exec(fs.readFileSync(path.join(dist, want, 'index.html'), 'utf8'))[1].replace('&amp;', '&')
      await page.evaluate((h) => { location.hash = h }, hash)
      await page.waitForFunction((n) => document.querySelector('#panel h2')?.textContent.replace(/\s/g, '') === n.replace(/\s/g, ''), name, { timeout: 3000 }).catch(() => {})
      const href = await page.evaluate(() => document.querySelector('#panel .panel-record')?.getAttribute('href') ?? null)
      if (href !== want) lost.push(`${name}: links to ${href}, expected ${want}`)
    }
    await page.evaluate(() => { location.hash = 'y=1900&who=united-states-of-america' })
    await page.waitForFunction(() => document.querySelector('#panel h2')?.textContent.includes('United States'))
    if (await page.locator('#panel .panel-record').count()) lost.push('a state has a record link')
    lost.push(...errors)
    await context.close()
    check('the map panel links each people and route to its record, and no state', lost, `${entries.length} entries`)
  }
}

/** Every remains record has the block; records before the line have no ruler or map button. */
function remainsPages() {
  const bad = [], events = readEvents().filter((e) => e.id !== 'today-2026')
  for (const e of events) {
    let html
    try { html = fs.readFileSync(path.join(dist, 'events', e.id, 'index.html'), 'utf8') } catch { bad.push(`${e.id}: no record page`); continue }
    if (!!e.remains !== html.includes('id="remains"')) bad.push(`${e.id}: the remains block is ${e.remains ? 'missing' : 'there without a remains block'}`)
    if (e.year < -100000 && /Find on the line|Map in that year|Map where it is placed/.test(html)) bad.push(`${e.id}: a record before the line has a ruler or map button`)
    if (e.remains?.at && e.year >= -100000 && !new RegExp(`href="/#y=${e.year}&(amp;)?e=${e.id}"`).test(html)) bad.push(`${e.id}: the map button does not open its mark`)
    if (e.remains && !e.remains.at && new RegExp(`href="/#y=[^"]*e=${e.id}"`).test(html)) bad.push(`${e.id}: links to a map mark it does not have`)
  }
  const early = events.filter((e) => e.year < -100000).length
  check('remains blocks on record pages, and no buttons before the line', bad, `${events.filter((e) => e.remains).length} with remains, ${early} before the line`)
}

remainsPages()
await rangeBars()

// ── Research page, downloads and menu ─────────────────────────────────────

/** True when two edges of a ring cross each other. */
function crosses(ring) {
  const turn = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  for (let i = 0; i < ring.length - 1; i++) {
    for (let j = i + 2; j < ring.length - 1; j++) {
      const [a, b, c, d] = [ring[i], ring[i + 1], ring[j], ring[j + 1]]
      if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) return true
    }
  }
  return false
}

async function research() {
  const events = readEvents().filter((e) => e.id !== 'today-2026'), peoples = readPeoples(), routes = readRoutes()
  const entries = [...events, ...peoples, ...routes]
  const names = ['events.csv', 'events.json', 'sources.csv', 'peoples.geojson', 'routes.geojson', 'bibliography.bib', 'bibliography.ris', 'bibliography.json', 'remains.csv', 'remains.geojson']
  const read = (name) => fs.readFileSync(path.join(dist, 'research/data', name), 'utf8')
  const counts = {}, broken = [], values = {}

  const table = (name) => {
    const text = read(name)
    if (text[0] !== '\ufeff') broken.push(`${name}: no byte order mark`)
    const [head, ...rows] = parseCsv(text.slice(1))
    if (rows.some((r) => r.length !== head.length)) broken.push(`${name}: a row is short or long`)
    if (rows.flat().some((c) => /^[=+@\t\r]|^-(?![\d.]+$)/.test(c))) broken.push(`${name}: a cell can run as a formula`)
    values[name] = rows.flat()
    return { head, rows }
  }
  /** Every string in parsed JSON. */
  const strings = (v) => typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []
  const parsed = (name) => { const v = JSON.parse(read(name)); values[name] = strings(v); return v }

  try {
    const ev = table('events.csv')
    counts['events.csv'] = ev.rows.length
    if (ev.rows.length !== events.length) broken.push(`events.csv: ${ev.rows.length} rows for ${events.length} events`)
    for (const r of ev.rows) if (!fs.existsSync(path.join(dist, new URL(r.at(-1)).pathname, 'index.html'))) broken.push(`${r[0]}: no record page`)

    const evj = parsed('events.json').events
    counts['events.json'] = evj.length
    if (evj.length !== events.length || String(evj.map((e) => e.id).sort()) !== String(events.map((e) => e.id).sort())) broken.push('events.json: not the events in data/events')
    for (const e of evj) if (e.sources.some((s) => String(Object.keys(s)) !== 'title,url')) broken.push(`${e.id}: a source holds more than a title and a link`)

    const src = table('sources.csv')
    counts['sources.csv'] = src.rows.length
    const want = entries.reduce((n, e) => n + split(e.sources).sources.length, 0)
    if (src.rows.length !== want) broken.push(`sources.csv: ${src.rows.length} rows for ${want} sources`)
    const kinds = ['Papers and scholarly books', 'Original documents', 'Museums and public bodies', 'Reference works', 'News and general reference']
    if (src.rows.some((r) => /wikipedia\.org/.test(r[6]))) broken.push('sources.csv: a wiki is listed as a source')
    if (String(src.head.slice(7)) !== 'gives_from,gives_to,read,sets_date,record') broken.push(`sources.csv: the columns are ${src.head}`)
    if (src.rows.some((r) => !kinds.includes(r[3]) || !/^https?:\/\//.test(r[6]))) broken.push('sources.csv: a kind or link is wrong')

    const point = (c) => c.length === 2 && c.every(Number.isFinite) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90
    const jumps = (line) => line.some((c, i) => i && Math.abs(c[0] - line[i - 1][0]) > 180)
    const geo = parsed('peoples.geojson')
    counts['peoples.geojson'] = geo.features.length
    const phases = peoples.reduce((n, p) => n + p.phases.length, 0)
    if (geo.type !== 'FeatureCollection' || geo.features.length !== phases) broken.push(`peoples.geojson: ${geo.features.length} features for ${phases} phases`)
    for (const f of geo.features) {
      const { id, name, from, to, certainty, record } = f.properties, at = `${id} ${from}`
      if (!name || !Number.isInteger(from) || !Number.isInteger(to) || !['good', 'approximate', 'disputed'].includes(certainty) || !record.endsWith(`/peoples/${id}/`)) broken.push(`${at}: a property is missing`)
      const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []
      if (!polygons.length) broken.push(`${at}: not a polygon`)
      for (const [ring, ...holes] of polygons) {
        const twice = ring.reduce((sum, b, i) => i ? sum + ring[i - 1][0] * b[1] - b[0] * ring[i - 1][1] : 0, 0)
        if (holes.length || ring.length < 4 || String(ring[0]) !== String(ring.at(-1))) broken.push(`${at}: a ring is not closed`)
        if (!(twice > 0)) broken.push(`${at}: the ring is not counterclockwise`)
        if (!ring.every(point) || jumps(ring)) broken.push(`${at}: a point is out of range or the antimeridian is not cut`)
        if (crosses(ring)) broken.push(`${at}: the outline crosses itself`)
      }
    }

    const lines = parsed('routes.geojson')
    counts['routes.geojson'] = lines.features.length
    if (lines.features.length !== routes.length) broken.push(`routes.geojson: ${lines.features.length} features for ${routes.length} routes`)
    for (const f of lines.features) {
      const { id, years } = f.properties
      if (f.geometry.type !== 'MultiLineString' || years.length !== f.geometry.coordinates.length) broken.push(`${id}: lines and years differ`)
      f.geometry.coordinates.forEach((line, i) => {
        if (line.length < 2 || line.length !== years[i]?.length || !line.every(point) || jumps(line)) broken.push(`${id}: line ${i + 1} is wrong`)
        if (years[i].some((y, k) => !Number.isInteger(y) || y === 0 || (k && y < years[i][k - 1]))) broken.push(`${id}: the years of line ${i + 1} are wrong`)
      })
    }

    const withRemains = events.filter((e) => e.remains), placed = withRemains.filter((e) => e.remains.at)
    const rem = table('remains.csv')
    counts['remains.csv'] = rem.rows.length
    if (rem.rows.length !== withRemains.length) broken.push(`remains.csv: ${rem.rows.length} rows for ${withRemains.length} records with remains`)
    if (String(rem.head) !== 'id,label,year,years_ago,kind,group,formal,by,site,lon,lat,found,part,dated,with,now,people,record_url') broken.push(`remains.csv: the columns are ${rem.head}`)
    const pts = parsed('remains.geojson')
    counts['remains.geojson'] = pts.features.length
    if (pts.type !== 'FeatureCollection' || pts.features.length !== placed.length) broken.push(`remains.geojson: ${pts.features.length} features for ${placed.length} records with a place`)
    for (const f of pts.features) {
      const e = placed.find((x) => x.id === f.properties?.id)
      if (!e || f.geometry?.type !== 'Point' || String(f.geometry.coordinates) !== String(e.remains.at) || !String(f.properties.record_url).endsWith(`/events/${e.id}/`)) broken.push(`remains.geojson: ${f.properties?.id} is wrong`)
    }

    counts['bibliography.bib'] = parseBib(read('bibliography.bib'))
    counts['bibliography.ris'] = parseRis(read('bibliography.ris'))
    const works = parsed('bibliography.json')
    counts['bibliography.json'] = works.length
    values['bibliography.bib'] = [read('bibliography.bib')]
    values['bibliography.ris'] = [read('bibliography.ris')]
    const bibliography = JSON.parse(fs.readFileSync(path.join(root, 'data/bibliography.json'), 'utf8'))
    const link = (i) => (i.DOI ? `https://doi.org/${i.DOI}` : i.URL).toLowerCase()
    const cited = new Set(entries.flatMap((e) => split(e.sources).sources.map((s) => link(bibliography[s.url] ?? { URL: s.url }))))
    if (works.length !== cited.size || new Set(works.map(link)).size !== cited.size) broken.push(`${works.length} works for ${cited.size} cited`)
    if (new Set(works.map((w) => w.id)).size !== works.length || works.some((w) => !w.id || !w.type || !w.title)) broken.push('bibliography.json: ids, types or titles are wrong')
    for (const n of ['bibliography.bib', 'bibliography.ris']) if (counts[n] !== cited.size) broken.push(`${n}: ${counts[n]} records for ${cited.size} works`)
  } catch (cause) { broken.push(cause.message) }
  check('every download parses, matches data/ and follows the GeoJSON rules', broken, `${names.length} files`)

  // Each passage of each quote, against every value of every file. A few of our own descriptions
  // use a source's short phrase, so words that are in the entry's text are not counted as a quote. Nor is a work's title.
  const titled = titleTest()
  const quotes = events.flatMap((e) => e.sources.flatMap((s) => (s.says ? [s.says, ...s.says.split(' ... ')] : []).filter((q) => q.length >= 40 && !e.desc.includes(q) && !titled(q)).map((q) => [e.id, q])))
  const leaked = []
  for (const name of names) {
    const all = (values[name] ?? [read(name)]).join('\n')
    for (const [id, q] of quotes) if (all.includes(q)) leaked.push(`${name}: a passage of ${id}`)
  }
  check('no download holds a quoted passage', [...new Set(leaked)], `${quotes.length} passages`)

  const map = fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8')
  const locs = [...map.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => new URL(m[1]).pathname)
  const pages = ['/', '/line/', '/events/', '/research/', '/research/compare/', '/research/dates/', '/method/', '/submit/']
  const expected = [...pages, ...events.map((e) => `/events/${e.id}/`), ...peoples.map((e) => `/peoples/${e.id}/`), ...routes.map((e) => `/routes/${e.id}/`)]
  check('the sitemap lists every page once', String([...locs].sort()) === String(expected.sort()) ? [] : [`${locs.length} addresses, expected ${expected.length}`], `${locs.length} addresses`)

  const bad = []
  {
    const { context, page, errors } = await open('/research/')
    for (const href of await page.$$eval('a[href]', (els) => [...new Set(els.map((a) => a.getAttribute('href')))])) {
      if (href.startsWith('https://')) continue
      if (href.startsWith('#')) { if (!(await page.locator(href).count())) bad.push(`${href}: no such place`); continue }
      const res = await page.request.get(base + href)
      if (!res.ok() || !fs.existsSync(path.join(dist, href.endsWith('/') ? `${href}index.html` : href))) bad.push(`${href}: not found`)
    }
    const shown = await page.$$eval('.dl-size', (els) => els.map((e) => e.textContent))
    names.forEach((n, i) => {
      const size = fs.statSync(path.join(dist, 'research/data', n)).size
      const words = size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`
      if (!shown[i]?.startsWith(`${counts[n]?.toLocaleString('en-US')} `) || !shown[i].endsWith(words)) bad.push(`${n}: the page says "${shown[i]}", the file has ${counts[n]} and ${words}`)
    })
    for (const n of names) {
      const waiting = page.waitForEvent('download')
      await page.locator(`a[href="/research/data/${n}"]`).press('Enter')
      if ((await waiting).suggestedFilename() !== n) bad.push(`${n}: saved under another name`)
    }
    if (await page.locator('.copy:visible').count() !== 3) bad.push('there are not three Copy buttons')
    if (!(await page.locator('.cite-text').first().innerText()).includes('/research/')) bad.push('the dataset citation has no address')
    bad.push(...errors)
    await context.close()
  }
  check('every link on the research page works, and its sizes and counts are true', bad)

  const axe = []
  for (const [width, height] of [[1440, 900], [390, 844], [320, 640]]) {
    const { context, page, errors } = await open('/research/', { width, height })
    axe.push(...await audit(page, `at ${width}`), ...errors)
    await context.close()
  }
  check('the research page is axe clean and nothing scrolls sideways', axe)

  const menu = []
  const record = `/events/${events[0].id}/`
  // The map with its panel open, at the link a people's own page carries.
  const picked = /href="(\/#y=[^"]*)"/.exec(fs.readFileSync(path.join(dist, 'peoples', peoples[0].id, 'index.html'), 'utf8'))[1].replace('&amp;', '&')
  for (const [width, height] of [[320, 640], [360, 740], [390, 844], [520, 900], [568, 320], [768, 1024], [1440, 900]]) {
    for (const url of ['/', picked, '/line/', '/events/', '/research/', '/method/', '/submit/', record, '/404.html']) {
      const { context, page } = await open(url, { width, height })
      if (url.includes('who=')) await page.waitForSelector('#panel h2')
      const found = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect()
        const all = [...document.querySelectorAll('.nav a')], links = all.filter((a) => a.offsetParent)
        const brand = box(document.querySelector('.brand')), out = []
        for (const a of links) {
          const r = box(a)
          if (r.width < 44 || r.height < 44) out.push(`${a.textContent.trim()} is ${Math.round(r.width)} by ${Math.round(r.height)}`)
          if (r.right > innerWidth || r.left < brand.right) out.push(`${a.textContent.trim()} is off the screen or on the name`)
          if (r.top !== box(links[0]).top) out.push('the menu wraps')
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          if (!a.contains(hit)) out.push(`${a.textContent.trim()} is covered`)
        }
        const hidden = all.filter((a) => !a.offsetParent).map((a) => a.textContent.trim())
        if (links.length !== 6) out.push(`hidden: ${hidden.join() || 'nothing'}`)
        if (!document.querySelector('.site-foot') || document.querySelector('.foot-links a[href="/research/"]')) return out
        return [...out, 'the footer has no Research link']
      })
      const current = await page.$$eval('.nav a[aria-current=page]', (els) => els.map((e) => e.textContent.trim()).join())
      const want = url === '/404.html' ? '' : url.startsWith('/events') ? 'Index' : url === '/research/' ? 'Research' : url === '/method/' ? 'Method' : url === '/submit/' ? 'Submit' : url === '/line/' ? 'Line' : 'Map'
      if (current !== want) found.push(`current is "${current}", expected "${want}"`)
      menu.push(...[...new Set(found)].map((f) => `${url} at ${width}: ${f}`))
      await context.close()
    }
  }
  check('the menu fits on every page with 44 px targets', menu, '7 sizes, the map panel open')
}

await research()

// ── Compare ───────────────────────────────────────────────────────────────

async function compare() {
  const { aliveYear, mapPath, ofContinent, sentence, together, MAX } = await import('../src/compare/spans.ts')
  const { spansFile } = await import('./build-spans.mjs')
  const file = path.join(dist, 'map-data/spans.json')
  const text = fs.readFileSync(file, 'utf8')
  const data = JSON.parse(text)
  const { gzipSync } = await import('node:zlib')
  const gz = gzipSync(text).length
  check('spans.json is what the map files give, and small', [
    ...(text === spansFile(path.join(root, 'public/map-data')) ? [] : ['it differs from the map files']),
    ...(gz > 60 * 1024 ? [`${gz} bytes gzipped`] : []),
  ], `${data.entries.length} entries, ${gz} bytes gzipped`)

  const sums = []
  const say = (spans, want) => {
    const got = sentence(spans.map((s, i) => ({ name: 'ABCDEF'[i], spans: s })))
    if (got !== want) sums.push(`${JSON.stringify(spans)}: "${got}"`)
  }
  say([[[1, 900]], [[750, 1200]], [[500, 950]]], 'All three overlap from 750 to 900 AD.')
  say([[[-100, 30]], [[-31, 394]]], 'Both overlap from 31 BC to 30 AD.')
  say([[[-500, -1]], [[1, 90]]], 'The two never overlap. B begins in 1 AD, the year after A ends.')
  say([[[-500, -32]], [[-31, 394]]], 'The two never overlap. B begins in 31 BC, the year after A ends.')
  say([[[-500, -100]], [[100, 200]]], 'The two never overlap.')
  say([[[-500, -1]], [[-1, 90]]], 'Both overlap in 1 BC.')
  say([[[-50, -1], [1, 50]], [[-10, 10]]], 'Both overlap from 10 BC to 10 AD.')
  say([[[1, 10], [20, 30]], [[1, 30]]], 'Both overlap from 1 to 10 AD and from 20 to 30 AD.')
  say([[[1, 100]], [[50, 150]], [[200, 300]]], 'The three are never all on record in the same year. The most at once is two, from 50 to 100 AD.')
  if (String(together([[[-5, -1]], [[1, 5]]], 1)) !== '-5,5') sums.push('1 BC and 1 AD do not join')
  if (aliveYear([[-1, 1]]) === 0 || aliveYear([[-3, 2]]) === 0) sums.push('a map link names year 0')
  check('overlap sentences are right, also across 1 BC and 1 AD', sums)

  const lost = []
  {
    // Every state and people: the map picks it by the compare page's link and writes the same word back.
    const { context, page, errors } = await open('/#y=500')
    await page.waitForFunction(() => document.querySelectorAll('#alive li').length > 0)
    await page.waitForLoadState('networkidle')
    const asked = data.entries.map((e) => [e.name, mapPath(e).slice(1), e.kind])
    lost.push(...await page.evaluate(async (list) => {
      const bad = [], bare = (s) => s.replace(/\s/g, '')
      for (const [name, hash, kind] of list) {
        const moved = new Promise((done) => addEventListener('hashchange', done, { once: true }))
        location.hash = hash
        await moved
        const title = document.querySelector('#panel h2')?.textContent ?? ''
        if (location.hash !== hash || bare(title) !== bare(name)) bad.push(`${kind} ${name}: ${hash} became ${location.hash}, the panel says "${title}"`)
      }
      return bad
    }, asked))
    lost.push(...errors)
    await context.close()
    for (const e of data.entries.filter((e) => e.record)) if (!fs.existsSync(path.join(dist, 'peoples', e.record, 'index.html'))) lost.push(`${e.name}: no record page`)
  }
  check('every compare link opens its state or people on the map, under the same word', lost, `${data.entries.length} entries`)

  const rows = (page) => page.$$eval('#cp-chart .row', (els) => els.map((e) => e.dataset.id))
  const ready = (page) => page.waitForSelector('#cp-chart .row')
  const [a, b, c] = ['state', 'people', 'state'].map((kind, i) => data.entries.filter((e) => e.kind === kind)[i])
  const kept = []
  {
    const { context, page, errors } = await open('/research/compare/')
    await ready(page)
    const first = await rows(page)
    if (first.length !== MAX) kept.push(`the page opens on ${first.length} rows`)
    if (!(await page.locator('#cp-say').innerText()).replace(/\s+/g, ' ').startsWith('All six overlap')) kept.push('the example does not overlap')
    const go = async (query) => { await page.goto(base + '/research/compare/' + query); await ready(page) }
    await go(`?who=${a.id},${b.id}`)
    await page.reload(); await ready(page)
    if (String(await rows(page)) !== `${a.id},${b.id}`) kept.push('a reload changes the choice')
    await page.locator('.cp-chip').first().click()
    if (String(await rows(page)) !== b.id || !page.url().endsWith(`?who=${b.id}`)) kept.push('removing a name does not change the address')
    await page.goBack(); await ready(page)
    if (String(await rows(page)) !== `${a.id},${b.id}`) kept.push('back does not restore the choice')
    await page.goForward()
    await page.waitForFunction(() => document.querySelectorAll('#cp-chart .row').length === 1).catch(() => kept.push('forward does not restore the choice'))
    await go(`?who=${a.id},no-such-place`)
    if (!(await page.locator('#cp-message').innerText()).includes('no-such-place') || (await rows(page)).length !== 1) kept.push('an unknown id is not named')
    await page.goto(base + '/research/compare/?who=no-such-place')
    await page.waitForSelector('#cp-message p')
    if (!(await page.locator('#cp-say').innerText()).includes('Nothing is picked')) kept.push('only unknown ids leave a blank page')
    await go(`?who=${data.entries.slice(0, MAX + 2).map((e) => e.id)}`)
    if ((await rows(page)).length !== MAX) kept.push('more than six are drawn')
    for (const continent of ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania']) {
      await go(`?region=${continent.toLowerCase().replace(' ', '-')}`)
      const { shown, total } = ofContinent(data.entries, continent, (await import('../src/data/moments.ts')).wellKnown)
      if (String(await rows(page)) !== String(shown.map((e) => e.id))) kept.push(`${continent}: other rows`)
      if (!(await page.locator('#cp-about').innerText()).replace(/\s+/g, ' ').includes(`${total - shown.length} are not shown`)) kept.push(`${continent}: the number left out is not said`)
    }
    kept.push(...errors)
    await context.close()
  }
  check('the address restores the view, on load and on back and forward', kept)

  const keys = []
  {
    const { context, page, errors } = await open('/research/compare/?who=')
    await page.waitForSelector('#cp-find', { state: 'visible' })
    const picked = () => page.locator('.cp-chip').count()
    // Six names, typed without accents or capitals.
    const wanted = [...data.entries.filter((e) => /[^\x00-\x7f]/.test(e.name)).slice(0, 2), ...data.entries.slice(0, MAX - 1)]
    for (const [i, e] of wanted.slice(0, MAX + 1).entries()) {
      await page.focus('#cp-find')
      await page.keyboard.type(e.name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase())
      if (await page.getAttribute('#cp-find', 'aria-expanded') !== 'true') keys.push(`${e.name}: no list`)
      const active = await page.getAttribute('#cp-find', 'aria-activedescendant')
      if (!active || await page.getAttribute(`#${active}`, 'aria-selected') !== 'true') keys.push(`${e.name}: no active option`)
      await page.keyboard.press('Enter')
      if (await picked() !== Math.min(MAX, i + 1)) keys.push(`${e.name}: ${await picked()} picked after ${i + 1}`)
    }
    if (!(await page.locator('#cp-message').innerText()).includes('Six is the most')) keys.push('no message at the limit')
    await page.fill('#cp-find', 'an')
    await page.keyboard.press('ArrowDown')
    if (await page.getAttribute('#cp-find', 'aria-activedescendant') !== 'cp-o1') keys.push('ArrowDown does not move')
    await page.keyboard.press('Escape')
    if (await page.locator('#cp-list').isVisible()) keys.push('Escape does not close the list')
    await page.focus('.cp-chip')
    await page.keyboard.press('Enter')
    if (await picked() !== MAX - 1) keys.push('Enter does not remove a name')
    keys.push(...errors)
    await context.close()
  }
  check('the picker works by keyboard, up to six', keys)

  const files = []
  {
    const { context, page, errors } = await open('/research/compare/')
    await ready(page)
    const save = async (id) => {
      const waiting = page.waitForEvent('download')
      await page.locator(id).press('Enter')
      return fs.readFileSync(await (await waiting).path(), 'utf8')
    }
    const ids = await rows(page)
    const table = await save('#cp-csv')
    const [head, ...lines] = parseCsv(table.slice(1))
    const want = data.entries.filter((e) => ids.includes(e.id)).reduce((n, e) => n + e.spans.length, 0)
    if (table[0] !== '\ufeff' || head[0] !== 'name' || lines.length !== want || lines.some((l) => l.length !== head.length)) files.push(`CSV: ${lines.length} rows for ${want} stretches`)
    const svg = await save('#cp-svg')
    const wrong = await page.evaluate((s) => {
      const doc = new DOMParser().parseFromString(s, 'image/svg+xml')
      return doc.querySelector('parsererror')?.textContent ?? (doc.querySelectorAll('.row').length === 6 ? '' : 'rows are missing')
    }, svg)
    if (wrong) files.push(`SVG: ${wrong}`)
    for (const words of ['Cliopatria', 'CC BY 4.0', '/research/compare/?who=', '<title>']) if (!svg.includes(words)) files.push(`SVG lacks ${words}`)
    if (/var\(|class="hit"[^>]*url\(http/.test(svg)) files.push('SVG leans on the page styles')
    files.push(...errors)
    await context.close()
  }
  check('CSV and SVG save and parse', files)

  const fit = []
  for (const [width, height] of [[1440, 900], [390, 844], [320, 640]]) {
    for (const query of ['', '?region=europe', '?region=oceania', `?who=${a.id},${b.id},${c.id}`]) {
      const { context, page, errors } = await open('/research/compare/' + query, { width, height })
      await ready(page)
      const tag = `${query || 'the example'} at ${width}`
      fit.push(...await audit(page, tag), ...errors.map((e) => `${tag}: ${e}`))
      fit.push(...(await page.evaluate(() => {
        const out = [], edge = document.getElementById('cp-chart').getBoundingClientRect()
        const labels = [...document.querySelectorAll('#cp-chart .marks text')].map((t) => t.getBoundingClientRect())
        labels.forEach((r, i) => { if (labels.slice(i + 1).some((s) => r.left < s.right && s.left < r.right && r.top + 3 < s.bottom && s.top + 3 < r.bottom)) out.push('two event labels overlap') })
        for (const t of document.querySelectorAll('#cp-chart text')) { const r = t.getBoundingClientRect(); if (r.left < edge.left - 2 || r.right > edge.right + 2) out.push(`"${t.textContent}" runs off the chart`) }
        for (const e of document.querySelectorAll('#cp-chart .hit, #cp-tool button, #cp-tool input, #cp-tool select, .cp-export button')) { const r = e.getBoundingClientRect(); if (r.width && (r.width < 43.5 || r.height < 43.5)) out.push(`a target of ${Math.round(r.width)} by ${Math.round(r.height)}`) }
        return [...new Set(out)]
      })).map((f) => `${tag}: ${f}`))
      await context.close()
    }
  }
  check('compare is axe clean, fits at 320 px and no label collides', fit)
}

await compare()

// ── Dates: the converter and the calibration ──────────────────────────────

/**
 * Ranges printed in open access papers, each calibrated there with OxCal 4.4 and IntCal20, unmodelled.
 * AD and BC ranges are as printed, BC negative; `bp` ranges are printed in cal BP. Older end first.
 * `outer` marks a paper that prints only the first and last year of several parts.
 */
const PUBLISHED = [
  // Recent. https://doi.org/10.1098/rsos.231002, table of dates, 95.4%
  { age: 86, error: 27, doi: '10.1098/rsos.231002', bp: [[259, 30]], outer: true },
  { age: 677, error: 28, doi: '10.1098/rsos.231002', bp: [[674, 561]], outer: true },
  { age: 1461, error: 34, doi: '10.1098/rsos.231002', bp: [[1390, 1300]] },
  // Several separate ranges. https://doi.org/10.1016/j.isci.2026.116365, sample SZKB277
  { age: 990, error: 25, doi: '10.1016/j.isci.2026.116365', ad: [[994, 1007], [1015, 1051], [1080, 1154]] },
  // A plateau. https://doi.org/10.1007/s12520-023-01727-2, sample R-EVA 3424
  { age: 2461, error: 19, doi: '10.1007/s12520-023-01727-2', ad: [[-755, -421]], one: [[-749, -516]], outer: true },
  // The same table, R-EVA 3417
  { age: 4954, error: 21, doi: '10.1007/s12520-023-01727-2', ad: [[-3777, -3652]], one: [[-3765, -3655]], outer: true },
  // Near 12,000. https://doi.org/10.1038/s41598-024-68686-z
  { age: 10220, error: 75, doi: '10.1038/s41598-024-68686-z', bp: [[12459, 11507]], outer: true },
  { age: 10500, error: 70, doi: '10.1038/s41598-024-68686-z', bp: [[12694, 12101]], outer: true },
  // https://doi.org/10.7717/peerj.19219 prints one range. A part of 1.5% lies apart from it, so only the main one is compared.
  { age: 12270, error: 30, doi: '10.7717/peerj.19219', bp: [[14325, 14075]], main: true },
  // Near 45,000. https://doi.org/10.1371/journal.pone.0280598, IntCal20 columns
  { age: 42450, error: 510, doi: '10.1371/journal.pone.0280598', bp: [[45930, 44420]], one: [[45430, 44640]], oneBp: true },
  { age: 44300, error: 1200, doi: '10.1371/journal.pone.0280598', bp: [[49930, 44690]], one: [[47980, 45550]], oneBp: true },
  { age: 44500, error: 600, doi: '10.1371/journal.pone.0280598', bp: [[48210, 45710]], one: [[47430, 46090]], oneBp: true },
]

async function dates() {
  const { unpack, calibrate } = await import('../src/dates/calibrate.ts')
  const { readDate, valueOf, SCALES } = await import('../src/dates/convert.ts')
  const curve = unpack(JSON.parse(fs.readFileSync(path.join(root, 'src/dates/intcal20.json'), 'utf8')))

  const off = []
  // A BC or AD year, no year 0, as years before 1950: 1950 AD is 0, 1 AD is 1949, 1 BC is 1950.
  const bpOf = (y) => (y > 0 ? 1950 - y : 1949 - y)
  for (const want of PUBLISHED) {
    const got = calibrate(curve, want.age, want.error), tag = `${want.age} ± ${want.error} (${want.doi})`
    if (got.refused) { off.push(`${tag}: ${got.refused}`); continue }
    const compare = (printed, ours, level) => {
      if (want.outer) ours = [{ from: ours[0].from, to: ours.at(-1).to }]
      if (want.main) ours = [ours.reduce((a, b) => (b.p > a.p ? b : a))]
      else if (printed.length !== ours.length) return off.push(`${tag} at ${level}: ${ours.length} ranges, ${printed.length} printed`)
      printed.forEach(([from, to], i) => {
        const d = [ours[i].from - from, ours[i].to - to]
        if (d.some((v) => Math.abs(v) > 10)) off.push(`${tag} at ${level}: ${ours[i].from} to ${ours[i].to} cal BP, printed ${from} to ${to}`)
      })
    }
    const asBp = (list) => list.map((r) => r.map(bpOf))
    compare(want.bp ?? asBp(want.ad), got.two, '95.4%')
    if (want.one) compare(want.oneBp ? want.one : asBp(want.one), got.one, '68.3%')
  }
  check('calibration agrees with published OxCal IntCal20 ranges within 10 years', off, `${PUBLISHED.length} ages`)

  const wrong = []
  for (const [age, error] of [[-1, 30], [4500, 0], [4500, -5], [4500, 9000], [NaN, 30], [60000, 500], [50200, 300], [0, 20]])
    if (!calibrate(curve, age, error).refused) wrong.push(`${age} ± ${error} gets an answer`)
  const old = calibrate(curve, 49900, 600), young = calibrate(curve, 180, 40), middle = calibrate(curve, 4500, 30)
  if (!old.cutOld) wrong.push('49900 ± 600 is not marked as cut off')
  if (!young.cutYoung) wrong.push('180 ± 40 is not marked as cut off')
  if (middle.cutOld || middle.cutYoung) wrong.push('4500 ± 30 is marked as cut off')
  for (const [name, r] of [['4500', middle], ['49900', old]]) for (const [list, level] of [[r.one, 0.6827], [r.two, 0.9545]]) {
    const sum = list.reduce((a, g) => a + g.p, 0)
    if (Math.abs(sum - level) > 0.006) wrong.push(`${name}: the ranges add to ${sum}, not ${level}`)
  }
  check('impossible ages are refused and cut off results are marked', wrong)

  const conv = [], now = 2026
  const read = (text, field = 'year') => readDate(text, field, now)
  for (const [text, field, year] of [['10,000 BC', 'year', -10000], ['500 AD', 'year', 500], ['AD 500', 'bp', 500], ['1 B.C.', 'ago', -1], ['-500', 'year', -500], ['1950 ce', 'year', 1950],
    ['11.7 ka', 'bp', -9751], ['11.7 ka', 'year', -9751], ['11.7 ka b2k', 'year', -9701], ['1949 BP', 'year', 1], ['1950 BP', 'year', -1], ['0 BP', 'bp', 1950], ['-50', 'bp', 2000],
    ['26 years ago', 'year', 2000], ['c. 4,000 cal BP', 'year', -2051], ['2000 b2k', 'year', -1]]) {
    const r = read(text, field)
    if (r.year !== year) conv.push(`"${text}" in ${field}: ${r.year ?? r.refused}, expected ${year}`)
  }
  for (const text of ['0', '0 BC', 'AD 0', 'soon', '-500 BC', '4500 ± 30', '4500 14C BP', '1.5', '', 'ka']) if (!read(text).refused) conv.push(`"${text}" is accepted`)
  // Across the turn of the era, both ways.
  for (const [year, bp, ago, b2k] of [[-2, 1951, 2027, 2001], [-1, 1950, 2026, 2000], [1, 1949, 2025, 1999], [2, 1948, 2024, 1998]]) {
    const got = ['bp', 'ago', 'b2k'].map((s) => valueOf(s, year, now))
    if (String(got) !== String([bp, ago, b2k])) conv.push(`${year}: ${got}, expected ${[bp, ago, b2k]}`)
  }
  for (const year of [-100000, -10000, -2, -1, 1, 2, 500, 1950, 2000, now])
    for (const a of SCALES) for (const b of SCALES) {
      const there = read(String(valueOf(a, year, now)), a).year, again = read(String(valueOf(b, there, now)), b).year
      if (there !== year || again !== year) conv.push(`${year} by ${a} then ${b}: ${again}`)
    }
  check('conversions cross 1 BC and 1 AD with no year 0, and every pair returns', conv)

  const ui = []
  {
    const { context, page, errors } = await open('/research/dates/', { permissions: ['clipboard-read', 'clipboard-write'] })
    const value = (s) => page.inputValue(`#c-${s}`)
    await page.fill('#c-year', '1 BC')
    if (await value('bp') !== '1,950' || await value('b2k') !== '2,000') ui.push(`1 BC fills ${await value('bp')} BP and ${await value('b2k')} b2k`)
    await page.fill('#c-bp', '1949')
    if (await value('year') !== '1 AD') ui.push(`1949 BP fills ${await value('year')}`)
    await page.fill('#c-year', '0')
    if (!(await page.locator('#conv-error').innerText()).includes('no year 0') || await value('bp') !== '') ui.push('year 0 is not refused')
    await page.fill('#c-year', '10,000 BC')
    await page.fill('#r-age', '4500 ± 30 BP')
    if (await page.inputValue('#r-err') !== '30') ui.push('a pasted age with its error is not split')
    const query = new URL(page.url()).search
    if (query !== '?y=-10000&age=4500&err=30') ui.push(`the address is ${query}`)
    for (const [button, words] of [['#conv-copy', ['10,000 BC', 'BP (before 1950)', '?y=-10000']], ['#cal-copy', ['4500 ± 30 BP, calibrated with IntCal20', '95.4%', 'cal BC', '?age=4500&err=30', 'Human Timeline Project']]]) {
      await page.locator(button).press('Enter')
      await page.waitForFunction((b) => document.querySelector(b).textContent.startsWith('Copied'), button, { timeout: 2000 }).catch(() => ui.push(`${button} does not copy`))
      const text = await page.evaluate(() => navigator.clipboard.readText())
      for (const w of words) if (!text.includes(w)) ui.push(`${button} copied without "${w}": ${text}`)
    }
    await page.reload()
    await page.waitForSelector('#cal-chart svg')
    if (await value('year') !== '10,000 BC' || await page.inputValue('#r-age') !== '4500') ui.push('a shared address does not restore both calculators')
    const listed = await page.locator('.d-ranges li').count(), r = middle.one.length + middle.two.length
    if (listed !== r) ui.push(`${listed} ranges listed, ${r} computed`)
    await page.waitForFunction(() => document.getElementById('said').textContent.includes('95.4%'), null, { timeout: 2000 }).catch(() => ui.push('the result is not announced'))
    await page.fill('#r-age', '60000')
    if (await page.locator('#cal-out').isVisible() || !(await page.locator('#cal-error').innerText()).includes('older')) ui.push('an age past the curve still shows a result')
    await page.focus('#r-age')
    await page.keyboard.press('Tab')
    if (await page.evaluate(() => document.activeElement.id) !== 'r-err') ui.push('Tab does not go from the age to its error')
    ui.push(...errors)
    await context.close()
  }
  check('the dates page converts, calibrates, shares and copies', ui)

  const fit = []
  for (const [width, height] of [[1440, 900], [320, 640]]) {
    for (const query of ['', '?y=-10000&age=2450&err=30', '?age=49900&err=600']) {
      const { context, page, errors } = await open(`/research/dates/${query}`, { width, height })
      const tag = `/research/dates/${query} at ${width}`
      fit.push(...await audit(page, tag), ...errors)
      fit.push(...(await page.evaluate(() => {
        const out = [], svg = document.querySelector('#cal-chart svg')
        if (svg?.getBoundingClientRect().width) {
          const edge = svg.getBoundingClientRect(), boxes = [...svg.querySelectorAll('text')].map((t) => [t.textContent, t.getBoundingClientRect()])
          boxes.forEach(([t, r], i) => {
            if (r.left < edge.left - 1 || r.right > edge.right + 1) out.push(`"${t}" runs off the chart`)
            for (const [u, s] of boxes.slice(i + 1)) if (r.left < s.right && s.left < r.right && r.top + 3 < s.bottom && s.top + 3 < r.bottom) out.push(`"${t}" lies on "${u}"`)
          })
        }
        for (const e of document.querySelectorAll('main button, main input')) { const r = e.getBoundingClientRect(); if (r.width && r.height < 43.5) out.push(`a target ${Math.round(r.height)} px high`) }
        return out
      })).map((f) => `${tag}: ${f}`))
      await context.close()
    }
  }
  check('dates is axe clean, fits at 320 px and no chart label collides', fit)
}

await dates()

await browser.close()
await server.close()
console.log(failed ? `\n${failed} checks failed` : '\nall checks passed')
process.exit(failed ? 1 : 0)
