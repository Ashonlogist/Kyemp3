import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import { startServer } from './server.mjs'

let s, admin, ama, kofi, organizer
const confirm = who => s.run('UPDATE profiles SET phone_verified = 1 WHERE id = ?', who.id)
before(async () => {
  s = await startServer()
  admin = await s.join('Admin', 'admin'); ama = await s.join('Ama'); kofi = await s.join('Kofi'); organizer = await s.join('Organizer')
  for (const who of [ama, organizer]) await confirm(who)
})
after(() => s?.stop())
beforeEach(async () => { s.calls.length = 0; s.bank.zend = undefined; s.bank.transfer = { status: true, data: { status: 'success', transfer_code: 'T' } }; await s.run('DELETE FROM sms_messages') })

const texts = () => s.calls.filter(c => c.host === 'api.tryzend.com' && c.path === '/messages').map(c => c.body)
const retries = () => s.calls.filter(c => c.host === 'api.tryzend.com' && c.path.endsWith('/retry'))
const rows = () => s.all('SELECT * FROM sms_messages ORDER BY created_at')
const row = id => s.one('SELECT * FROM sms_messages WHERE id = ?', id)
const phoneOf = async who => (await s.one('SELECT phone FROM profiles WHERE id = ?', who.id)).phone
const at = n => new Date(Date.UTC(2027, 0, 1, 0, 0, n)).toISOString()

async function says(id, status, time = at(1), { secret = 'zend_pretend', extra = {} } = {}) {
  const body = JSON.stringify({ event: `message.${status}`, message_id: id, status, channel: 'sms', to: '+233244000001', timestamp: time, ...extra })
  const stamp = String(Date.now())
  const res = await s.send('/api/zend/webhook', { method: 'POST', body, headers: {
    'x-zend-timestamp': stamp, 'x-zend-signature-256': 'sha256=' + createHmac('sha256', secret).update(`${stamp}.${body}`).digest('hex') } })
  return res.status
}
async function paid(who, extra) {
  const pool = await s.openPool(organizer, admin, { moq_units: 99, ...extra })
  s.calls.length = 0
  assert.equal(await s.pays((await s.order(who, pool)).reference), 200)
  return pool
}

test('a payment is texted through Zend, and recorded without the number or words', async () => {
  const pool = await paid(ama)
  const [text] = texts()
  assert.equal(texts().length, 1)
  assert.deepEqual(text, { to: await phoneOf(ama), body: 'Kyemp3: Payment of GHS 1,208.06 received for "Rice". You\'re in the pool.', preferred_channels: ['sms'], sender_id: 'Kyemp3', priority: 'normal' })
  assert.equal(s.calls.find(c => c.host === 'api.tryzend.com').key, 'zend_key')
  const [saved] = await rows()
  assert.deepEqual([saved.user_id, saved.pool_id, saved.type, saved.status], [ama.id, pool.id, 'payment_confirmed', 'pending'])
  assert.ok(!JSON.stringify(saved).includes('1,208') && !JSON.stringify(saved).includes(text.to))
})

test('unconfirmed numbers and switched-off settings get no texts', async () => {
  await paid(kofi)
  assert.equal(texts().length, 0)
  await ama.q({ table: 'notification_preferences', op: 'upsert', onConflict: ['user_id', 'category', 'channel'], values: [{ category: 'payments', channel: 'sms', enabled: false }] })
  await paid(ama)
  assert.equal(texts().length, 0)
  await s.run('DELETE FROM notification_preferences WHERE user_id = ?', ama.id)
})

test('texts fit one message whatever the title', async () => {
  for (const [title, want] of [['Kɔkɔɔ “rice” – 25kg 🍚', /"Kokoo 'rice' - 25kg"/], ['🍚🍚', /"your order"/], ['Long '.repeat(50), /\.\.\."\. You're in the pool\.$/]]) {
    await paid(ama, { title })
    const { body } = texts()[0]
    assert.match(body, want)
    assert.ok(body.length <= 160 && /^[\x20-\x7e]+$/.test(body), body)
  }
})

test('only the chosen events are texted, and each names the pool', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 1 })
  assert.equal(texts().length, 0, 'approval is not texted')
  await s.pays((await s.order(ama, pool)).reference)
  assert.deepEqual(texts().map(t => t.body).slice(1), [
    'Kyemp3: "Rice" is full. The organizer is now buying the items.',
    'Kyemp3: Your pool "Rice" is full. Log in to confirm the purchase.',
  ])
  s.calls.length = 0
  assert.ok((await admin.fn('pool-status', { action: 'mark_purchased', pool_id: pool.id })).ok)
  assert.equal(texts().length, 0, 'purchased is not texted')
  const { id } = await s.one('SELECT id FROM pool_contributions WHERE pool_id = ?', pool.id)
  await admin.fn('fulfillment', { action: 'set_method', contribution_id: id, method: 'pickup' })
  const { pickup_code } = await admin.fn('fulfillment', { action: 'ready_pickup', contribution_id: id })
  assert.deepEqual(texts().map(t => t.body), [`Kyemp3: "Rice" is ready for pickup. Your code is ${pickup_code}.`])
  const [saved] = await rows().then(all => all.filter(r => r.type === 'order_ready_pickup'))
  assert.equal(saved.contribution_id, id)
  assert.ok(!JSON.stringify(saved).includes(pickup_code))
  await admin.fn('fulfillment', { action: 'delivered', contribution_id: id })
  assert.equal(texts().length, 1, 'handed over is not texted')
})

