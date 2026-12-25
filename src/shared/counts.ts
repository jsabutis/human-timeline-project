// Numbers for the method page, read from the built map data so none is typed by hand.
// Runs only in Node, at build time, through render.ts and vite.config.ts.

// Declared here, for this file only, so the browser code under src/ gets no Node types.
declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: URL, encoding: 'utf8'): string }
}

function read<T>(name: string): T {
  try {
    const url = new URL(`../../public/map-data/${name}.json`, import.meta.url)
    return JSON.parse(process.getBuiltinModule('node:fs').readFileSync(url, 'utf8')) as T
  } catch (cause) {
    throw new Error(`The method page needs public/map-data/${name}.json. Run "npm run map-data" and "npm run map-layers" first.`, { cause })
  }
}

interface Route { name: string; kind: 'people' | 'forced' | 'trade'; certainty: 'good' | 'approximate' | 'disputed' }

function load() {
  const states = read<{ entities: unknown[]; records: [entity: number, from: number, to: number][] }>('states')
  const peoples = read<{ entities: unknown[] }>('peoples')
  const { routes } = read<{ routes: Route[] }>('routes')
  const heritage = read<{ sites: unknown[] }>('heritage')
  const heritageText = Object.values(read<{ text: Record<string, unknown[]> }>('heritage-text').text)
  const finds = read<{ dates: number; at: number[] }>('finds')
  const remains = read<{ remains: unknown[] }>('remains')
  const coast = read<{ first: number; steps: { until: number }[] }>('coast')
  const ice = read<{ first: number; steps: { from: number }[] }>('ice')
  const kind = (k: Route['kind']) => routes.filter((r) => r.kind === k).length
  return {
    states: states.entities.length,
    statesFrom: states.records.reduce((a, r) => Math.min(a, r[1]), Infinity),
    statesTo: states.records.reduce((a, r) => Math.max(a, r[2]), -Infinity),
    peoples: peoples.entities.length,
    movements: routes.length,
    migrations: kind('people'),
    forced: kind('forced'),
    trade: kind('trade'),
    disputed: routes.filter((r) => r.certainty === 'disputed').map((r) => r.name),
    sites: heritage.sites.length,
    sitesWikipedia: heritageText.filter((t) => typeof t[5] === 'string').length,
    sitesGuessed: heritageText.filter((t) => t[5] === 1).length,
    dates: finds.dates,
    places: finds.at.length / 2,
    remains: remains.remains.length,
    coastFrom: coast.first,
    coastStep: coast.steps[1].until - coast.steps[0].until,
    iceFrom: ice.first,
    iceStep: ice.steps[1].from - ice.steps[0].from,
  }
}

let cached: ReturnType<typeof load> | undefined

/** Each file is read once, on the first call. */
export const counts = () => (cached ??= load())
