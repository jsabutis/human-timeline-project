// Reads data/heritage-dates.json: the year each World Heritage site was built, or first lived in,
// carved or painted. The map shows a site from that year on. Natural sites are not in the file,
// because nobody built them, and the map shows them in every year.
//
//   name       the site's name, only so that people can read the file
//   from       the first year of the earliest date given for the site. Negative years are BC, and
//              there is no year 0. "12th century" is 1100, "late 12th century" is 1180
//   says       the words the year rests on, copied from UNESCO's short description
//   wikipedia  the English article the words come from, when UNESCO gives no usable date
//   estimate   true when neither gives a year, and "from" is our own reading of the period
import fs from 'node:fs'
import path from 'node:path'

export const FILE = path.resolve(import.meta.dirname, '../data/heritage-dates.json')
const FIELDS = ['name', 'from', 'says', 'wikipedia', 'estimate']

/** `sites` are { id, name, natural, text }, with the text as the map shows it. Throws with every problem found. */
export function readHeritageDates(sites) {
  const dates = JSON.parse(fs.readFileSync(FILE, 'utf8')), bad = []
  const known = new Map(sites.map((s) => [String(s.id), s]))
  for (const [id, d] of Object.entries(dates)) {
    const say = (s) => bad.push(`${id} ${d.name}: ${s}`), site = known.get(id)
    if (!site) { say('is not on the World Heritage List.'); continue }
    if (site.natural) say('is a natural site, which needs no date.')
    for (const k of Object.keys(d)) if (!FIELDS.includes(k)) say(`"${k}" is not a field. Use ${FIELDS.join(', ')}.`)
    if (!Number.isInteger(d.from) || !d.from || d.from > new Date().getFullYear()) say('"from" must be a whole year that has passed, and not 0.')
    if (!d.says?.trim()) say('"says" is missing.')
    else if (!d.wikipedia && !site.text.includes(d.says)) say('"says" is not in the UNESCO description. Copy it from there, or name the Wikipedia article.')
  }
  for (const s of sites) if (!s.natural && !dates[s.id]) bad.push(`${s.id} ${s.name}: has no entry. Add the year it was built to data/heritage-dates.json.`)
  if (bad.length) throw new Error(`data/heritage-dates.json:\n  ${bad.join('\n  ')}`)
  return dates
}
