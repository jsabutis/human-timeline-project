// A citation as blocks: the words, then the address on its own line, so neither breaks the other badly.
// The address is literal text, so it is marked as code and may wrap anywhere.
// Shared by the build (render.ts) and the browser (record.ts).

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function citeHtml(text: string, url: string, link = false): string {
  const at = url ? text.lastIndexOf(url) : -1
  if (at < 0) return `<span class="ct">${esc(text)}</span>`
  const before = text.slice(0, at).trim(), after = text.slice(at + url.length)
  const address = link ? `<a href="${esc(url)}">${esc(url)}</a>` : esc(url)
  return `<span class="ct">${esc(before)}</span> <code class="ct-url">${address}${esc(after)}</code>`
}
