import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startServer } from './server.mjs'

let s
before(async () => { s = await startServer() })
after(() => s.stop())

const HOST = { phone: 'sms.hubtel.com', email: 'api.resend.com' }
const sent = kind => s.calls.filter(c => c.host === HOST[kind])
const codeIn = kind => { const b = sent(kind).at(-1).body; return (b.content ?? b.subject).match(/^\d{6}/)[0] }
const flags = who => s.one('SELECT phone_verified AS phone, email_verified AS email FROM profiles WHERE id = ?', who.id)
const ask = async (who, kind) => { assert.deepEqual(await who.post('auth/confirm/send', { kind }), { ok: true }); return codeIn(kind) }
const otherThan = code => code === '000000' ? '000001' : '000000'

test('each contact is confirmed by its own code, sent to its own address', async () => {
  const ama = await s.join('Ama')
  const { phone } = await s.one('SELECT phone FROM profiles WHERE id = ?', ama.id)
  assert.deepEqual(await flags(ama), { phone: 0, email: 0 })
  const text = await ask(ama, 'phone')
  assert.deepEqual(sent('phone').at(-1).body.to, [phone.slice(1)])
  assert.ok((await ama.post('auth/confirm', { kind: 'email', code: text })).error)
  assert.deepEqual(await ama.post('auth/confirm', { kind: 'phone', code: text }), { ok: true })
  assert.deepEqual(await flags(ama), { phone: 1, email: 0 })
  const mail = await ask(ama, 'email')
  assert.deepEqual(sent('email').at(-1).body.to, [ama.email])
  const { from, html, text: words } = sent('email').at(-1).body
  assert.match(from, /no-reply@/)
  assert.ok([html, words].every(t => t.includes('support@kyemp3.store')))
  assert.ok(html.includes(`>${mail}<`) && words.includes(mail))
  assert.deepEqual(await ama.post('auth/confirm', { kind: 'email', code: mail }), { ok: true })
  assert.deepEqual(await flags(ama), { phone: 1, email: 1 })
  assert.ok((await ama.post('auth/confirm', { kind: 'email', code: mail })).error, 'works once')
  const n = sent('phone').length
  await ama.post('auth/confirm/send', { kind: 'phone' })
  assert.equal(sent('phone').length, n, 'nothing sent once confirmed')
})

test('wrong, borrowed, old and guest codes fail', async () => {
  const [kofi, esi] = [await s.join('Kofi'), await s.join('Esi')]
  const code = await ask(kofi, 'phone')
  await ask(esi, 'phone')
  if (codeIn('phone') !== code) assert.ok((await esi.post('auth/confirm', { kind: 'phone', code })).error)
  for (let i = 0; i < 5; i++) assert.match((await kofi.post('auth/confirm', { kind: 'phone', code: otherThan(code) })).error, /wrong/)
  assert.match((await kofi.post('auth/confirm', { kind: 'phone', code })).error, /wrong/, 'dead after five')
  const late = await ask(kofi, 'email')
  await s.run("UPDATE confirm_codes SET expires_at = '2020-01-01T00:00:00.000Z'")
  assert.match((await kofi.post('auth/confirm', { kind: 'email', code: late })).error, /expired/)
  const guest = s.person()
  assert.match((await guest.post('auth/confirm/send', { kind: 'phone' })).error, /sign in/i)
  assert.match((await guest.post('auth/confirm', { kind: 'phone', code })).error, /sign in/i)
  assert.ok((await kofi.post('auth/confirm/send', { kind: 'role' })).error)
  assert.deepEqual(await flags(kofi), { phone: 0, email: 0 })
  assert.ok((await kofi.q({ table: 'confirm_codes' })).error)
  for (const v of [{ phone_verified: true }, { email_verified: true }]) assert.ok((await kofi.change('profiles', [['id', 'eq', kofi.id]], v)).error)
})

test('texts to one number are limited', async () => {
  const yaw = await s.join('Yaw')
  for (let i = 0; i < 3; i++) await ask(yaw, 'phone')
  assert.match((await yaw.post('auth/confirm/send', { kind: 'phone' })).error, /Too many/)
})

test('a new number or email needs confirming again, and old codes and links die', async () => {
  const abena = await s.join('Abena')
  const old = await ask(abena, 'phone')
  await abena.change('profiles', [['id', 'eq', abena.id]], { phone: '0209990001' })
  assert.ok((await abena.post('auth/confirm', { kind: 'phone', code: old })).error)
  await abena.post('auth/confirm', { kind: 'phone', code: await ask(abena, 'phone') })
  await abena.post('auth/confirm', { kind: 'email', code: await ask(abena, 'email') })
  assert.deepEqual(await flags(abena), { phone: 1, email: 1 })
  await abena.change('profiles', [['id', 'eq', abena.id]], { phone: '020 999 0001', bio: 'same number' })
  assert.deepEqual(await flags(abena), { phone: 1, email: 1 })
  await s.person().post('auth/forgot', { login: abena.email })
  const token = JSON.stringify(sent('email').at(-1).body).match(/reset-password#([0-9a-f]+)/)[1]
  await abena.change('profiles', [['id', 'eq', abena.id]], { phone: '0209990002' })
  assert.ok((await abena.post('auth/email', { email: 'abena2@example.com', password: 'correct horse' })).ok)
  assert.deepEqual(await flags(abena), { phone: 0, email: 0 })
  assert.match((await s.person().post('auth/reset', { token, password: 'another one' })).error, /expired/)
})

test('signing in by text or resetting by email confirms that contact', async () => {
  const efua = await s.join('Efua')
  const { phone } = await s.one('SELECT phone FROM profiles WHERE id = ?', efua.id)
  await s.person().post('auth/send-code', { phone })
  assert.ok((await s.person().post('auth/code', { phone, code: codeIn('phone') })).user)
  assert.deepEqual(await flags(efua), { phone: 1, email: 0 })
  await s.person().post('auth/forgot', { login: efua.email })
  const token = JSON.stringify(sent('email').at(-1).body).match(/reset-password#([0-9a-f]+)/)[1]
  assert.ok((await s.person().post('auth/reset', { token, password: 'another one' })).user)
  assert.deepEqual(await flags(efua), { phone: 1, email: 1 })
})

test('an ID check needs both, but buying needs neither', async () => {
  const [boss, org, buyer] = [await s.join('Boss', 'admin'), await s.join('Org'), await s.join('Buyer')]
  const docs = { id_document_url: `/api/files/kyc/${org.id}/a.png`, selfie_url: `/api/files/kyc/${org.id}/b.png` }
  assert.match((await org.add('verification_requests', docs)).error, /phone number first/)
  await org.post('auth/confirm', { kind: 'phone', code: await ask(org, 'phone') })
  assert.match((await org.add('verification_requests', docs)).error, /email first/)
  await org.post('auth/confirm', { kind: 'email', code: await ask(org, 'email') })
  assert.equal((await org.add('verification_requests', docs)).status, 'pending')
  const pool = await s.openPool(org, boss)
  assert.equal((await s.order(buyer, pool)).error, undefined)
})
