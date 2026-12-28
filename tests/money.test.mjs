import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { startServer } from './server.mjs'

let s, admin, ama, kofi, yaw, organizer
before(async () => {
  s = await startServer()
  admin = await s.join('Admin', 'admin'); ama = await s.join('Ama'); kofi = await s.join('Kofi'); yaw = await s.join('Yaw'); organizer = await s.join('Organizer')
  await s.verify(organizer)
})
after(() => s?.stop())
beforeEach(() => { s.calls.length = 0; Object.assign(s.bank, { verify: 'pending', refundOk: true, saved: 'success', slow: 0, transfer: { status: true, data: { status: 'success', transfer_code: 'T' } } }) })

const statusOf = async (who, pool) => (await s.one('SELECT status FROM pool_contributions WHERE user_id = ? AND pool_id = ?', who.id, pool.id))?.status
const poolStatus = async pool => (await s.one('SELECT status FROM pools WHERE id = ?', pool.id)).status
const expire = pool => s.run("UPDATE pools SET deadline = '2020-01-01T00:00:00.000Z' WHERE id = ?", pool.id)
async function market(extra = {}, price = 50) {
  const m = await organizer.add('markets', { title: 'Sneakers', status: 'open', shipping_fee_ghs: 10, ...extra })
  const p = await organizer.add('market_products', { market_id: m.id, name: 'Shoe', unit_price: price, max_quantity: 10 })
  return { ...m, product: p.id }
}
const shop = (who, m, quantity = 1, extra = {}) => who.fn('market-checkout', { market_id: m.id, items: [{ market_product_id: m.product, quantity }], channel: 'card', ...extra })
const line = (who, m) => s.one('SELECT * FROM market_selections WHERE buyer_id = ? AND market_id = ?', who.id, m.id)

test('the buyer pays price + 3% + Paystack, and the pool fills on price alone', async () => {
  const pool = await s.openPool(organizer, admin)
  const a = await s.order(ama, pool)
  assert.equal(a.amount, 1208.06)
  assert.equal(s.calls.find(c => c.path === '/charge').body.amount, 120806)
  assert.equal(await s.pays(a.reference), 200)
  assert.equal(await statusOf(ama, pool), 'confirmed')
  assert.equal((await s.one('SELECT total_raised t FROM pool_stats WHERE pool_id = ?', pool.id)).t, 1150)
  assert.equal(await poolStatus(pool), 'open')
  await s.pays((await s.order(kofi, pool)).reference)
  assert.equal(await poolStatus(pool), 'confirmed_purchasing')
  assert.equal((await s.all("SELECT * FROM pool_status_history WHERE pool_id = ? AND to_status = 'confirmed_purchasing'", pool.id)).length, 1)
})

test('fake, altered and repeated messages do nothing extra', async () => {
  const pool = await s.openPool(organizer, admin)
  const { reference } = await s.order(ama, pool)
  const data = { reference, amount: 120806, metadata: { pool_id: pool.id, user_id: ama.id } }
  assert.equal(await s.paystackSays('charge.success', data, ''), 401)
  assert.equal(await s.paystackSays('charge.success', data, 'a'.repeat(128)), 401)
  assert.equal(await statusOf(ama, pool), 'pending')
  await s.pays(reference); await s.pays(reference); await s.pays(reference)
  assert.equal((await s.all('SELECT * FROM payments WHERE paystack_reference = ?', reference)).length, 1)
  assert.equal((await s.all("SELECT * FROM notifications WHERE user_id = ? AND type = 'payment_confirmed' AND pool_id = ?", ama.id, pool.id)).length, 1)
  assert.equal(s.refunds().length, 0)
})

test('MoMo numbers go to the right network', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 99 })
  for (const [phone, provider] of [['0201234567', 'vod'], ['0501234567', 'vod'], ['0271234567', 'atl'], ['+233 56 123 4567', 'atl'], ['0241234567', 'mtn'], ['233551234567', 'mtn']]) {
    await ama.fn('initiate-payment', { pool_id: pool.id, channel: 'mobile_money', phone })
    assert.equal(s.calls.at(-1).body.mobile_money.provider, provider, phone)
    assert.match(s.calls.at(-1).body.mobile_money.phone, /^0\d{9}$/)
  }
  assert.match((await ama.fn('initiate-payment', { pool_id: pool.id, channel: 'mobile_money', phone: '12' })).error, /valid Ghanaian/)
})

