// Search, filter and export on the index. The page holds every row, so filtering only hides them.
import { setCites, setLines } from '../shared/lines'
import { matcher, parseYear, plain, readFilter, writeFilter, type Entry, type Filter } from './filter'

interface Row extends Entry { el: HTMLElement; id: string; sourced: boolean }

/** Call before lines.ts first runs: it reads the text as written. */
export function initSearch() {
  const form = document.querySelector<HTMLFormElement>('.find')
  if (!form) return
  const $ = <T extends Element>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!
  const all = <T extends Element>(s: string, root: ParentNode = document) => [...root.querySelectorAll<T>(s)]

  const rows: Row[] = all<HTMLElement>('.row').map((el) => {
    const d = el.dataset
    return {
      el,
      id: d.id!,
      text: plain([...all('.row-name, .row-desc, .row-when, .source > *', el).map((x) => x.textContent), d.find].join(' ')),
      from: Number(d.from ?? d.year),
      to: Number(d.to ?? d.year),
      major: el.classList.contains('is-major'),
      paper: 'paper' in d,
      disputed: 'disputed' in d,
      remains: 'remains' in d,
      sourced: !!el.querySelector('.row-src') || 'sourced' in d,
    }
  })
  const eras = all<HTMLElement>('.era').map((el) => {
    const link = $<HTMLAnchorElement>(`.eras-legend a[href="#${el.id}"]`)
    return { el, link, rows: all('.row', el), href: link.getAttribute('href')! }
  })

  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement
  const read = (): Filter => ({
    q: field('q').value, from: field('from').value, to: field('to').value,
    major: field('major').checked, paper: field('paper').checked, disputed: field('disputed').checked, remains: field('remains').checked,
  })
  const write = (f: Filter) => {
    for (const k of ['q', 'from', 'to'] as const) field(k).value = f[k]
    for (const k of ['major', 'paper', 'disputed', 'remains'] as const) field(k).checked = f[k]
  }

  // lines.ts keeps the first text it sees in an element, so each new message gets an element of its own.
  const say = (el: HTMLElement, message: string) => {
    if (el.textContent === message) return
    const line = document.createElement('span')
    line.textContent = message
    el.replaceChildren(...(message ? [line] : []))
    if (message) setLines(line)
  }

  let shown: Row[] = rows
  let timer = 0
  const events = (n: number) => `${n} ${n === 1 ? 'event' : 'events'}`

  /** What can wait until the typing pauses: the messages, the spoken count and the lines of the rows that came back. */
  const settle = (back: HTMLElement[]) => {
    const f = read()
    let bad = ''
    for (const k of ['from', 'to'] as const) {
      const year = parseYear(f[k])
      const why = typeof year === 'string' ? `${k === 'from' ? 'From' : 'To'} year is not used. ${year}` : ''
      field(k).setAttribute('aria-invalid', String(!!why))
      say($(`#find-${k}-error`), why)
      bad ||= why
    }
    const from = parseYear(f.from), to = parseYear(f.to)
    if (typeof from === 'number' && typeof to === 'number' && from > to) {
      bad = 'The From year is later than the To year.'
      say($('#find-to-error'), bad)
    }
    $('#find-said').textContent = [writeFilter(f) ? $('#find-count').textContent : `All ${events(rows.length)} shown`, bad].filter(Boolean).join('. ')
    setLines(...back.flatMap((el) => all<HTMLElement>('p, .row-name', el)), ...(shown.length ? [] : all<HTMLElement>('.find-none p')))
    setCites(...back.flatMap((el) => all<HTMLElement>('.source', el)))
  }

  let back = new Set<HTMLElement>()
  const apply = () => {
    const f = read()
    const on = writeFilter(f) !== ''
    const match = matcher(f)
    shown = rows.filter((r) => {
      const ok = match(r)
      if (ok && r.el.hidden) back.add(r.el)
      r.el.hidden = !ok
      return ok
    })
    for (const era of eras) {
      const n = era.rows.filter((r) => !(r as HTMLElement).hidden).length
      era.el.hidden = !n
      $('.c', era.link).textContent = events(n)
      if (n) era.link.setAttribute('href', era.href)
      else era.link.removeAttribute('href')
    }
    $('.ix-num').textContent = String(shown.length)
    $('.ix-word').textContent = shown.length === 1 ? 'event' : 'events'
    $('#find-count').textContent = on ? `${shown.length} of ${events(rows.length)}` : events(rows.length)
    $<HTMLElement>('.find-clear').hidden = !on
    $<HTMLElement>('.find-none').hidden = shown.length > 0
    const sourced = shown.some((r) => r.sourced)
    for (const b of all<HTMLButtonElement>('[data-export]')) b.disabled = b.dataset.export === 'csv' ? !shown.length : !sourced
  }

  const changed = () => {
    apply()
    history.replaceState(history.state, '', location.pathname + writeFilter(read()) + location.hash)
    clearTimeout(timer)
    timer = window.setTimeout(() => { settle([...back].filter((el) => !el.hidden)); back = new Set() }, 500)
  }

  const restore = () => {
    write(readFilter(location.search))
    apply()
    settle([...back].filter((el) => !el.hidden))
    back = new Set()
  }

  form.addEventListener('input', changed)
  form.addEventListener('submit', (e) => e.preventDefault())
  for (const b of all<HTMLButtonElement>('.find-clear, .find-none button')) {
    b.addEventListener('click', () => {
      write(readFilter(''))
      changed()
      field('q').focus()
    })
  }
  for (const b of all<HTMLButtonElement>('[data-export]')) {
    b.addEventListener('click', async () => {
      const ids = shown.map((r) => r.id)
      const note = $<HTMLElement>('#find-export-note')
      say(note, '')
      try {
        const { download } = await import('./export')
        await download(b.dataset.export as 'csv' | 'bib' | 'ris', ids)
      } catch {
        say(note, 'The file could not be made. Reload the page and try again.')
      }
    })
  }
  addEventListener('popstate', restore)

  form.hidden = false
  // A filter in the address is applied before the page is first laid out.
  restore()
}
