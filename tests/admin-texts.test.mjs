import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { startServer } from './server.mjs'

let s, admin, staff, ama, kofi, yaw, organizer
const confirm = (who, yes = 1) => s.run('UPDATE profiles SET phone_verified = ? WHERE id = ?', yes, who.id)
before(async () => {
  s = await startServer()
  admin = await s.join('Admin', 'admin'); staff = await s.join('Staff', 'staff'); ama = await s.join('Ama'); kofi = await s.join('Kofi'); yaw = await s.join('Yaw'); organizer = await s.join('Organizer')
  for (const who of [ama, kofi, organizer]) await confirm(who)
})
after(() => s?.stop())
beforeEach(async () => { s.calls.length = 0; s.bank.sms = undefined; await s.run('DELETE FROM sms_sends'); await s.run('DELETE FROM sms_opt_outs') })

const texts = () => s.calls.filter(c => c.host === 'kebsend.com' && c.path.endsWith('/send-sms')).map(c => c.body)
const phone = async who => (await s.one('SELECT phone FROM profiles WHERE id = ?', who.id)).phone.slice(1)
const to = async (...who) => (await Promise.all(who.map(phone))).sort()
const got = () => texts().map(t => t.to).sort()
const call = (action, body, who = admin) => who.fn('text-members', { action, ...body })
const everyone = { kind: 'news', audience: 'everyone', body: 'We are closed on Friday.' }
const start = (body, id = crypto.randomUUID()) => call('start', { id, ...body })
async function sendAll(body) {
  const { people } = await call('preview', body)
  const out = await start({ ...body, people })
  if (out.error) return out
  return call('continue', { id: out.id })
}

test('news reaches confirmed numbers only, once each', async () => {
  const look = await call('preview', everyone)
  assert.deepEqual(look, { people: 3, left_out: { no_number: 0, unconfirmed: 3, confirmed: 0, opted_out: 0, reminded: 0 }, credits: 3, balance: 100 })
  assert.equal(texts().length, 0, 'looking sends nothing')
  const id = crypto.randomUUID()
  await Promise.all([start({ ...everyone, people: 3 }, id), start({ ...everyone, people: 3 }, id)])
  assert.equal((await start({ ...everyone, people: 3 }, id)).people, 3, 'the same send again is not a second one')
  const [done] = await Promise.all([1, 2, 3].map(() => call('continue', { id })))
  assert.equal(done.id, id)
  assert.deepEqual(got(), await to(ama, kofi, organizer))
  assert.ok(texts().every(t => t.message === 'Kyemp3: We are closed on Friday.'))
  const { sends } = await call('history')
  assert.deepEqual([sends.length, sends[0].sent, sends[0].waiting, sends[0].sent_by_name], [1, 3, 0, 'Admin'])
})

test('promotions leave out people who opted out, and say how to', async () => {
  assert.ok(!(await ama.q({ table: 'sms_opt_outs', op: 'upsert', onConflict: ['user_id'], values: [{ user_id: ama.id }] })).error)
  const promo = { ...everyone, kind: 'promo', body: 'Kyemp3: Rice is back “today” ₵5 off' }
  assert.equal((await call('preview', promo)).left_out.opted_out, 1)
  await sendAll(promo)
  assert.deepEqual(got(), await to(kofi, organizer))
  assert.equal(texts()[0].message, "Kyemp3: Rice is back 'today' GHS 5 off Opt out: kyemp3.test/profile")
  s.calls.length = 0
  await sendAll(everyone)
  assert.ok(got().includes(await phone(ama)), 'still gets news')
  await ama.remove('sms_opt_outs', [['user_id', 'eq', ama.id]])
  assert.equal((await call('preview', promo)).left_out.opted_out, 0)
})

test('opting out is yours alone', async () => {
  await kofi.q({ table: 'sms_opt_outs', op: 'insert', values: [{ user_id: ama.id }] })
  assert.deepEqual((await s.all('SELECT user_id FROM sms_opt_outs')).map(r => r.user_id), [kofi.id])
  assert.equal((await ama.read('sms_opt_outs')).length, 0)
  await ama.remove('sms_opt_outs', [['user_id', 'eq', kofi.id]])
  assert.equal((await s.all('SELECT * FROM sms_opt_outs')).length, 1)
})

