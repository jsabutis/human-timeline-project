import { defineConfig, type Plugin } from 'vite'
import { resolve } from 'node:path'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
// @ts-expect-error a plain script, shared with the command line
import { buildEvents, readEvents, DIR as EVENTS } from './scripts/events.mjs'
// @ts-expect-error a plain script, shared with the command line
import { readPeoples } from './scripts/peoples.mjs'
// @ts-expect-error a plain script, shared with the command line
import { readRoutes } from './scripts/routes.mjs'
// @ts-expect-error a plain script
import { downloads } from './scripts/downloads.mjs'
// @ts-expect-error a plain script, shared with the command line
import { spansFile } from './scripts/build-spans.mjs'
import { records, type Page } from './src/record/render'
import { SITE_URL } from './src/shared/site'
import { renderEvents, renderMethod, renderResearch, renderSubmit, renderHeader, renderMeta, renderFooter } from './src/shared/render'

const pages = {
  map: resolve(__dirname, 'index.html'),
  line: resolve(__dirname, 'line/index.html'),
  events: resolve(__dirname, 'events/index.html'),
  method: resolve(__dirname, 'method/index.html'),
  research: resolve(__dirname, 'research/index.html'),
  compare: resolve(__dirname, 'research/compare/index.html'),
  dates: resolve(__dirname, 'research/dates/index.html'),
  submit: resolve(__dirname, 'submit/index.html'),
  notfound: resolve(__dirname, '404.html'),
  // A template, not a page: recordPages() fills it for every entry and removes it.
  record: resolve(__dirname, 'record/index.html'),
}

/** Static HTML at build time: header, meta and the long-form pages. */
function staticPages(): Plugin {
  return {
    name: 'timeline-static',
    transformIndexHtml(html) {
      return html
        .replace(/<!--META:(\w+)-->/, (_, p) => renderMeta(p))
        .replace(/<!--HEADER:(\w+)-->/, (_, p) => renderHeader(p))
        .replace('<!--EVENTS-->', () => renderEvents(remainsOf(), json('data/kinds.json')))
        .replace('<!--METHOD-->', () => renderMethod())
        .replace('<!--RESEARCH-->', () => renderResearch(Object.entries(allDownloads()).map(([name, f]) => ({ name, bytes: Buffer.byteLength(f.body), count: f.count, unit: f.unit }))))
        .replace('<!--SUBMIT-->', () => renderSubmit())
        .replace('<!--FOOTER-->', () => renderFooter())
    },
  }
}

/** While developing, an edited event file rebuilds the list and reloads the pages. */
function watchEvents(): Plugin {
  return {
    name: 'timeline-events',
    configureServer(server) {
      server.watcher.add(EVENTS)
      server.watcher.on('all', (_, file) => {
        if (!file.startsWith(EVENTS)) return
        try { buildEvents(); server.restart() } catch (e) { server.config.logger.error((e as Error).message) }
      })
    },
  }
}

const json = (file: string) => JSON.parse(readFileSync(resolve(__dirname, file), 'utf8'))

/** The whole remains block of every record that has one, by id. The index needs the group and the site. */
const remainsOf = () => Object.fromEntries(readEvents().filter((e: { remains?: unknown }) => e.remains).map((e: { id: string; remains: unknown }) => [e.id, e.remains]))

/** Every record page, from the files as they are now. readEvents() gives early records too, so each has a page. */
const allRecords = () => records({
  events: readEvents(),
  peoples: readPeoples(),
  routes: readRoutes(),
  bibliography: json('data/bibliography.json'),
  states: json('public/map-data/states.json').entities.map((e: { name: string }) => e.name),
  kinds: json('data/kinds.json'),
})

/** The files on /research/, by name. */
const allDownloads = (): Record<string, { body: string; type: string; count: number; unit: string }> => downloads({
  events: readEvents(),
  peoples: readPeoples(),
  routes: readRoutes(),
  bibliography: json('data/bibliography.json'),
  kinds: json('data/kinds.json'),
})

