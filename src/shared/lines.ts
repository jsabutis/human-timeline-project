// House rule (specs/knuth-plass.md): a wrapped line holds at least 5 words.
// For each block this measures the words, picks breaks by dynamic programming
// (least squared slack, every line >= MIN words), and inserts <br>s. If no legal
// multi-line layout exists, the block is set on one line, shrinking type if it must. Text
// that cannot do either, such as a long official name, gets the fewest short lines possible,
// or one cut line when its CSS says text-overflow: ellipsis.

const MIN = 5
const SAFE = 0.97
const ctx = document.createElement('canvas').getContext('2d')!

type Tok = { w: number; node: Text; end: number } // end: offset in node after the token

const originals = new WeakMap<HTMLElement, string>()

function tokens(el: HTMLElement): { toks: Tok[]; space: number } | null {
  const toks: Tok[] = []
  let space = 0
  let joined = false // previous text ended without whitespace: continue the token
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const cs = getComputedStyle(node.parentElement!)
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    const ls = parseFloat(cs.letterSpacing) || 0
    space = space || ctx.measureText(' ').width
    const re = /\S+/g
    const text = node.data
    let m: RegExpExecArray | null
    let first = true
    while ((m = re.exec(text))) {
      const w = ctx.measureText(m[0]).width + ls * m[0].length
      if (first && joined && m.index === 0 && toks.length) {
        const t = toks[toks.length - 1]
        t.w += w; t.node = node; t.end = m.index + m[0].length
      } else toks.push({ w, node, end: m.index + m[0].length })
      first = false
    }
    joined = text.length > 0 && !/\s$/.test(text)
  }
  return toks.length ? { toks, space } : null
}

/** Break positions (token indexes that start a new line), or null if infeasible. */
function solve(w: number[], space: number, W: number, soft = false): number[] | null {
  const n = w.length
  const best = new Array<number>(n + 1).fill(Infinity)
  const prev = new Array<number>(n + 1).fill(-1)
  best[0] = 0
  for (let i = 0; i < n; i++) {
    if (best[i] === Infinity) continue
    let len = -space
    for (let j = i; j < n; j++) {
      len += w[j] + space
      if (len > W) break
      const count = j - i + 1
      if (count < MIN && !soft) continue
      const last = j === n - 1
      // A short line costs more than any amount of slack, and more the shorter it is.
      const cost = best[i] + (last ? 0 : (W - len) ** 2) + Math.max(0, MIN - count) ** 2 * W * W
      if (!soft && n - (j + 1) > 0 && n - (j + 1) < MIN) continue
      if (cost < best[j + 1]) { best[j + 1] = cost; prev[j + 1] = i }
    }
  }
  if (best[n] === Infinity) return null
  const starts: number[] = []
  for (let k = n; k > 0; k = prev[k]) starts.unshift(prev[k])
  return starts.slice(1)
}

/** Back to the text as written. Writes only. */
function reset(el: HTMLElement) {
  if (originals.has(el)) el.innerHTML = originals.get(el)!
  else originals.set(el, el.innerHTML)
  el.style.removeProperty('white-space')
  el.style.removeProperty('font-size')
  el.removeAttribute('title')
  delete el.dataset.truncate
}

/** Measures, and returns the change to make. Reads only, so a page of blocks needs one layout and not one each. */
function plan(el: HTMLElement): (() => void) | null {
  const W = el.clientWidth * SAFE
  if (!W) return null
  const t = tokens(el)
  if (!t) return null
  const { toks, space } = t
  const total = toks.reduce((a, b) => a + b.w, 0) + space * (toks.length - 1)
  if (total <= el.clientWidth) return null // one line, nothing to do

  const css = getComputedStyle(el)
  const fs = parseFloat(css.fontSize)
  const cut = css.textOverflow === 'ellipsis'
  let starts: number[] | null = null
  let size = ''
  // try the measure at full size, then with type up to 12% smaller, or 20% before text is cut
  for (const k of cut ? [1, 0.96, 0.92, 0.88, 0.84, 0.8] : [1, 0.96, 0.92, 0.88]) {
    if (toks.length < MIN * 2) break
    starts = solve(toks.map(x => x.w * k), space * k, W)
    if (starts) { if (k < 1) size = `${(fs * k).toFixed(2)}px`; break }
  }
  if (!starts) {
    // short text: set it on one line, shrinking to fit. Text that may be cut shrinks less, so a list keeps one size
    if (total * (cut ? 0.85 : 0.8) <= W) return () => {
      el.style.whiteSpace = 'nowrap'
      el.style.fontSize = `${Math.max(11, Math.floor(fs * Math.min(1, W / total) * 10) / 10)}px`
    }
    if (cut) return () => {
      el.style.whiteSpace = 'nowrap'
      el.title = el.textContent!
      el.dataset.truncate = 'title' // cut on purpose: the title and the link hold the whole text
    }
    starts = solve(toks.map(x => x.w), space, W, true)
    if (!starts) return null
  }
  const breaks = starts.reverse()
  return () => {
    if (size) el.style.fontSize = size
    // insert breaks from the end so earlier offsets stay valid
    for (const s of breaks) {
      const before = toks[s - 1]
      const rest = before.node.splitText(before.end)
      rest.data = rest.data.replace(/^\s+/, '')
      rest.parentNode!.insertBefore(document.createElement('br'), rest)
    }
  }
}

export function setLines(...els: HTMLElement[]) {
  els.forEach(reset)
  els.map(plan).forEach(write => write?.())
}

/**
 * A source reads as the site over the page title. When the title cannot be broken into
 * lines of MIN words, the two run on as one text, which gives it more words to break.
 */
export function setCites(...els: HTMLElement[]) {
  for (const el of els.filter(el => el.classList.contains('run-on'))) { reset(el); el.classList.remove('run-on') }
  const parts = els.map(el => [...el.children] as HTMLElement[])
  setLines(...parts.flat())
  const long = els.filter((_, i) => parts[i].length > 1 && parts[i].some(p => p.title))
  for (const el of long) { ([...el.children] as HTMLElement[]).forEach(reset); el.classList.add('run-on') }
  setLines(...long)
}

/** Runs once the fonts are in, and again when the width changes. */
function keep(run: () => void) {
  document.fonts.ready.then(run)
  let last = innerWidth
  addEventListener('resize', () => {
    if (innerWidth === last) return
    last = innerWidth
    run()
    setTimeout(run, 0) // again once the new viewport has laid out
  })
  return run
}

export const keepLines = (selector: string, root: ParentNode = document) =>
  keep(() => setLines(...[...root.querySelectorAll<HTMLElement>(selector)]
    .filter(el => !el.closest('.sr-only') && (!el.querySelector('br') || originals.has(el)))))

export const keepCites = () => keep(() => setCites(...document.querySelectorAll<HTMLElement>('.source')))