test('a refund is texted once, when it starts', async () => {
  const pool = await paid(ama)
  s.calls.length = 0
  assert.ok((await admin.fn('pool-status', { action: 'cancel', pool_id: pool.id, reason: 'No stock' })).ok)
  assert.equal(texts().length, 1)
  assert.match(texts()[0].body, /^Kyemp3: GHS [\d,]+\.\d\d for "Rice" is on its way back to the MoMo or card you paid with\.$/)
  const { paystack_reference } = await s.one('SELECT paystack_reference FROM pool_contributions WHERE pool_id = ?', pool.id)
  await s.paystackSays('refund.processed', { transaction_reference: paystack_reference })
  assert.equal(texts().length, 1)
})

test('market orders: paid and refunded', async () => {
  const m = await organizer.add('markets', { title: 'Sneakers', status: 'open', shipping_fee_ghs: 10 })
  const p = await organizer.add('market_products', { market_id: m.id, name: 'Shoe', unit_price: 50, max_quantity: 10 })
  const { reference } = await ama.fn('market-checkout', { market_id: m.id, items: [{ market_product_id: p.id, quantity: 1 }], channel: 'card' })
  await s.pays(reference)
  assert.match(texts()[0].body, /^Kyemp3: Payment of GHS [\d.]+ received for "Sneakers"\. Your order is confirmed\.$/)
  const { id } = await s.one('SELECT id FROM market_selections WHERE market_id = ?', m.id)
  const out = await ama.fn('market-order', { action: 'cancel', selection_id: id })
  assert.ok(out.ok, JSON.stringify(out))
  assert.equal(texts().length, 2)
  assert.match(texts()[1].body, /^Kyemp3: GHS [\d.]+ for "Sneakers" is on its way back/)
})

test('out for delivery is texted', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 1 })
  await s.pays((await s.order(ama, pool)).reference)
  await admin.fn('pool-status', { action: 'mark_purchased', pool_id: pool.id })
  const { id } = await s.one('SELECT id FROM pool_contributions WHERE pool_id = ?', pool.id)
  await admin.fn('fulfillment', { action: 'set_method', contribution_id: id, method: 'delivery' })
  s.calls.length = 0
  await admin.fn('fulfillment', { action: 'out_for_delivery', contribution_id: id, partner: 'Yango' })
  assert.deepEqual(texts().map(t => t.body), ['Kyemp3: "Rice" is out for delivery.'])
})

test('codes go out urgently, to unconfirmed numbers, and are not recorded', async () => {
  assert.deepEqual(await kofi.post('auth/confirm/send', { kind: 'phone' }), { ok: true })
  assert.equal(texts()[0].priority, 'urgent')
  assert.equal(texts()[0].to, await phoneOf(kofi))
  assert.equal((await rows()).length, 0)
  // Zend reports on every text, codes too. A dead code is never sent again.
  assert.equal(await says('code-1', 'failed'), 200)
  assert.equal(retries().length, 0)
})

test('fake reports are refused', async () => {
  await paid(ama)
  const [{ id }] = await rows()
  assert.equal(await says(id, 'delivered', at(1), { secret: 'wrong' }), 401)
  assert.equal((await s.send('/api/zend/webhook', { method: 'POST', body: '{}' })).status, 401)
  assert.equal((await row(id)).status, 'pending')
  assert.equal(await says(id, 'read'), 200, 'other events are ignored')
  assert.equal((await row(id)).status, 'pending')
})

test('reports in any order end on delivered', async () => {
  await paid(ama)
  const [{ id }] = await rows()
  assert.equal(await says(id, 'delivered', at(2)), 200)
  for (const [status, time] of [['sent', at(1)], ['sent', at(3)], ['failed', at(4)]]) await says(id, status, time)
  assert.equal((await row(id)).status, 'delivered')
  assert.equal(retries().length, 0)
})