/** Every address a search engine should know: the pages, then every record page. */
const sitemap = () => {
  const paths = ['/', '/line/', '/events/', '/research/', '/research/compare/', '/research/dates/', '/method/', '/submit/', ...allRecords().map((p) => p.path)]
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `<url><loc>${SITE_URL}${p}</loc></url>`).join('\n')}
</urlset>
`
}

/** The downloads and the sitemap: written into the build, and served at the same addresses in development. */
function dataFiles(): Plugin {
  let out = ''
  return {
    name: 'timeline-data',
    configResolved(config) { out = resolve(config.root, config.build.outDir) },
    writeBundle() {
      const dir = resolve(out, 'research/data')
      mkdirSync(dir, { recursive: true })
      for (const [name, f] of Object.entries(allDownloads())) writeFileSync(resolve(dir, name), f.body)
      writeFileSync(resolve(out, 'sitemap.xml'), sitemap())
      writeFileSync(resolve(out, 'map-data/spans.json'), spansFile(resolve(__dirname, 'public/map-data')))
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] === '/map-data/spans.json') return void res.setHeader('Content-Type', 'application/json').end(spansFile(resolve(__dirname, 'public/map-data')))
        const path = (req.url ?? '').split(/[?#]/)[0]
        try {
          const name = /^\/research\/data\/([a-z]+\.[a-z]+)$/.exec(path)?.[1]
          const file = name ? allDownloads()[name] : path === '/sitemap.xml' ? { body: sitemap(), type: 'application/xml' } : undefined
          if (!file) return next()
          res.setHeader('Content-Type', `${file.type}; charset=utf-8`)
          res.end(file.body)
        } catch (e) { next(e) }
      })
    },
  }
}

const fill = (template: string, page: Page) => template
  .replace('<!--RECORD:head-->', () => page.head)
  .replace('<!--RECORD:header-->', () => page.header)
  .replace('<!--RECORD:main-->', () => page.main)

/** /events/<id>/, /peoples/<id>/ and /routes/<id>/: one template, filled once Vite has named the CSS and scripts. */
function recordPages(): Plugin {
  const TYPES: Record<string, string> = { bib: 'application/x-bibtex', ris: 'application/x-research-info-systems', json: 'application/vnd.citationstyles.csl+json' }
  let out = ''
  return {
    name: 'timeline-records',
    configResolved(config) { out = resolve(config.root, config.build.outDir) },
    writeBundle() {
      const template = readFileSync(resolve(out, 'record/index.html'), 'utf8')
      for (const page of allRecords()) {
        const dir = resolve(out, `.${page.path}`)
        mkdirSync(dir, { recursive: true })
        writeFileSync(resolve(dir, 'index.html'), fill(template, page))
        for (const [name, body] of Object.entries(page.files)) writeFileSync(resolve(dir, name), body)
      }
      rmSync(resolve(out, 'record'), { recursive: true })
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const asked = /^(\/(?:events|peoples|routes)\/[a-z0-9-]+\/)([a-z0-9-]+\.(bib|ris|json))?(?:[?#].*)?$/.exec(req.url ?? '')
        if (!asked) return next()
        try {
          const [, path, file, ext] = asked
          const page = allRecords().find((p) => p.path === path)
          if (!page || (file && !page.files[file])) return next()
          const template = () => readFileSync(resolve(__dirname, 'record/index.html'), 'utf8')
          res.setHeader('Content-Type', `${file ? TYPES[ext] : 'text/html'}; charset=utf-8`)
          res.end(file ? page.files[file] : fill(await server.transformIndexHtml(path, template()), page))
        } catch (e) { next(e) }
      })
    },
  }
}

export default defineConfig({
  plugins: [staticPages(), watchEvents(), recordPages(), dataFiles()],
  build: { rollupOptions: { input: pages } },
})
