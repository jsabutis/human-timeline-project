// Checks the built map page in a real browser: peoples on the land of a state, the panel that
// names them, the phone layout, and that "Save SVG" writes what the canvas shows.
//   npm run build && npm run page-check            serves dist itself
//   npm run page-check -- http://localhost:4173    or uses a server that is running
import fs from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { loadKinds, readEvents } from './events.mjs'

const server = process.argv[2] ? null : await preview({ preview: { port: 0 }, logLevel: 'error' })
const base = process.argv[2] ?? server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch({ channel: 'chrome' })

let failed = 0
const check = (name, bad, note = '') => {
  if (bad.length) failed++
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name}${note ? ` (${note})` : ''}`)
  for (const b of bad) console.log(`       ${b}`)
}

async function open(hash, width, height) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', acceptDownloads: true })
  const page = await context.newPage(), errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto(`${base}/#${hash}`)
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() => document.querySelectorAll('#alive li').length > 0)
  await page.waitForTimeout(500)
  return { context, page, errors }
}

// ── Shared land ───────────────────────────────────────────────────────────

const shared = [['cherokee', 1900, 'United States of America'], ['united-states-of-america', 1900, 'Cherokee'], ['sami', 1900, 'Russian Empire'], ['inca-empire', 1450, 'Aymara kingdoms'], ['nazca', 500, null]]
const lost = []
await Promise.all(shared.map(async ([who, year, mate]) => {
  const { context, page, errors } = await open(`y=${year}&who=${who}`, 1280, 800)
  const part = page.locator('.panel-part', { has: page.locator('h3', { hasText: 'On the same land' }) })
  const names = await part.locator('.row-name').allInnerTexts()
  if (mate ? !names.includes(mate) : names.length) lost.push(`${who} in ${year}: lists ${names.join(', ') || 'no one'}, expected ${mate ?? 'no one'}`)
  lost.push(...errors.map((e) => `${who}: ${e}`))
  await context.close()
}))
check('the panel names who shares the land', lost, `${shared.length} picks`)

// ── Further reading ──────────────────────────────────────────────────────

// A state, a people, a site and a route. None may list Wikipedia under "Sources".
const mixed = []
await Promise.all(['y=1900&who=russian-empire', 'y=-2500&who=caral-supe', 'y=1450&site=274', 'y=500'].map(async (hash) => {
  const { context, page, errors } = await open(hash, 1280, 800)
  const wrong = await page.$$eval('#panel .panel-part', (parts) => parts.flatMap((part) => {
    let under = ''
    return [...part.querySelectorAll('h3, h4, a.panel-source')].flatMap((e) => {
      if (e.tagName !== 'A') { under = e.textContent; return [] }
      return /wikipedia\.org/.test(e.href) && under !== 'Further reading' ? [e.href] : []
    })
  }))
  mixed.push(...wrong.map((w) => `${hash}: ${w} is not under Further reading`), ...errors.map((e) => `${hash}: ${e}`))
  await context.close()
}))
check('wikis in the panel are further reading, not sources', mixed, '4 panels')

// ── World Heritage in time ────────────────────────────────────────────────

// Machu Picchu was built about 1450. The Galápagos are natural, so they are always there.
const early = []
await Promise.all([1440, 1450].map(async (year) => {
  const { context, page, errors } = await open(`y=1450&site=274`, 1280, 800)
  if (!(await page.locator('#panel').innerText()).includes('1450 AD')) early.push('the panel does not say when Machu Picchu was built')
  await page.evaluate((y) => { location.hash = `y=${y}` }, year)
  await page.waitForTimeout(600)
  const picked = await page.evaluate(() => document.body.classList.contains('has-panel'))
  if (year === 1440 && picked) early.push('Machu Picchu stays picked in 1440')
  await page.evaluate((y) => { location.hash = `y=${y}&site=1` }, year)
  await page.waitForTimeout(600)
  if (!page.url().includes(`y=${year}&`)) early.push(`the Galápagos moved the year from ${year}`)
  await page.evaluate((y) => { location.hash = `y=${y}&site=274` }, year)
  await page.waitForTimeout(600)
  if (!page.url().includes('y=1450&')) early.push(`asked for in ${year}, Machu Picchu opens in ${page.url().split('#')[1]}`)
  early.push(...errors.map((e) => `${year}: ${e}`))
  await context.close()
}))
check('a World Heritage site opens only in a year when it stands', early, '3 addresses, 2 years')

