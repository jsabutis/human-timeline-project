// The form at /submit/ posts here (a Cloudflare Pages Function). A post must pass a honeypot
// field and a Turnstile check, then it is mailed to the maintainer through Resend. Nothing is
// stored or published. Secrets: TURNSTILE_SECRET_KEY, RESEND_API_KEY, SUBMIT_TO, SUBMIT_FROM.
// Without all four the form fails closed.

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const RESEND_URL = 'https://api.resend.com/emails'
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/
const KINDS = { wrong: 'Wrong date or claim', missing: 'Something missing', other: 'Something else' }
const PER_HOUR = 5

// Posts per address in the current hour. Lives in the isolate, so it is a per-instance cap.
const seen = new Map()
function overCap(ip, now = Date.now()) {
  const key = `${ip}:${Math.floor(now / 3600000)}`
  const n = (seen.get(key) ?? 0) + 1
  seen.set(key, n)
  if (seen.size > 5000) seen.clear()
  return n > PER_HOUR
}

const reply = (status, error) => Response.json(error ? { error } : { ok: true }, { status })

export async function handle(request, env, send = fetch) {
  let form
  try { form = await request.formData() } catch { return reply(400, 'bad') }
  const field = (name, max) => String(form.get(name) ?? '').trim().slice(0, max + 1)
  // A bot that fills every field fills the hidden one. It gets the same answer a person does.
  if (form.get('website')) return reply(200)

  const kind = KINDS[field('kind', 20)]
  const entry = field('entry', 300)
  const message = field('message', 5000)
  const source = field('source', 2000)
  const name = field('name', 120)
  const email = field('email', 254)
  if (!kind || message.length < 2 || message.length > 5000 || !source || source.length > 2000 || entry.length > 300) return reply(400, 'fields')
  if (email && (email.length > 254 || !EMAIL.test(email))) return reply(400, 'email')
  if (!env.TURNSTILE_SECRET_KEY || !env.RESEND_API_KEY || !env.SUBMIT_TO || !env.SUBMIT_FROM) return reply(503, 'off')

  const ip = request.headers.get('cf-connecting-ip') ?? ''
  if (overCap(ip)) return reply(429, 'cap')

  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: String(form.get('cf-turnstile-response') ?? '') })
  if (ip) body.set('remoteip', ip)
  try {
    const result = await (await send(SITEVERIFY_URL, { method: 'POST', body })).json()
    if (!result.success) return reply(403, 'check')
  } catch { return reply(502, 'send') }

  try {
    const response = await send(RESEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'User-Agent': 'htp-submit/1.0' },
      body: JSON.stringify({
        from: env.SUBMIT_FROM,
        to: [env.SUBMIT_TO],
        ...(email && { reply_to: email }),
        subject: `HTP ${kind}: ${entry || message}`.replace(/\s+/g, ' ').slice(0, 150),
        text: `${kind}\nEntry: ${entry || '(none)'}\nFrom: ${name || '(no name)'} ${email}\n\n${message}\n\nSource:\n${source}\n`,
      }),
    })
    if (!response.ok) {
      console.error(`submit send failed: ${response.status}`)
      return reply(502, 'send')
    }
  } catch { return reply(502, 'send') }
  return reply(200)
}

export const onRequestPost = ({ request, env }) => handle(request, env)
