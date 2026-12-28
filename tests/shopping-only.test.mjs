// Pools are for products. Nobody can open, join or pay into any other kind,
// even by calling the server directly, and old ones only ever end in refunds.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, test } from 'node:test'
import { startServer } from './server.mjs'

let s, admin, staff, organizer, ama, kofi, guest
before(async () => {
  s = await startServer()
  admin = await s.join('Admin', 'admin'); staff = await s.join('Staff', 'staff'); organizer = await s.join('Organizer'); ama = await s.join('Ama'); kofi = await s.join('Kofi'); guest = s.person()
  await s.verify(organizer)
})
after(() => s?.stop())
beforeEach(() => { s.calls.length = 0; Object.assign(s.bank, { verify: 'pending', refundOk: true }) })

const later = () => new Date(Date.now() + 9e7).toISOString()
/** One from before, put straight in the database. */
async function old(type, status = 'open') {
  const id = crypto.randomUUID()
  await s.run(`INSERT INTO pools (id, organizer_id, pool_type, title, status, deadline, price_per_participant, moq_units, instrument_name, price_per_unit, min_units_required, total_amount_needed, discounted_price, required_participants)
    VALUES (?, ?, ?, 'Old T-bill', ?, ?, 100, 1, 'T-bill', 100, 1, 100, 100, 1)`, id, organizer.id, type, status, later())
  return { id }
}
const orders = pool => s.all('SELECT * FROM pool_contributions WHERE pool_id = ?', pool.id)
const statusOf = async pool => (await s.one('SELECT status FROM pools WHERE id = ?', pool.id)).status
const asked = () => s.calls.filter(c => c.host === 'api.paystack.co').length

test('only product pools can be created', async () => {
  for (const who of [organizer, admin]) for (const pool_type of ['investment', 'service', 'INVESTMENT', 'product ', '', null, undefined, ['product']]) {
    assert.ok((await who.add('pools', { pool_type, title: 'X', deadline: later(), price_per_participant: 5, unit_bulk_price: 5, moq_units: 2 })).error, String(pool_type))
  }
  assert.ok((await organizer.add('pools', { pool_type: 'product', title: 'X', deadline: later(), price_per_participant: 5, moq_units: 2, instrument_name: 'T-bill' })).error)
  assert.equal((await s.one("SELECT COUNT(*) n FROM pools WHERE title = 'X'")).n, 0)
})

test('an old one cannot be approved, joined or paid into, by any way of paying', async () => {
  await s.run("INSERT INTO saved_payment_methods (id, user_id, paystack_authorization_code, last4) VALUES ('card-1', ?, 'AUTH_1', '4242')", ama.id)
  for (const type of ['investment', 'service']) {
    const waiting = await old(type, 'pending_approval')
    assert.match((await admin.fn('pool-status', { action: 'approve', pool_id: waiting.id })).error, /products only/)
    assert.equal(await statusOf(waiting), 'pending_approval')
    const pool = await old(type)
    for (const [name, body] of [['initiate-payment', { units: 1, channel: 'mobile_money', phone: '0244000001' }], ['initiate-payment', { units: 1, channel: 'card' }], ['charge-card', { units: 1, payment_method_id: 'card-1' }]]) {
      assert.match((await ama.fn(name, { pool_id: pool.id, ...body })).error, /isn't available/, `${type} ${name}`)
    }
    assert.deepEqual(await orders(pool), [])
  }
  assert.equal(asked(), 0, 'Paystack was never asked for money')
})

test('a payment that arrives late for an old one is sent back', async () => {
  const pool = await old('investment')
  await s.run("INSERT INTO pool_contributions (id, pool_id, user_id, amount, fee_ghs, processing_fee_ghs, units, status, paystack_reference) VALUES ('late', ?, ?, 100, 0, 0, 1, 'pending', 'late-ref')", pool.id, ama.id)
  await s.paystackSays('charge.success', { reference: 'late-ref', amount: 10000, metadata: { pool_id: pool.id, user_id: ama.id }, channel: 'mobile_money' })
  assert.equal((await orders(pool))[0].status, 'refunded')
  assert.equal(s.refunds().length, 1)
  assert.equal(await s.one("SELECT 1 FROM payments WHERE paystack_reference = 'late-ref'"), null)
  assert.equal(await statusOf(pool), 'open')
})

test('people already in an old one get their money back when it ends', async () => {
  for (const end of ['cancel', 'expire']) {
    const pool = await old('investment'), ref = `paid-${end}`
    await s.run('INSERT INTO pool_contributions (id, pool_id, user_id, amount, fee_ghs, processing_fee_ghs, units, status, paystack_reference) VALUES (?, ?, ?, 100, 3, 2.05, 1, \'confirmed\', ?)', ref, pool.id, kofi.id, ref)
    s.calls.length = 0
    if (end === 'cancel') assert.ok((await admin.fn('pool-status', { action: 'cancel', pool_id: pool.id })).ok)
    else { await s.run("UPDATE pools SET deadline = '2020-01-01T00:00:00.000Z' WHERE id = ?", pool.id); await s.tick() }
    assert.match(await statusOf(pool), /cancelled|failed_refunded/)
    assert.equal(s.refunds().length, 1, end)
  }
})

test('old ones are hidden, and their pages go to the homepage', async () => {
  const pool = await old('investment')
  for (const who of [guest, ama]) {
    assert.deepEqual(await who.read('pools', [['id', 'eq', pool.id]]), [])
    for (const path of [`/pools/${pool.id}`, `/pools/${pool.id}/join`, '/invest', '/investments', '/investment/abc', '/Investors/', '/investing']) {
      const res = await s.send(path, { redirect: 'manual' })
      assert.ok([301, 302].includes(res.status), path); assert.equal(res.headers.get('location'), 'https://kyemp3.test/')
    }
  }
  assert.equal((await staff.read('pools', [['id', 'eq', pool.id]])).length, 1)
  assert.ok(!(await (await s.send('/sitemap.xml')).text()).includes(pool.id))
  assert.equal((await s.send('/investigate', { redirect: 'manual' })).status, 404)
  const shop = await s.openPool(organizer, admin)
  assert.equal((await s.send(`/pools/${shop.id}`, { redirect: 'manual' })).status, 200)
})

test('the report lists investment pools, people and payments, and only reads', async () => {
  const sql = readFileSync('scripts/investment-pools-report.sql', 'utf8').replace(/^\s*--.*$/gm, '')
  assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|PRAGMA)\b/i)
  const rows = await s.all(sql)
  assert.ok(rows.length > 0 && rows.every(r => r.pool_type === 'investment'))
  assert.ok(rows.some(r => r.person === 'Kofi' && r.price_ghs === 100 && r.refunds))
})
