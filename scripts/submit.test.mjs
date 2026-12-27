import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle } from '../functions/api/submit.js'

const env = { TURNSTILE_SECRET_KEY: 's', RESEND_API_KEY: 'r', SUBMIT_TO: 'to', SUBMIT_FROM: 'from' }
const good = { kind: 'wrong', entry: 'Jericho', message: 'The year is off.', source: 'A paper' }
let ip = 0
const post = (fields) => {
  const body = new FormData()
  for (const [k, v] of Object.entries(fields)) body.set(k, v)
  return new Request('https://x/api/submit', { method: 'POST', body, headers: { 'cf-connecting-ip': String(ip) } })
}
const sender = (passes = true, ok = true) => {
  const mails = []
  const send = async (url, init) => {
    if (url.includes('siteverify')) return Response.json({ success: passes })
    mails.push(JSON.parse(init.body))
    return new Response('', { status: ok ? 200 : 500 })
  }
  return { send, mails }
}
const run = async (fields, s = sender(), e = env) => { ip++; return [(await handle(post(fields), e, s.send)).status, s.mails] }

test('a good post is mailed, with no reply address unless one is given', async () => {
  const [status, mails] = await run(good)
  assert.equal(status, 200)
  assert.equal(mails[0].subject, 'HTP Wrong date or claim: Jericho')
  assert.equal('reply_to' in mails[0], false)
  assert.equal((await run({ ...good, email: 'a@b.co' }))[1][0].reply_to, 'a@b.co')
})
test('bad fields, a failed check and missing secrets send nothing', async () => {
  for (const [fields, want, s, e] of [
    [{ ...good, source: '' }, 400],
    [{ ...good, kind: 'x' }, 400],
    [{ ...good, message: 'a'.repeat(5001) }, 400],
    [{ ...good, email: 'nope' }, 400],
    [good, 403, sender(false)],
    [good, 503, sender(), {}],
  ]) {
    const [status, mails] = await run(fields, s, e)
    assert.equal(status, want)
    assert.equal(mails.length, 0)
  }
})
test('a filled honeypot looks sent and sends nothing', async () => {
  const [status, mails] = await run({ ...good, website: 'spam' })
  assert.equal(status, 200)
  assert.equal(mails.length, 0)
})
test('a failed send is reported, and one address is capped', async () => {
  assert.equal((await run(good, sender(true, false)))[0], 502)
  ip = 999
  const statuses = []
  for (let i = 0; i < 6; i++) statuses.push((await handle(post(good), env, sender().send)).status)
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429])
})
