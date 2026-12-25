// Shoots public/og.png, the picture shown when someone shares a link, from the built map.
//   npm run build && npm run share-image
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ preview: { port: 0 }, logLevel: 'error' })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' })
// Finds and sites are many small dots, which turn to noise in a small preview.
await page.goto(`${server.resolvedUrls.local[0]}#y=1450`)
await page.waitForLoadState('networkidle')
await page.click('#btn-layers')
for (const layer of ['heritage', 'finds', 'routes']) await page.uncheck(`[data-layer="${layer}"]`)
await page.keyboard.press('Escape')
// A picture has no use for controls, so the map gets their room. The map measures the time bar, so
// that is made small instead of taken away.
await page.addStyleTag({ content: '.view, .nav { display: none !important; } .time { visibility: hidden; height: 16px !important; min-height: 0 !important; padding: 0 !important; overflow: hidden; } .dial-caption { display: none !important; } .dial { translate: 0 66px; } .credit > :nth-child(2) { visibility: hidden; } .site-head::after { content: "See who was alive at the same time, anywhere on Earth."; font: 500 21px/1.2 var(--sans); padding-top: 9px; } .brand-name { font-size: 30px !important; } .brand span:not(.brand-name) { font-size: 17px !important; margin-top: 8px !important; }' })
await page.setViewportSize({ width: 1200, height: 631 })
await page.setViewportSize({ width: 1200, height: 630 })
await page.mouse.move(2, 2)
await page.waitForTimeout(1200)
await page.screenshot({ path: new URL('../public/og.png', import.meta.url).pathname })
await browser.close()
await server.close()
console.log('wrote public/og.png')