test('odd quantities, closed pools and past deadlines are refused before any charge', async () => {
  const pool = await s.openPool(organizer, admin)
  for (const units of [0.01, -1, 0, '2', 1e9, null]) assert.ok((await s.order(ama, pool, units)).error, String(units))
  await expire(pool)
  assert.match((await s.order(ama, pool)).error, /deadline/)
  assert.equal(s.calls.filter(c => c.path === '/charge').length, 0)
})

test('starting twice then paying the first one: that money goes back, once', async () => {
  const pool = await s.openPool(organizer, admin)
  const first = await s.order(ama, pool)
  await new Promise(r => setTimeout(r, 5))
  const second = await s.order(ama, pool)
  await s.pays(first.reference); await s.pays(first.reference)
  assert.deepEqual(s.refunds().map(r => [r.transaction, r.amount]), [[first.reference, 118450]])
  assert.equal(await statusOf(ama, pool), 'pending')
  await s.pays(second.reference)
  assert.equal(await statusOf(ama, pool), 'confirmed')
})

test('a payment for less than the order is not accepted', async () => {
  const pool = await s.openPool(organizer, admin)
  const { reference } = await s.order(ama, pool)
  await s.pays(reference, { amount: 100 })
  assert.notEqual(await statusOf(ama, pool), 'confirmed')
  assert.equal(s.refunds().length, 1)
})

test('cancelling refunds price + 3% to everyone, once', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 9 })
  const a = await s.order(ama, pool); await s.pays(a.reference)
  const b = await s.order(kofi, pool); await s.pays(b.reference)
  const c = await s.order(yaw, pool)
  s.bank.slow = 50
  const [x, y] = await Promise.all([1, 2].map(() => admin.fn('pool-status', { action: 'cancel', pool_id: pool.id })))
  assert.equal([x, y].filter(r => r.ok).length, 1)
  await Promise.all([s.tick(), s.tick()])
  assert.deepEqual(s.refunds().map(r => r.amount), [118450, 118450])
  assert.equal(await statusOf(yaw, pool), 'failed')
  // Yaw's MoMo prompt was still open, and he approves it now.
  await s.pays(c.reference)
  assert.equal(s.refunds().length, 3)
  assert.equal(await statusOf(yaw, pool), 'refunded')
  await s.paystackSays('refund.processed', { transaction_reference: a.reference, id: 1 })
  assert.equal(await statusOf(ama, pool), 'refunded')
  assert.match((await ama.fn('check-payment', { reference: a.reference })).error, /refunded/)
})

test('failed refunds are retried by the schedule', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 9 })
  const a = await s.order(ama, pool); await s.pays(a.reference)
  const b = await s.order(kofi, pool)
  s.bank.refundOk = false
  assert.equal((await admin.fn('pool-status', { action: 'cancel', pool_id: pool.id })).refunds.failed, 1)
  await s.pays(b.reference)
  assert.ok(await s.one("SELECT 1 FROM notifications WHERE user_id = ? AND type = 'refund_failed'", admin.id))
  s.bank.refundOk = true; s.calls.length = 0
  await s.tick(); await s.tick()
  assert.deepEqual(s.refunds().map(r => r.transaction).sort(), [a.reference, b.reference].sort())
})

test('expired pools: unfilled ones refund, filled ones go ahead', async () => {
  const empty = await s.openPool(organizer, admin); await s.pays((await s.order(ama, empty)).reference)
  const full = await s.openPool(organizer, admin); await s.pays((await s.order(ama, full, 1)).reference)
  await s.run('UPDATE pools SET moq_units = 1 WHERE id = ?', full.id)
  await expire(empty); await expire(full)
  await Promise.all([s.tick(), s.tick()])
  assert.equal(await poolStatus(empty), 'failed_refunded'); assert.equal(await poolStatus(full), 'confirmed_purchasing')
  assert.equal(s.refunds().length, 1)
})

