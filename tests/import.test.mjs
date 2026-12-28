import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { startServer } from './server.mjs'

let s, admin, staff, ama, kofi, organizer, guest
before(async () => {
  s = await startServer()
  admin = await s.join('Admin', 'admin'); staff = await s.join('Staff', 'staff'); ama = await s.join('Ama'); kofi = await s.join('Kofi'); organizer = await s.join('Organizer'); guest = s.person()
  await s.verify(organizer)
})
after(() => s?.stop())
beforeEach(() => { s.calls.length = 0; s.bank.pages = {} })

const COSTS = { currency: 'USD', unit_price: 65, rate: 12.5, units: 10, freight_ghs: 1500, other_ghs: 200, duty_percent: 20, margin_percent: 10 }
const COLOURS = [{ name: 'Colour', values: ['Black', 'Red'] }, { name: 'Size', values: ['M', 'L'] }]
const buy = (who, pool, units, picks) => who.fn('initiate-payment', { pool_id: pool.id, units, picks, channel: 'mobile_money', phone: '0244000001' })
const draft = extra => ({ pool_type: 'product', title: 'Chair', deadline: new Date(Date.now() + 9e7).toISOString(), ...extra })
const told = (who, type) => s.all('SELECT * FROM notifications WHERE user_id = ? AND type = ? ORDER BY created_at', who.id, type)

test('the price is worked out from the costs, whatever price is sent with them', async () => {
  const pool = await s.openPool(organizer, admin, { costs: COSTS, unit_bulk_price: 1, price_per_participant: 1, moq_units: 3 })
  // (812.50 + 150) + 20% duty + 20 other = 1175, + 10% = 1292.50
  const saved = await s.one('SELECT * FROM pools WHERE id = ?', pool.id)
  assert.deepEqual([saved.price_per_participant, saved.unit_bulk_price, saved.moq_units], [1292.5, 1292.5, 10])
  const bad = { rate: 0, units: 2.5, unit_price: -1, duty_percent: 'x', margin_percent: -5, freight_ghs: null, currency: 'EUR' }
  for (const [key, value] of Object.entries(bad)) assert.ok((await organizer.add('pools', draft({ costs: { ...COSTS, [key]: value } }))).error, key)
  const cedis = await organizer.add('pools', draft({ costs: { ...COSTS, currency: 'GHS', rate: 0, unit_price: 12.3, freight_ghs: 0, other_ghs: 0, duty_percent: 0, margin_percent: 0 } }))
  assert.equal(cedis.price_per_participant, 12.3)
})

test('only the organizer and staff can see the costs', async () => {
  const pool = await s.openPool(organizer, admin, { costs: COSTS })
  const see = async who => (await who.read('pools', [['id', 'eq', pool.id]]))[0].costs
  assert.deepEqual(await see(organizer), COSTS)
  assert.deepEqual(await see(admin), COSTS)
  for (const who of [ama, guest]) assert.equal(await see(who), null)
  assert.ok((await ama.q({ table: 'pools', filters: [['costs', 'ilike', '%65%']] })).error)
  await s.pays((await buy(ama, pool, 1)).reference)
  assert.equal((await ama.read('pool_contributions', [], '*, pool:pools(*)'))[0].pool.costs, null)
})

