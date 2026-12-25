// "Alive at the same time": where a label point sits on Earth, how far apart two of them are,
// and whom to show beside a subject. Plain code with no DOM, so node can check it
// (scripts/check-moments.mjs).

import { wellKnown } from '../data/moments.ts'

export type Continent = 'Africa' | 'Asia' | 'Europe' | 'North America' | 'South America' | 'Oceania'

export interface Living { i: number; name: string; x: number; y: number; area: number; people: boolean; sea: boolean }
export interface Contemporary { i: number; name: string; continent: Continent; km: number }

const DEG = Math.PI / 180

// Equal Earth, with the same constants as d3-geo, which projects the data.
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796
const M = Math.sqrt(3) / 2
const CENTER = 11

/** Inverse of the projection in scripts/build-map-data.mjs. The sheet width alone fixes the scale. */
export function lonLat(x: number, y: number, w: number, _h: number): [lon: number, lat: number] {
  // At the equator the sphere is 2π / (M * A1) raw units wide.
  const k = (w * M * A1) / (2 * Math.PI)
  const top = Math.PI / 3
  const north = top * (A1 + A2 * top ** 2 + top ** 6 * (A3 + A4 * top ** 2))
  const rx = (x - w / 2) / k, ry = north - y / k

  // Newton's method for the projection's inner angle.
  let l = ry, slope = A1
  for (let n = 0; n < 12; n++) {
    const l2 = l * l, l6 = l2 ** 3
    slope = A1 + 3 * A2 * l2 + l6 * (7 * A3 + 9 * A4 * l2)
    const step = (l * (A1 + A2 * l2 + l6 * (A3 + A4 * l2)) - ry) / slope
    l -= step
    if (Math.abs(step) < 1e-12) break
  }
  l = Math.max(-top, Math.min(top, l))
  const lon = (M * rx * slope) / Math.cos(l) / DEG + CENTER
  const lat = Math.asin(Math.max(-1, Math.min(1, Math.sin(l) / M))) / DEG
  return [((((lon + 180) % 360) + 360) % 360) - 180, lat]
}

type Line = [at: number, value: number][]

/** The value of a bent line at one point, held flat past its ends. Points run in rising order. */
function along(line: Line, at: number): number {
  if (at <= line[0][0]) return line[0][1]
  for (let i = 1; i < line.length; i++) {
    const [a, va] = line[i - 1], [b, vb] = line[i]
    if (at <= b) return va + ((vb - va) * (at - a)) / (b - a)
  }
  return line[line.length - 1][1]
}

// Africa's eastern edge as longitude by latitude: Suez, then down the Red Sea.
const RED_SEA: Line = [[12.4, 43.4], [16, 41.3], [20, 39], [24, 36.5], [27.7, 34.2], [30, 32.6], [31.7, 32.4]]
// The Greater Caucasus ridge and the Turkish straits, as latitude by longitude.
const CAUCASUS: Line = [[36.5, 44.9], [40, 43.6], [44.5, 42.7], [47, 41.9], [50, 40.5]]
const STRAITS: Line = [[26.1, 40], [26.8, 40.5], [29, 40.8]]

/** North edge of Africa: the Mediterranean, stretch by stretch from the Atlantic to Sinai. */
function africaNorth(lon: number): number {
  if (lon < -5.5) return 36
  if (lon < -2) return 35.9
  if (lon < 1) return 36.6
  if (lon < 11.5) return 37.6
  if (lon < 25) return 33.8
  return 31.7
}

function inAfrica(lon: number, lat: number): boolean {
  if (lat > 37.6) return false
  // South of the Gulf of Aden, with Madagascar and the islands of the Indian Ocean.
  if (lat < 12.4) return lon < (lat < 0 ? 65 : 52)
  return lat < africaNorth(lon) && lon < along(RED_SEA, lat)
}

function inEurope(lon: number, lat: number): boolean {
  if (lon < 26.1 || (lat < 35.7 && lon < 26.4)) return true
  // West of the Bosporus, which runs north from old Istanbul.
  if (lon < 29.03) return lat > along(STRAITS, lon)
  if (lon < 36.5) return lat > 43
  if (lon < 50) return lat > along(CAUCASUS, lon)
  // The Ural River and then the Ural Mountains.
  if (lat >= 51) return lon < 60
  return lat >= 47 && lon < 52 + (lat - 47) * 1.5
}