test('the checkout page can confirm by itself, and failures are final', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 1 })
  const a = await s.order(ama, pool)
  assert.equal((await ama.fn('check-payment', { reference: a.reference })).status, 'pending')
  assert.ok((await kofi.fn('check-payment', { reference: a.reference })).error)
  s.bank.verify = 'success'
  assert.equal((await ama.fn('check-payment', { reference: a.reference })).status, 'success')
  assert.equal(await poolStatus(pool), 'confirmed_purchasing')
  assert.match((await s.order(ama, pool)).error, /not open/)
})

test('saved cards: kept only when asked, used only by their owner', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 9 })
  const card = { channel: 'card', authorization: { authorization_code: 'AUTH_1', reusable: true, last4: '4081', brand: 'visa' } }
  await s.pays((await ama.fn('initiate-payment', { pool_id: pool.id, channel: 'card' })).reference, card)
  assert.deepEqual(await ama.read('saved_payment_methods'), [])
  await s.pays((await kofi.fn('initiate-payment', { pool_id: pool.id, channel: 'card', save_card: true })).reference, card)
  assert.match(s.calls.find(c => c.path === '/transaction/initialize').body.callback_url, /\/pools\//)
  const [saved] = await kofi.read('saved_payment_methods')
  assert.equal(saved.last4, '4081'); assert.equal(saved.paystack_authorization_code, null)
  assert.ok(!JSON.stringify(await kofi.read('payments')).includes('AUTH_1'))
  const next = await s.openPool(organizer, admin, { moq_units: 9 })
  assert.match((await ama.fn('charge-card', { pool_id: next.id, payment_method_id: saved.id })).error, /not found/)
  assert.equal((await kofi.fn('charge-card', { pool_id: next.id, payment_method_id: saved.id })).status, 'success')
  assert.equal(await statusOf(kofi, next), 'confirmed')
  s.bank.saved = 'failed'
  const third = await s.openPool(organizer, admin)
  assert.equal((await kofi.fn('charge-card', { pool_id: third.id, payment_method_id: saved.id })).status, 'failed')
  assert.equal(await statusOf(kofi, third), 'failed')
  assert.ok((await kofi.fn('card-remove', { payment_method_id: saved.id })).ok)
})

test('payouts: price minus the transfer charge, never twice', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 1 })
  await s.pays((await s.order(ama, pool)).reference)
  await s.run("INSERT INTO payout_accounts (id, organizer_id, recipient_code, recipient_type, bank_code, account_number_masked) VALUES ('acct', ?, 'RCP', 'mobile_money', 'MTN', '0001')", organizer.id)
  const send = () => admin.fn('payout-transfer', { action: 'initiate', pool_id: pool.id, payout_account_id: 'acct' })
  assert.match((await send()).error, /purchased/)
  assert.ok((await organizer.fn('pool-status', { action: 'mark_purchased', pool_id: pool.id })).ok)
  s.bank.transfer = { status: true, data: { status: 'otp', transfer_code: 'TRF' } }; s.bank.slow = 50
  const both = await Promise.all([send(), send()])
  assert.equal(both.filter(r => r.ok).length, 1)
  const sent = s.calls.filter(c => c.path === '/transfer')
  assert.deepEqual(sent.map(c => c.body.amount), [114900])
  const ok = both.find(r => r.ok)
  assert.equal(ok.status, 'otp')
  assert.equal((await admin.fn('payout-transfer', { action: 'finalize', transfer_id: ok.transfer_id, otp: '123456' })).status, 'success')
  assert.match((await send()).error, /already/)
})

