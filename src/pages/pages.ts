import gsap from 'gsap'
import { keepCites, keepLines } from '../shared/lines'
import '../shared/wipe'
import { initSearch } from './search'

initSearch()

keepLines('main p:not(.era-span, .sr-only, .find-error, #find-count), .find-error > span, .keys dd, .row-name, .site-foot p')
keepCites()

// Hero intro: the scale is measured out first, then the type settles onto it.
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

if (!reduced) {
  const tl = gsap.timeline({ defaults: { ease: 'expo.out' } })
  const h1 = document.querySelector('main h1')
  const segs = document.querySelectorAll('.eras-seg')
  const rule = document.querySelector('.nf-ruler, .m-figures dl')
  if (h1) tl.from(h1, { clipPath: 'inset(0 0 100% 0)', yPercent: 18, duration: 1.1 })
  if (segs.length) tl.from(segs, { scaleX: 0, duration: 1, stagger: 0.07 }, 0.2)
  if (rule) tl.from(rule, { clipPath: 'inset(0 100% 0 0)', duration: 1.2 }, 0.15)
  tl.from('.ix-lede, .m-lede, .nf-lede, .eras-legend, .nf-actions', { y: 14, opacity: 0, duration: 0.9, stagger: 0.06 }, 0.35)
}
