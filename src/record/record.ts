// The record pages work without this. It adds the Copy buttons, today's access date and line breaks.
import { keepLines, setLines } from '../shared/lines'
import { cite, linkOf, type Item, type Style } from '../shared/cite'
import { citeHtml } from './cite-html'
import '../shared/wipe'

const self = JSON.parse(document.getElementById('self')!.textContent!) as Item
const status = document.getElementById('copied')!
const two = (n: number) => String(n).padStart(2, '0')
const now = () => {
  const d = new Date()
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

for (const block of document.querySelectorAll<HTMLElement>('.style')) {
  const style = block.dataset.style as Style
  const out = block.querySelector<HTMLElement>('.cite-text')!
  const button = block.querySelector<HTMLButtonElement>('.copy')!
  const label = block.querySelector('h3')!.textContent!
  out.innerHTML = citeHtml(cite(self, style, now()), linkOf(self))
  button.hidden = false
  button.addEventListener('click', async () => {
    status.textContent = ''
    try {
      await navigator.clipboard.writeText(cite(self, style, now()))
      status.textContent = `${label} citation copied.`
      button.firstChild!.textContent = 'Copied'
      setTimeout(() => { button.firstChild!.textContent = 'Copy' }, 2000)
    } catch {
      // No clipboard here, so select the text for the reader to copy.
      getSelection()!.selectAllChildren(out)
      status.textContent = `${label} citation selected. Copy it with your keyboard.`
    }
  })
}

keepLines('.r-text p, .facts dd, .r-remains dd:not(.r-rel), .r-advice, .r-differ, .r-read, .ct, .passage p, .site-foot p, #reading .ref a')

// A closed passage has no width to measure, so it is set when it opens.
for (const d of document.querySelectorAll<HTMLDetailsElement>('.passage')) {
  d.addEventListener('toggle', () => d.open && setLines(...d.querySelectorAll<HTMLElement>('p')))
}