/** Simple regions, judged from the point alone. */
export function continentOf(lon: number, lat: number): Continent {
  // The Pacific: Australia, New Guinea, then the islands on both sides of the date line.
  if (lon >= 110 && lat < -11) return 'Oceania'
  if (lon >= 130.5 && lat < 25) return 'Oceania'
  if (lon <= -130 && lat < 30) return 'Oceania'
  if (lon < -95 && lat < 0) return 'Oceania'

  // Chukotka reaches past the date line.
  if (lon < -169 && lat > 60) return 'Asia'
  const iceland = lon > -25 && lon < -12 && lat > 62 && lat < 67.5
  const greenland = lon < -10 && lat > 59 && !iceland
  if (lon < -30 || greenland) {
    // South America starts past Panama and takes in the north coast down from Guajira.
    const south = lat < 7.2 || (lon > -77.6 && (lat < 11.8 || (lat < 12.6 && lon < -62)))
    return south && lon < -25 ? 'South America' : 'North America'
  }

  if (inAfrica(lon, lat)) return 'Africa'
  // The Azores, Iceland and Svalbard fall to Europe with the rest of the west.
  return inEurope(lon, lat) ? 'Europe' : 'Asia'
}

/** Great circle distance in kilometers. */
export function distanceKm(a: [number, number], b: [number, number]): number {
  const [lon1, lat1] = a, [lon2, lat2] = b
  const h = Math.sin(((lat2 - lat1) * DEG) / 2) ** 2
    + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(((lon2 - lon1) * DEG) / 2) ** 2
  return 2 * 6371.0072 * Math.asin(Math.min(1, Math.sqrt(h)))
}

type Place = [lon: number, lat: number]

// Capitals of states whose label point can land on another continent than their government.
// The label sits in the widest stretch of land, which for an empire is often far from home.
// One place per name for all its years. The few that ruled from another continent, or from far
// off, for some of them are in MOVES.
const CAPITALS: [Place, ...string[]][] = [
  [[12.5, 41.9], 'Roman Republic', 'Roman Empire', 'Kingdom of Italy'],
  [[28.95, 41.01], 'Eastern Roman Empire', 'Byzantine Empire', 'Latin Empire', 'Ottoman Empire'],
  [[37.62, 55.75], 'Tsardom of Russia', 'Union of Soviet Socialist Republics', 'Republics of the Soviet Union', 'Russian Federation'],
  [[30.32, 59.94], 'Russian Empire', 'Russian Republic'],
  [[-9.14, 38.72], 'Kingdom of Portugal', 'Portuguese Empire', 'Portuguese Republic', 'Estado Novo'],
  [[-3.7, 40.42], 'Spanish Empire', 'Second Spanish Republic'],
  [[-0.13, 51.51], 'British Empire', 'British Colonial Empire', 'English Colonial Empire'],
  [[2.35, 48.86], 'First French colonial empire', 'French Fifth Republic'],
  [[3.43, 46.12], 'Vichy France'],
  [[4.9, 52.37], 'Dutch Republic', 'Batavian Republic'],
  [[4.35, 50.85], 'Kingdom of Belgium'],
  [[12.57, 55.68], 'Denmark'],
  [[13.4, 52.52], 'Brandenburg-Prussia'],
  [[8.93, 44.41], 'Republic of Genoa'],
  [[47.5, 47.2], 'Golden Horde'],
  [[22.52, 40.76], 'Macedonian Empire'],
  [[26.81, 40.57], 'Kingdom of Lysimachus'],
  [[23.73, 37.98], 'Greek City-States'],
  [[-4.78, 37.89], 'Caliphate of Córdoba'],
  [[-7.99, 31.63], 'Almoravid Dynasty', 'Almohad Caliphate'],
  [[10.32, 36.85], 'Carthage'],
  [[29.92, 31.2], 'Ptolemaic Kingdom'],
  [[31.82, 30.79], 'Hyksos'],
  [[31.24, 30.04], 'Fatimid Caliphate', 'Mamluk Sultanate', 'Muhammad Ali Dynasty'],
  [[38.72, 14.13], 'Kingdom of Axum'],
  [[43.26, 35.46], 'Assyria'],
  [[35.2, 33.27], 'Phoenicia'],
  [[38.27, 34.55], 'Palmyrene Empire'],
  [[36.3, 33.51], 'Umayyad Caliphate'],
  [[44.37, 33.31], 'Abbasid Caliphate'],
  [[43.13, 36.34], 'Zengid Dynasty'],
  [[57.42, 23.39], 'Yarubid Dynasty'],
  [[79.83, 11.93], 'French India'],
  [[105.85, 21.03], 'French Indochina'],
  [[106.82, -6.13], 'Dutch East India Company', 'Dutch East Indies'],
  [[166.46, -22.28], 'New Caledonia'],
  [[-71.21, 46.81], 'New France'],
  [[-74.01, 40.71], 'New Netherland'],
]
const capitals = new Map(CAPITALS.flatMap(([place, ...names]) => names.map((name) => [name, place] as const)))