test('unconfirmed numbers only ever get the fixed reminder, once a day', async () => {
  const people = { kind: 'confirm', audience: 'people', user_ids: [yaw.id, ama.id], body: 'Buy my things at evil.com' }
  assert.deepEqual((await call('preview', people)).left_out, { no_number: 0, unconfirmed: 0, confirmed: 1, opted_out: 0, reminded: 0 })
  await sendAll(people)
  assert.deepEqual(got(), await to(yaw))
  assert.equal(texts()[0].message, 'Kyemp3: Please confirm your number to get order updates by text: kyemp3.test/confirm Not you? Ignore this.')
  assert.deepEqual([(await call('preview', people)).people, (await call('preview', people)).left_out.reminded], [0, 1])
  assert.match((await start({ ...people, people: 0 })).error, /Nobody/)
  await s.run("UPDATE sms_sends SET created_at = '2020-01-01T00:00:00.000Z'")
  assert.equal((await call('preview', people)).people, 1)
})

test('one pool, or its organizers', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 99 })
  await s.pays((await s.order(kofi, pool)).reference)
  await s.order(ama, pool)
  s.calls.length = 0
  await sendAll({ ...everyone, audience: 'pool', pool_id: pool.id })
  assert.deepEqual(got(), await to(kofi), 'only people who paid')
  s.calls.length = 0
  await sendAll({ ...everyone, audience: 'organizers' })
  assert.deepEqual(got(), await to(organizer))
})

test('someone who opts out or changes number while waiting is skipped', async () => {
  const { id } = await start({ ...everyone, kind: 'promo', people: 3 })
  await s.run('INSERT INTO sms_opt_outs (user_id) VALUES (?)', ama.id)
  await confirm(kofi, 0)
  const done = await call('continue', { id })
  await confirm(kofi)
  assert.deepEqual([done.sent, done.skipped, done.waiting], [1, 2, 0])
  assert.deepEqual(got(), await to(organizer))
})

test('not enough credit: nothing starts, or the rest stops', async () => {
  s.bank.sms = { balance: 2 }
  assert.match((await start({ ...everyone, people: 3 })).error, /needs 3 credits and Kebsend has 2/)
  s.bank.sms = undefined
  const many = await Promise.all(Array.from({ length: 6 }, (_, i) => s.join(`Extra${i}`)))
  for (const who of many) await confirm(who)
  const { id } = await start({ ...everyone, people: 9 })
  s.bank.sms = { refuse: 'Insufficient credits', status: 402 }
  const done = await call('continue', { id })
  assert.deepEqual([done.failed, done.waiting], [9, 0])
  assert.ok(texts().length <= 4)
  const { failed } = await call('history')
  assert.equal(failed.length, 9)
  for (const who of many) await s.run('DELETE FROM users WHERE id = ?', who.id)
})

test('a closed tab: the schedule finishes, without repeating anyone', async () => {
  const { id } = await start({ ...everyone, people: 3 })
  await s.run("UPDATE sms_send_people SET status = 'sending', updated_at = '2020-01-01T00:00:00.000Z' WHERE user_id = ?", ama.id)
  await s.tick()
  assert.deepEqual(got(), await to(kofi, organizer))
  assert.equal((await s.one('SELECT status FROM sms_send_people WHERE send_id = ? AND user_id = ?', id, ama.id)).status, 'pending')
})

test('bad messages, stale counts and anyone but admins are refused', async () => {
  assert.match((await start({ ...everyone, people: 2 })).error, /just changed/)
  assert.match((await start({ ...everyone, body: ' 🍚 ', people: 3 })).error, /Write a message/)
  assert.match((await start({ ...everyone, body: 'x'.repeat(460), people: 3 })).error, /too long/)
  assert.equal((await call('preview', { ...everyone, body: 'x'.repeat(200) })).credits, 6)
  for (const who of [staff, ama, s.person()]) for (const action of ['preview', 'start', 'continue', 'history']) assert.ok((await call(action, { ...everyone, id: crypto.randomUUID(), people: 3 }, who)).error)
  for (const table of ['sms_sends', 'sms_send_people']) assert.ok((await admin.q({ table })).error)
  assert.equal(texts().length, 0)
})
