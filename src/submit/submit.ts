import { keepLines } from '../shared/lines'
import '../shared/wipe'

keepLines('.m-lede, .m-text p, .s-help, .site-foot p')

const form = document.querySelector<HTMLFormElement>('#submit-form')!
const status = form.querySelector<HTMLElement>('.s-status')!
const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!
const entry = new URLSearchParams(location.search).get('entry')
if (entry) form.querySelector<HTMLInputElement>('#s-entry')!.value = entry

const ERRORS: Record<string, string> = {
  fields: 'Please fill in what you know and where it comes from.',
  email: 'That email address does not look right. Fix it or leave it empty.',
  check: 'The spam check did not pass. Wait for it to finish, then send again.',
  cap: 'That is a lot of messages at once. Please try again in an hour.',
}
const FAILED = 'Your message was not sent. It is still here, so please try again later.'

function say(text: string, error = false) {
  status.textContent = text
  status.classList.toggle('is-error', error)
}

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  button.disabled = true
  say('Sending your message now.')
  try {
    const res = await fetch('/api/submit', { method: 'POST', body: new FormData(form) })
    const { error } = (await res.json()) as { error?: string }
    if (res.ok) {
      form.reset()
      say('Thank you. Your message was sent to the person who keeps the site.')
    } else say(ERRORS[error ?? ''] ?? FAILED, true)
  } catch {
    say(FAILED, true)
  }
  button.disabled = false
  // A Turnstile token works once.
  ;(window as { turnstile?: { reset(): void } }).turnstile?.reset()
})