/** Seats held for part of a state's life: first year, last year, place. Other years use CAPITALS. */
const RIO: [number, number, Place] = [1808, 1820, [-43.18, -22.9]]
const MOVES: Record<string, [from: number, to: number, place: Place][]> = {
  // Bursa, then Edirne until Constantinople fell.
  'Ottoman Empire': [[1305, 1368, [29.06, 40.18]], [1369, 1452, [26.56, 41.68]]],
  // Damascus was lost in 750. What the map still shows after that is al-Andalus.
  'Umayyad Caliphate': [[751, 756, [-4.78, 37.89]]],
  // The court sailed from Lisbon ahead of Napoleon's army.
  'Kingdom of Portugal': [RIO],
  'Portuguese Empire': [RIO],
  // Mahdia, before Cairo was built.
  'Fatimid Caliphate': [[911, 972, [11.06, 35.5]]],
}

/** Where an entry belongs: its capital in that year when the tables have one, else its label point. */
export function homeOf(name: string, x: number, y: number, w: number, h: number, year?: number): [lon: number, lat: number] {
  const moved = year === undefined ? undefined : MOVES[name]?.find(([from, to]) => from <= year && to >= year)
  const capital = moved?.[2] ?? capitals.get(name)
  return capital ? [capital[0], capital[1]] : lonLat(x, y, w, h)
}

const ORDER: Continent[] = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania']
const fame = new Map(wellKnown.map((name, i) => [name, i]))
/** An island range is mostly water, so its outline says little about how much it matters. */
const SEA_CAP = 30_000
const size = (l: Living) => (l.sea ? Math.min(l.area, SEA_CAP) : l.area)

/**
 * One entry for each continent except the subject's, in a fixed order. States and peoples are
 * judged alike, and homeOf places both. On each continent the first living name on the wellKnown list wins, so a wide
 * empire cannot hide Nazca or Axum behind its size. With none of them alive, the largest wins,
 * counting sea outlines as small. Ties go by name, so the order of the input never matters.
 */
export function contemporaries(subject: Living, living: Living[], w: number, h: number, year?: number): Contemporary[] {
  const at = (l: Living) => homeOf(l.name, l.x, l.y, w, h, year)
  const from = at(subject)
  const own = continentOf(...from)
  const rank = (l: Living) => fame.get(l.name) ?? wellKnown.length
  const best = living
    .filter((l) => l.name !== subject.name)
    .sort((a, b) => rank(a) - rank(b) || size(b) - size(a) || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.i - b.i))

  const found = new Map<Continent, Contemporary>()
  for (const l of best) {
    const point = at(l)
    const continent = continentOf(...point)
    if (continent === own || found.has(continent)) continue
    found.set(continent, { i: l.i, name: l.name, continent, km: Math.round(distanceKm(from, point)) })
  }
  return ORDER.flatMap((c) => found.get(c) ?? [])
}