// ── Human remains ─────────────────────────────────────────────────────────

// An address names remains by their file name in data/events. They open in a year when their mark shows.
const BONES = 'chagyrskaya-8-52000bc'
const bones = []
{
  const found = readEvents(undefined, { rank: false }).find((e) => e.id === BONES)
  const kicker = `${loadKinds()[found.remains.kind].one} remains`
  const read = (page) => page.evaluate(() => ({ title: document.getElementById('panel-title')?.textContent, kicker: document.querySelector('.panel-kicker').textContent, text: document.getElementById('panel').innerText, link: document.querySelector('#panel a.panel-record')?.getAttribute('href') }))
  const tell = (tag, r) => {
    if (r.title !== found.label) bones.push(`${tag}: the panel is titled "${r.title}", not "${found.label}"`)
    if (r.kicker !== kicker) bones.push(`${tag}: the panel says "${r.kicker}", not "${kicker}"`)
    if (!r.text.includes(found.remains.site) || !r.text.includes(`Found ${found.remains.found}`)) bones.push(`${tag}: the panel lacks the site or the year found`)
    if (r.link !== `/events/${BONES}/`) bones.push(`${tag}: the record link is ${r.link}`)
  }
  const near = await open(`y=-50000&e=${BONES}`, 1280, 800)
  tell('the address', await read(near.page))
  if (!near.page.url().includes(`y=-50000&e=${BONES}`)) bones.push(`the address became ${near.page.url().split('#')[1]}`)
  await near.page.keyboard.press('Escape')
  await near.page.waitForTimeout(300)
  if (near.page.url().includes('e=')) bones.push('closing the panel leaves e= in the address')
  bones.push(...near.errors)
  await near.context.close()

  // Asked for in a year when no mark shows, the remains open in their own year.
  const far = await open(`y=500&e=${BONES}`, 1280, 800)
  await far.page.waitForTimeout(600)
  if (!far.page.url().includes(`y=${found.year}&e=${BONES}`)) bones.push(`asked for in 500 AD, the remains open in ${far.page.url().split('#')[1]}`)
  bones.push(...far.errors)
  await far.context.close()

  // The search in the layers panel finds them by name.
  const search = await open('y=500', 1280, 800)
  await search.page.click('#btn-layers')
  await search.page.click('#btn-about')
  await search.page.fill('#find-site', found.label)
  await search.page.click('.results .panel-row')
  await search.page.waitForTimeout(600)
  tell('the search', await read(search.page))
  bones.push(...search.errors)
  await search.context.close()
}
check('human remains open from an address and from search, in a year when they show', bones, '3 ways in')

// ── Layout ────────────────────────────────────────────────────────────────

const covered = []
await Promise.all([[320, 568], [390, 844], [667, 375], [844, 390], [768, 1024]].map(async ([w, h]) => {
  const { context, page, errors } = await open('y=500', w, h)
  const r = await page.evaluate(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect()
    const time = box('.time'), head = box('.site-head')
    const wide = [...document.querySelectorAll('.credit span, .view .btn, .zoom .btn, .dial-caption')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.left < 0 || b.right > innerWidth) }).map((e) => e.textContent.trim().slice(0, 40))
    return { map: time.top - head.bottom, wide, scroll: document.documentElement.scrollWidth > innerWidth }
  })
  if (r.map < h * 0.42) covered.push(`${w} by ${h}: the map has ${Math.round(r.map)} of ${h} pixels`)
  if (r.wide.length || r.scroll) covered.push(`${w} by ${h}: past the edge: ${r.wide.join('; ') || 'the page itself'}`)
  covered.push(...errors.map((e) => `${w} by ${h}: ${e}`))
  await context.close()
}))
check('phones keep 42% of the height for the map, and nothing runs off', covered, '5 screens')

// ── Moments on the year control ───────────────────────────────────────────

