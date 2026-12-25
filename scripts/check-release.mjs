// Run before a release, not as part of a build: the site must have its real address.
//   npm run release-check
import fs from 'node:fs'
import path from 'node:path'
import { SITE_URL } from '../src/shared/site.ts'

const robots = fs.readFileSync(path.resolve(import.meta.dirname, '../public/robots.txt'), 'utf8')
const named = /^Sitemap:\s*(\S+)/m.exec(robots)?.[1]
const bad = []
if (new URL(SITE_URL).hostname.endsWith('.example')) bad.push(`SITE_URL is still the placeholder ${SITE_URL}. Set it in src/shared/site.ts.`)
if (named !== `${SITE_URL}/sitemap.xml`) bad.push(`public/robots.txt names ${named ?? 'no sitemap'}, expected ${SITE_URL}/sitemap.xml.`)
for (const b of bad) console.log(`FAIL ${b}`)
if (!bad.length) console.log('ok   the address is set, and robots.txt agrees')
process.exit(bad.length ? 1 : 0)
