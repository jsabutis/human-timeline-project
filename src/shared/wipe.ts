import gsap from 'gsap'

// Page change as a caliper jaw: a paper curtain with a red leading edge closes
// from the left, the next page loads under it, then it opens to the right.
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const curtain = document.createElement('div')
curtain.className = 'curtain'
curtain.setAttribute('aria-hidden', 'true')
document.body.appendChild(curtain)

const arriving = document.documentElement.classList.contains('wipe-in')
if (arriving && !reduced) {
  gsap.set(curtain, { clipPath: 'inset(0 0% 0 0)' })
  document.documentElement.classList.remove('wipe-in')
  gsap.to(curtain, { clipPath: 'inset(0 0 0 100%)', duration: 0.7, ease: 'expo.inOut', delay: 0.05 })
} else {
  document.documentElement.classList.remove('wipe-in')
  gsap.set(curtain, { clipPath: 'inset(0 100% 0 0)' })
}

addEventListener('pageshow', e => {
  if ((e as PageTransitionEvent).persisted) gsap.set(curtain, { clipPath: 'inset(0 100% 0 0)' })
})

document.addEventListener('click', e => {
  if (reduced || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const a = (e.target as Element).closest('a')
  if (!a || a.target || a.hasAttribute('download')) return
  const url = new URL(a.href, location.href)
  if (url.origin !== location.origin) return
  if (url.pathname === location.pathname) return // same page, hash only
  e.preventDefault()
  sessionStorage.setItem('wipe', '1')
  gsap.fromTo(curtain, { clipPath: 'inset(0 100% 0 0)' }, {
    clipPath: 'inset(0 0% 0 0)', duration: 0.5, ease: 'expo.in',
    onComplete: () => { location.href = url.href },
  })
})