const dotted = []
await Promise.all([[1440, 900], [768, 1024], [390, 844], [320, 568], [667, 375]].map(async ([w, h]) => {
  const { context, page, errors } = await open('y=640', w, h)
  const tag = `${w} by ${h}`, dots = page.locator('.moment')
  const at = await dots.evaluateAll((all) => all.map((d) => { const b = d.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2] }))
  if (at.length !== 8) dotted.push(`${tag}: ${at.length} dots`)
  at.forEach(([x, y], i) => at.slice(i + 1).forEach(([u, v]) => { if (Math.max(Math.abs(x - u), Math.abs(y - v)) < 22) dotted.push(`${tag}: two dots are too close to press apart`) }))
  for (let i = 0; i < at.length; i++) {
    const name = await dots.nth(i).getAttribute('aria-label')
    // On its side, a phone hides the dots while the panel is open.
    if (!await dots.nth(i).isVisible()) { await page.keyboard.press('Escape'); await page.waitForTimeout(100) }
    // The open panel can narrow the control, so each dot is found again.
    const b = await dots.nth(i).boundingBox()
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
    const title = await page.locator('#panel-title').innerText({ timeout: 2000 }).catch(() => 'nothing')
    if (!name.endsWith(`: ${title}`)) dotted.push(`${tag}: ${name} opens ${title}`)
    if (await page.locator('#dial-year').innerText() !== name.split(':')[0]) dotted.push(`${tag}: ${name} does not move the year`)
  }
  await page.keyboard.press('Escape')
  if (!await dots.nth(7).evaluate((d) => d === document.activeElement)) dotted.push(`${tag}: closing does not return to the dot`)
  // A drag that starts on a dot moves the year and opens nothing.
  await page.mouse.move(...at[2])
  await page.mouse.down()
  await page.mouse.move(at[2][0] + 30, at[2][1], { steps: 5 })
  await page.mouse.up()
  if (await page.locator('#panel').isVisible() || await page.locator('#dial-year').innerText() === '1200 BC') dotted.push(`${tag}: a drag from a dot does not move the year`)
  dotted.push(...errors.map((e) => `${tag}: ${e}`))
  await context.close()
}))
check('every moment is a dot that opens its own panel', dotted, '8 dots, 5 screens')

// ── Save SVG ──────────────────────────────────────────────────────────────

const views = [['y=500', 1440, 900], ['y=-20000', 1440, 900], ['y=1900&who=cherokee', 1440, 900], ['y=1450&site=274', 1440, 900], ['y=500', 390, 844], [`y=-50000&e=${BONES}`, 1440, 900]]
const differ = [], sizes = []
await Promise.all(views.map(async ([hash, w, h]) => {
  const { context, page, errors } = await open(hash, w, h)
  await page.click('#btn-export')
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('[data-format="svg"]')])
  const svg = fs.readFileSync(await file.path(), 'utf8')
  await page.mouse.move(2, 2)
  await page.waitForTimeout(200)
  const r = await page.evaluate(async (svg) => {
    if (new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror')) return { bad: 'not valid XML' }
    // An SVG shown as an image cannot use the page's fonts, so text is compared by its count.
    const names = (svg.match(/<text /g) ?? []).length
    const plain = svg.replace(/<text [^>]*>[^<]*<\/text>/g, '')
    const image = new Image()
    image.src = URL.createObjectURL(new Blob([plain], { type: 'image/svg+xml' }))
    await image.decode()
    const [, left, top] = /<g transform="translate\((-?[\d.]+) (-?[\d.]+)\)">/.exec(svg).map(Number)
    const height = Number(/<clipPath id="map-frame"><rect width="[\d.]+" height="([\d.]+)"/.exec(svg)[1])
    const pixels = (draw) => { const c = document.createElement('canvas'); c.width = image.width; c.height = height; const x = c.getContext('2d'); x.fillStyle = '#FAFAF8'; x.fillRect(0, 0, c.width, c.height); draw(x); return x.getImageData(0, 0, c.width, c.height).data }
    const a = pixels((x) => x.drawImage(image, 0, 0)), b = pixels((x) => x.drawImage(document.getElementById('world'), left, top))
    let off = 0
    for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 48) off++
    return { off: off / (a.length / 4), names, credits: /Natural Earth/.test(svg) }
  }, svg)
  const tag = `${hash} at ${w}`
  sizes.push(`${(svg.length / 1e6).toFixed(1)} MB`)
  if (r.bad) differ.push(`${tag}: ${r.bad}`)
  // Names are on the canvas only, so a small share always differs.
  else if (r.off > 0.05) differ.push(`${tag}: ${(r.off * 100).toFixed(1)}% of the pixels differ`)
  if (r.names < 3 || !r.credits) differ.push(`${tag}: the year, notes or credits are missing`)
  differ.push(...errors.map((e) => `${tag}: ${e}`))
  await context.close()
}))
check('Save SVG matches the canvas and carries its credits', differ, sizes.join(', '))