test('pickup: only staff hand out codes, only the buyer can use theirs', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 1 })
  await s.pays((await s.order(ama, pool)).reference)
  await organizer.fn('pool-status', { action: 'mark_purchased', pool_id: pool.id })
  const [{ id }] = await ama.read('pool_contributions', [['pool_id', 'eq', pool.id]])
  assert.ok((await ama.fn('fulfillment', { action: 'ready_pickup', contribution_id: id })).error)
  assert.ok((await admin.fn('fulfillment', { action: 'set_method', contribution_id: id, method: 'pickup' })).ok)
  const { pickup_code } = await admin.fn('fulfillment', { action: 'ready_pickup', contribution_id: id })
  assert.match(pickup_code, /^[A-HJ-NP-Z2-9]{6}$/)
  assert.ok((await kofi.fn('fulfillment', { action: 'verify_pickup', pool_id: pool.id, pickup_code })).error)
  assert.equal((await ama.fn('fulfillment', { action: 'verify_pickup', pool_id: pool.id, pickup_code })).fulfillment_status, 'delivered')
})

test('markets: pay, no double order, cancel refunds once', async () => {
  const m = await market()
  const o = await shop(ama, m, 2)
  assert.equal((await line(ama, m)).status, 'pending')
  await s.pays(o.reference, { channel: 'card' })
  assert.equal((await line(ama, m)).status, 'confirmed')
  assert.match((await shop(ama, m)).error, /already paid/)
  assert.ok((await shop(kofi, m, 11)).error); assert.ok((await shop(kofi, m, 0)).error)
  s.bank.slow = 50
  const { id } = await line(ama, m)
  const two = await Promise.all([1, 2].map(() => ama.fn('market-order', { selection_id: id, action: 'cancel' })))
  assert.equal(two.filter(r => r.ok).length, 1)
  assert.deepEqual(s.refunds().map(r => r.amount), [10300])
  assert.equal((await line(ama, m)).status, 'refunded')
})

test('markets: changing the quantity mid-payment never gets more for less', async () => {
  const m = await market()
  const o = await shop(ama, m, 1)
  const { id } = await line(ama, m)
  assert.ok((await ama.fn('market-order', { selection_id: id, action: 'edit', quantity: 10 })).ok)
  await s.pays(o.reference)
  assert.equal((await line(ama, m)).status, 'pending')
  assert.equal(s.refunds().length, 1)
})

test('markets: a refund Paystack refuses leaves the order in place', async () => {
  const m = await market()
  await s.pays((await shop(ama, m)).reference)
  s.bank.refundOk = false
  assert.ok((await ama.fn('market-order', { selection_id: (await line(ama, m)).id, action: 'cancel' })).error)
  assert.equal((await line(ama, m)).status, 'confirmed')
})

test('markets: closing shares out shipping, and late payments go back', async () => {
  const m = await market()
  await s.pays((await shop(ama, m, 1)).reference); await s.pays((await shop(kofi, m, 2)).reference)
  const late = await shop(yaw, m)
  assert.ok((await ama.fn('market-close', { market_id: m.id })).error)
  await s.run("UPDATE markets SET close_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", m.id)
  await Promise.all([s.tick(), s.tick()])
  const shares = await organizer.read('market_allocations')
  assert.deepEqual(shares.map(a => a.shipping_allocated).sort(), [3.33, 6.67])
  assert.equal((await line(ama, m)).status, 'paid')
  await s.pays(late.reference); await s.pays(late.reference)
  assert.equal((await line(yaw, m)).status, 'refunded')
  assert.equal(s.refunds().length, 1)
  assert.equal((await organizer.change('market_allocations', [['id', 'eq', shares[0].id]], { status: 'shipped' })).error, undefined)
  for (const { id } of shares) await ama.change('market_allocations', [['id', 'eq', id]], { status: 'paid' })
  assert.deepEqual((await s.all('SELECT status FROM market_allocations')).map(a => a.status).sort(), ['pending', 'shipped'])
})

test('markets: a closing that was cut short is finished by the schedule, once', async () => {
  const m = await market()
  await s.pays((await shop(ama, m)).reference)
  await s.run("UPDATE markets SET status = 'closed' WHERE id = ?", m.id)
  await Promise.all([s.tick(), s.tick()])
  const order = await line(ama, m)
  assert.equal(order.status, 'paid')
  assert.equal((await s.one('SELECT shipping_allocated n FROM market_allocations WHERE market_selection_id = ?', order.id)).n, 10)
  assert.equal((await s.all("SELECT * FROM notifications WHERE user_id = ? AND type = 'market_closed'", organizer.id)).length, 2)
})
