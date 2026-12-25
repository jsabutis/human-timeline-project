// A wiki is further reading and never a source. scripts/source-rank.mjs uses the same test. No
// browser or Node calls.
export const isWiki = (url: string) => /^https?:\/\/([a-z0-9-]+\.)*(wikipedia|wiktionary|wikiwand|wikidata|wikiversity|fandom|wikia)\.(org|com)\//i.test(url)

interface Link { title: string; url: string }

/** What is evidence, and what is only further reading, in the order given. */
export function split<T extends Link>(sources: T[], reading: Link[] = []): { sources: T[]; further: Link[] } {
  const further = [...sources.filter((s) => isWiki(s.url)), ...reading]
  return {
    sources: sources.filter((s) => !isWiki(s.url)),
    further: further.filter((r, i) => further.findIndex((o) => o.url === r.url) === i),
  }
}