// The picked remains carry a red frame, which only the remains layer draws. With the layer off it is gone.
const frame = []
{
  const { context, page, errors } = await open(`y=-50000&e=${BONES}`, 1440, 900)
  const saved = async () => {
    await page.click('#btn-export')
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('[data-format="svg"]')])
    return fs.readFileSync(await file.path(), 'utf8')
  }
  // Credits wrap over several lines, so the lines are joined before looking for the words.
  const credited = (svg) => /Human remains: /.test(svg.replace(/<\/text>\s*<text [^>]*>/g, ' '))
  const on = await saved()
  if (!/stroke="#C4211A"/.test(on)) frame.push('the saved drawing has no red frame on the picked remains')
  if (!credited(on)) frame.push('the saved drawing does not credit the remains')
  await page.click('#btn-layers')
  await page.uncheck('[data-layer="finds"]')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  const off = await saved()
  if (/stroke="#C4211A"/.test(off) || credited(off)) frame.push('with Dated finds off, the saved drawing still holds the remains')
  if (off.length >= on.length) frame.push('the marks add nothing to the saved drawing')
  frame.push(...errors)
  await context.close()
}
check('Save SVG draws the marks of human remains', frame, '2 drawings')

// ── Other formats ─────────────────────────────────────────────────────────

const broken = []
{
  const { context, page, errors } = await open('y=500', 1440, 900)
  const starts = { png: '\x89PNG', jpeg: '\xff\xd8\xff', pdf: '%PDF-1.4', csv: 'name,kind,year' }
  for (const [format, head] of Object.entries(starts)) {
    await page.click('#btn-export')
    const [file] = await Promise.all([page.waitForEvent('download'), page.click(`[data-format="${format}"]`)])
    const bytes = fs.readFileSync(await file.path())
    if (!bytes.subarray(0, head.length).equals(Buffer.from(head, 'latin1')) || bytes.length < 500) broken.push(`${format}: ${bytes.length} bytes, wrong kind of file`)
  }
  broken.push(...errors)
  await context.close()
}
check('PNG, JPEG, PDF and CSV export', broken, '4 formats')

// ── Names ─────────────────────────────────────────────────────────────────

// A state's name may lie on its own land, on open sea or on blank land, never on another state.
const isState = new Set(JSON.parse(fs.readFileSync(new URL('../public/map-data/states.json', import.meta.url))).entities.map((e) => e.name))
const astray = []
let named = 0
await Promise.all([-1300, -200, 500, 800, 1450, 1900].map(async (year) => {
  const { context, page, errors } = await open(`y=${year}`, 1440, 900)
  // Marks and lines would answer the pointer before the land does.
  await page.click('#btn-layers')
  for (const layer of ['heritage', 'routes', 'finds']) await page.uncheck(`[data-layer="${layer}"]`)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(700)
  await page.click('#btn-export')
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('[data-format="svg"]')])
  const svg = fs.readFileSync(await file.path(), 'utf8')
  // Names sit inside the moved group, so their positions are those of the canvas.
  const at = await page.locator('#world').boundingBox()
  const plain = (t) => t.replace(/&amp;/g, '&').replace(/&apos;|&#39;/g, "'")
  const names = new Map([...svg.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].map((m) => [plain(m[2]), [Number(/\bx="(-?[\d.]+)"/.exec(m[1])?.[1]), Number(/\by="(-?[\d.]+)"/.exec(m[1])?.[1])]]).filter(([n]) => isState.has(n)))
  for (const [name, [x, y]] of names) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) { astray.push(`${name} in ${year}: no position in the SVG`); continue }
    await page.mouse.move(at.x + x, at.y + y)
    await page.waitForTimeout(40)
    const under = await page.evaluate(() => { const e = document.getElementById('cap-name'); return e.hidden ? '' : e.textContent })
    named++
    if (isState.has(under) && under !== name) astray.push(`${name} in ${year} lies on ${under}`)
  }
  if (names.size < 3) astray.push(`${year}: only ${names.size} states are named`)
  astray.push(...errors.map((e) => `${year}: ${e}`))
  await context.close()
}))
check('no state is named on the land of another', astray, `${named} names in 6 years`)

await browser.close()
await server?.close()
console.log(failed ? `\n${failed} checks failed` : '\nall checks passed')
process.exit(failed ? 1 : 0)
