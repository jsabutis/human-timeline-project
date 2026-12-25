// The words that stand for a state or people in a map address. The map, the record pages and the
// compare page share this, so their links agree. No browser or Node calls.

/**
 * Names become URL words. Two that read alike get a number, so the order matters: pass every
 * state of states.json and then every people, as the map holds them.
 */
export function slugsFor(names: string[]): string[] {
  const seen = new Map<string, number>()
  return names.map((name) => {
    const s = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    const k = (seen.get(s) ?? 0) + 1
    seen.set(s, k)
    return k > 1 ? `${s}-${k}` : s
  })
}