test('the first failure is retried once, the second is final', async () => {
  await paid(ama)
  const [{ id }] = await rows()
  await Promise.all([says(id, 'failed', at(1)), says(id, 'failed', at(1))])
  await says(id, 'failed', at(1))
  assert.deepEqual(retries().map(c => c.path), [`/messages/${id}/retry`])
  assert.equal((await row(id)).status, 'pending', 'the same report again changes nothing')
  await says(id, 'sent', at(2))
  await says(id, 'failed', at(3), { extra: { error: '+233244000001 is off' } })
  const end = await row(id)
  assert.deepEqual([end.status, end.error, retries().length], ['failed', '(number) is off', 1])
  await says(id, 'delivered', at(4))
  assert.equal((await row(id)).status, 'delivered', 'it got there after all')
})

test('a report that beats our own record is kept', async () => {
  s.bank.zend = { early: 'failed', says }
  const pool = await paid(ama)
  const [saved] = await rows()
  assert.deepEqual([saved.user_id, saved.pool_id, saved.status, saved.retried], [ama.id, pool.id, 'pending', 1])
  assert.equal(retries().length, 1)
})

test('no credit: the payment still counts, and admins hear once', async () => {
  s.bank.zend = { refuse: 'Insufficient credits. Required: 0.020, Available: 0.015. Please purchase more credits.' }
  const pool = await paid(ama)
  await paid(ama)
  assert.equal((await s.one('SELECT status FROM pool_contributions WHERE pool_id = ?', pool.id)).status, 'confirmed')
  const saved = await rows()
  assert.deepEqual(saved.map(r => r.status), ['failed', 'failed'])
  assert.match(saved[0].error, /Insufficient credits/)
  assert.equal(retries().length, 0)
  assert.equal((await s.all("SELECT * FROM notifications WHERE user_id = ? AND type = 'sms_no_credit'", admin.id)).length, 1)
  await s.run("UPDATE auth_attempts SET at = '2020-01-01T00:00:00.000Z' WHERE key = 'sms-no-credit'")
  await paid(ama)
  assert.equal((await s.all("SELECT * FROM notifications WHERE user_id = ? AND type = 'sms_no_credit'", admin.id)).length, 2, 'and again the next day')
  s.bank.zend = { down: true }
  const other = await paid(ama)
  assert.equal((await s.one('SELECT status FROM pool_contributions WHERE pool_id = ?', other.id)).status, 'confirmed')
})

test('organizers hear about payouts, with or without the bank code', async () => {
  await s.run("INSERT INTO payout_accounts (id, organizer_id, recipient_code, recipient_type, bank_code, account_number_masked) VALUES ('acc', ?, 'RCP', 'mobile_money', 'MTN', '0001')", organizer.id)
  for (const status of ['success', 'otp']) {
    s.bank.transfer = { status: true, data: { status, transfer_code: 'T' } }
    const pool = await s.openPool(organizer, admin, { moq_units: 1 })
    await s.pays((await s.order(ama, pool)).reference)
    await admin.fn('pool-status', { action: 'mark_purchased', pool_id: pool.id })
    s.calls.length = 0
    const out = await admin.fn('payout-transfer', { action: 'initiate', pool_id: pool.id, payout_account_id: 'acc' })
    assert.ok(out.ok, JSON.stringify(out))
    if (status === 'otp') {
      assert.equal(texts().length, 0, 'not before the bank code')
      assert.ok((await admin.fn('payout-transfer', { action: 'finalize', transfer_id: out.transfer_id, otp: '1' })).ok)
    }
    assert.equal(texts().length, 1)
    assert.match(texts()[0].body, /^Kyemp3: Your payout of GHS [\d,]+\.\d\d for "Rice" is on its way\.$/)
  }
})

test('only staff can read the records, and nobody can write them', async () => {
  await paid(ama)
  const [{ id }] = await rows()
  assert.equal((await admin.read('sms_messages')).length, 1)
  for (const who of [ama, s.person()]) assert.ok(!(await who.read('sms_messages')).length)
  for (const who of [ama, admin]) {
    assert.ok((await who.add('sms_messages', { id: 'x', status: 'sent' })).error)
    assert.ok((await who.change('sms_messages', [['id', 'eq', id]], { status: 'sent' })).error)
  }
})

test('old records are cleared, along with loose ones and deleted accounts', async () => {
  const gone = await s.join('Gone')
  await confirm(gone)
  await paid(gone)
  const add = (id, user, days) => s.run("INSERT INTO sms_messages (id, user_id, status, created_at) VALUES (?, ?, 'sent', ?)", id, user, new Date(Date.now() - days * 86_400_000).toISOString())
  await add('old', ama.id, 91); await add('recent', ama.id, 89); await add('loose', null, 2); await add('fresh', null, 0)
  await s.tick()
  await s.run('DELETE FROM users WHERE id = ?', gone.id)
  assert.deepEqual((await rows()).map(r => r.id).sort(), ['fresh', 'recent'])
})