test('buyers choose from what the pool has, and the organizer sees what to order', async () => {
  const pool = await s.openPool(organizer, admin, { options: COLOURS, moq_units: 6 })
  const wrong = [undefined, [], [{ choice: ['Black'], units: 2 }], [{ choice: ['Blue', 'M'], units: 2 }], [{ choice: ['Black', 'M'], units: 1 }], [{ choice: ['Black', 'M'], units: 3 }, { choice: ['Red', 'M'], units: -1 }], [{ choice: ['M', 'Black'], units: 2 }], [null]]
  for (const picks of wrong) assert.ok((await buy(ama, pool, 2, picks)).error, JSON.stringify(picks))
  assert.equal(s.calls.filter(c => c.path === '/charge').length, 0)
  await s.pays((await buy(ama, pool, 3, [{ choice: ['Black', 'M'], units: 1 }, { choice: ['Red', 'L'], units: 1 }, { choice: ['Black', 'M'], units: 1 }])).reference)
  await s.pays((await buy(kofi, pool, 1, [{ choice: ['Black', 'M'], units: 1 }])).reference)
  await buy(admin, pool, 1, [{ choice: ['Red', 'M'], units: 1 }])
  assert.deepEqual((await s.one('SELECT picks FROM pool_contributions WHERE user_id = ? AND pool_id = ?', ama.id, pool.id)).picks, JSON.stringify([{ choice: ['Black', 'M'], units: 2 }, { choice: ['Red', 'L'], units: 1 }]))
  // Paid orders only.
  assert.deepEqual((await organizer.post('rpc/kyemp3_pool_picks', { p_pool: pool.id })).data, [{ label: 'Black / M', units: 3 }, { label: 'Red / L', units: 1 }])
  for (const who of [ama, guest]) assert.ok((await who.post('rpc/kyemp3_pool_picks', { p_pool: pool.id })).error)
  for (const options of [[{ name: 'Colour', values: ['Red'] }], [{ name: '', values: ['a', 'b'] }], [{ name: 'Size', values: ['M', 'm'] }], 'Red']) assert.ok((await organizer.add('pools', draft({ options, unit_bulk_price: 5, moq_units: 2 }))).error, JSON.stringify(options))
})

test('an order is followed forwards only, by the right people, and buyers are told', async () => {
  const pool = await s.openPool(organizer, admin, { moq_units: 1 })
  const move = (who, stage, extra) => who.fn('pool-tracking', { pool_id: pool.id, stage, ...extra })
  assert.match((await move(organizer, 'shipped')).error, /once the order is placed/)
  await s.pays((await buy(ama, pool, 1)).reference)
  await organizer.fn('pool-status', { action: 'mark_purchased', pool_id: pool.id })
  const seen = async () => (await ama.read('pool_tracking', [['pool_id', 'eq', pool.id]])).map(t => t.stage).sort()
  assert.deepEqual(await seen(), ['ordered'])
  assert.equal((await told(staff, 'fulfillment_ready')).length, 0)
  for (const who of [ama, guest]) assert.ok((await move(who, 'shipped')).error)
  assert.ok((await ama.add('pool_tracking', { pool_id: pool.id, stage: 'ready' })).error)
  assert.ok((await move(organizer, 'lost')).error)
  assert.ok((await move(organizer, 'shipped', { expected_at: 'soon' })).error)
  assert.ok((await move(organizer, 'shipped', { note: 'By sea', expected_at: '2027-02-10' })).ok)
  assert.match((await told(ama, 'pool_tracking'))[0].body, /on its way to Ghana. By sea Expected in Ghana around 10 February/)
  assert.ok((await move(organizer, 'shipped', { note: 'Delayed a week', expected_at: '2027-02-17' })).ok)
  assert.equal((await s.one("SELECT note FROM pool_tracking WHERE pool_id = ? AND stage = 'shipped'", pool.id)).note, 'Delayed a week')
  // Skipping the port is fine, for goods that come by air.
  assert.ok((await move(staff, 'ready')).ok)
  assert.equal((await told(staff, 'fulfillment_ready')).length, 1)
  assert.match((await move(organizer, 'at_port')).error, /can't go back/)
  assert.deepEqual(await seen(), ['ordered', 'ready', 'shipped'])
})

test('one product is one request, with one vote each', async () => {
  const ask = (who, link, extra) => who.fn('request-product', { link, title: 'Air fryer', ...extra })
  const first = await ask(ama, 'https://www.alibaba.com/product-detail/Air-Fryer_1600123.html?spm=a27&tracelog=x')
  assert.equal(first.already, false)
  const second = await ask(kofi, 'Look at this! https://m.alibaba.com/product-detail/Air-Fryer_1600123.html#reviews')
  assert.deepEqual([second.id, second.already], [first.id, true])
  await ask(kofi, 'https://www.alibaba.com/product-detail/Air-Fryer_1600123.html')
  const votes = async () => (await guest.read('request_stats', [['request_id', 'eq', first.id]]))[0]?.vote_count
  assert.equal(await votes(), 2)
  assert.ok((await kofi.add('product_request_votes', { request_id: first.id })).error)
  assert.equal((await kofi.read('product_request_votes')).length, 1)
  await kofi.remove('product_request_votes', [['request_id', 'eq', first.id], ['user_id', 'eq', ama.id]])
  assert.equal(await votes(), 2)
  // Not yours to remove once somebody else wants it.
  await ama.remove('product_requests', [['id', 'eq', first.id]])
  assert.ok(await s.one('SELECT 1 FROM product_requests WHERE id = ?', first.id))
  assert.notEqual((await ask(ama, 'https://item.taobao.com/item.htm?id=1&spm=2')).id, (await ask(ama, 'https://item.taobao.com/item.htm?id=2')).id)
  for (const link of ['javascript:alert(1)', 'http://127.0.0.1/x', 'https://localhost/x', 'https://a.internal/x', 'https://shop.com:8080/x', 'https://u:p@shop.com/x', '', null, 5]) assert.ok((await ask(ama, link)).error, String(link))
  assert.ok((await ask(guest, 'https://shop.com/x')).error)
  assert.ok((await ama.add('product_requests', { title: 'x', link: 'javascript:alert(1)' })).error)

  // A pool for it: everyone who asked hears, and it opens again if that ends.
  const pool = await organizer.add('pools', draft({ unit_bulk_price: 500, price_per_participant: 500, moq_units: 5, request_id: first.id }))
  const link = async () => (await guest.read('product_requests', [['id', 'eq', first.id]]))[0].pool_id
  assert.equal(await link(), null)
  await admin.fn('pool-status', { action: 'approve', pool_id: pool.id })
  assert.equal(await link(), pool.id)
  for (const who of [ama, kofi]) assert.equal((await told(who, 'request_answered')).length, 1)
  assert.equal((await ask(admin, 'https://www.alibaba.com/product-detail/Air-Fryer_1600123.html')).pool_id, pool.id)
  assert.equal(await votes(), 2)
  await admin.fn('pool-status', { action: 'cancel', pool_id: pool.id })
  assert.equal(await link(), null)
  assert.ok((await organizer.add('pools', draft({ unit_bulk_price: 5, moq_units: 2, supplier_link: 'javascript:alert(1)' }))).error)
  assert.ok((await organizer.add('pools', draft({ unit_bulk_price: 5, moq_units: 2, request_id: 'nope' }))).error)
})

const MIC = `<html><head><meta property="og:title" content="[Hot Item] Mesh Office Chair &amp; Headrest"/><meta property="og:image" content="https://image.made-in-china.com/a.jpg"/><meta property="product:price:amount" content="57.0" /><meta property="product:price:currency" content="USD" /><script type="application/ld+json">{"@type":"Product","image":["https://image.made-in-china.com/a.webp","https://image.made-in-china.com/b.webp","https://image.made-in-china.com/b.webp","http://10.0.0.1/c.jpg"],"additionalProperty":[{"name":"Material","value":"Mesh &amp; steel"},{"name":"Load","value":"&gt;120kg"},{"name":"HS Code","value":"9401"},{"name":"Certification","value":"CE"},{"name":"Good quality","value":"Good quality"}]}</script></head><body>
<span class="swiper-money-container">US$65.00</span> <div class="swiper-unit-container">10-99 <span class="unit">Pieces</span></div>
<span class="swiper-money-container">US$1,057.00</span> <div class="swiper-unit-container">1,200+ <span class="unit">Pieces</span></div></body></html>`

test('a link fills in the name, picture and the price for the smallest order', async () => {
  const read = link => ama.fn('read-link', { link })
  s.bank.pages = {
    'x.en.made-in-china.com/product/A/China-Chair.html': MIC,
    'shop.com/p/lamp': '<script type="application/ld+json">{"@graph":[{"@type":"Product","name":"Desk lamp","image":["/lamp.jpg"],"offers":{"lowPrice":"3","highPrice":"9","priceCurrency":"USD"}}]}</script>',
    'shop.com/p/euro': '<meta name="og:title" content=\'Lamp\'><meta property="product:price:amount" content="9"><meta property="product:price:currency" content="EUR">',
    'www.alibaba.com/product-detail/2024-Wholesale-Mesh-Office-Chair_1601293143593.html': '<html><script>slide to verify</script></html>',
    'detail.1688.com/offer/610947572360.html': '<html>robot check</html>',
    'shop.com/moved': { status: 302, headers: { Location: 'http://127.0.0.1/secret' } },
    'shop.com/loop': { status: 302, headers: { Location: '/loop' } },
  }
  assert.deepEqual(await read('https://x.en.made-in-china.com/product/A/China-Chair.html'), {
    link: 'https://x.en.made-in-china.com/product/A/China-Chair.html', title: 'Mesh Office Chair & Headrest', image: 'https://image.made-in-china.com/a.jpg',
    price: 65, currency: 'USD', tiers: [{ from: 10, price: 65 }, { from: 1200, price: 1057 }], min_order: 10, blocked: false,
    details: [{ name: 'Material', value: 'Mesh & steel' }, { name: 'Load', value: '>120kg' }], images: ['https://image.made-in-china.com/b.jpg'],
  })
  const lamp = await read('https://shop.com/p/lamp')
  assert.deepEqual([lamp.title, lamp.image, lamp.price], ['Desk lamp', 'https://shop.com/lamp.jpg', 9])
  const euro = await read('https://shop.com/p/euro')
  assert.deepEqual([euro.title, euro.price, euro.currency], ['Lamp', null, null])
  const blocked = await read('https://www.alibaba.com/product-detail/2024-Wholesale-Mesh-Office-Chair_1601293143593.html')
  assert.deepEqual([blocked.blocked, blocked.title, blocked.price], [true, '2024 Wholesale Mesh Office Chair', null])
  assert.deepEqual([(await read('https://detail.1688.com/offer/610947572360.html')).title], [''])
  s.calls.length = 0
  assert.equal((await read('https://shop.com/moved')).blocked, true)
  assert.ok(!s.calls.some(c => c.host === '127.0.0.1'))
  assert.equal((await read('https://shop.com/loop')).blocked, true)
  assert.ok((await read('http://10.0.0.1/')).error)
  assert.ok((await guest.fn('read-link', { link: 'https://shop.com/p/lamp' })).error)
})

test('a pool keeps its product details and extra photos, tidied', async () => {
  const pool = await s.openPool(organizer, admin, { details: [{ name: ' Material ', value: 'Stainless   steel', x: 1 }], images: ['https://a.com/1.jpg', 'https://a.com/1.jpg', '/api/files/2.jpg'] })
  const [seen] = await guest.read('pools', [['id', 'eq', pool.id]])
  assert.deepEqual([seen.details, seen.images], [[{ name: 'Material', value: 'Stainless steel' }], ['https://a.com/1.jpg', '/api/files/2.jpg']])
  const plain = await s.openPool(organizer, admin, { details: [], images: [] })
  assert.deepEqual((await guest.read('pools', [['id', 'eq', plain.id]])).map(p => [p.details, p.images]), [[null, null]])
  const line = { name: 'a', value: 'b' }
  for (const extra of [{ details: 'Steel' }, { details: [{ name: 'Material', value: '' }] }, { details: [null] }, { details: Array(26).fill(line) }, { images: ['javascript:alert(1)'] }, { images: ['http://a.com/1.jpg'] }, { images: 'x' }, { images: Array.from({ length: 9 }, (_, n) => `https://a.com/${n}.jpg`) }]) {
    assert.ok((await organizer.add('pools', draft({ unit_bulk_price: 5, moq_units: 2, ...extra }))).error, JSON.stringify(extra).slice(0, 80))
  }
})
