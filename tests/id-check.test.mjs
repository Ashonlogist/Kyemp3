import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { clearIdPhotos } from '../worker/lib/id-photos.ts'
import { startServer } from './server.mjs'

let s, admin, staff, ama, kofi
before(async () => {
  s = await startServer()
  admin = await s.join('Admin', 'admin'); staff = await s.join('Staff', 'staff'); ama = await s.join('Ama'); kofi = await s.join('Kofi')
  await s.run('UPDATE profiles SET phone_verified = 1, email_verified = 1')
})
after(() => s?.stop())

const photo = async who => (await (await who.raw('/api/files/kyc', new Uint8Array([1, 2, 3]), { 'Content-Type': 'image/jpeg' })).json()).url
const apply = async who => who.add('verification_requests', { id_document_url: await photo(who), selfie_url: await photo(who) })
const profile = who => s.one('SELECT kyc_status AS kyc, is_verified AS badge, verification_level AS level FROM profiles WHERE id = ?', who.id)
const decide = (id, approve, reason, who = admin) => who.fn('review-id', { request_id: id, approve, reason })
const newPool = who => who.add('pools', { pool_type: 'product', title: 'Rice', deadline: '2030-01-01', price_per_participant: 5, unit_bulk_price: 5, moq_units: 2 })
const newMarket = who => who.add('markets', { title: 'Shoes', status: 'open' })

test('selling needs an ID check, whatever the page allows', async () => {
  for (const make of [newPool, newMarket]) assert.match((await make(ama)).error, /permission/)
  for (const make of [newPool, newMarket]) assert.ok((await make(admin)).id)
})

test('rejected: they get the reason and can try again, one at a time', async () => {
  const first = await apply(ama)
  assert.equal((await profile(ama)).kyc, 'pending')
  assert.ok((await apply(ama)).error, 'one at a time')
  assert.match((await decide(first.id, false, ' ')).error, /Say why/)
  assert.ok((await decide(first.id, false, 'The photo is blurry')).ok)
  assert.deepEqual(await profile(ama), { kyc: 'rejected', badge: 0, level: 'none' })
  assert.equal((await ama.read('verification_requests', [], 'admin_notes'))[0].admin_notes, 'The photo is blurry')
  const { body } = await s.one("SELECT body FROM notifications WHERE user_id = ? AND type = 'verification_rejected'", ama.id)
  assert.equal(body, 'The photo is blurry. You can send new photos.')
  assert.equal((await apply(ama)).status, 'pending')
})

test('approved once, keeping a higher badge, and then they can sell', async () => {
  const { id } = await s.one("SELECT id FROM verification_requests WHERE user_id = ? AND status = 'pending'", ama.id)
  assert.ok((await decide(id, true)).ok)
  assert.match((await decide(id, false, 'No')).error, /already decided/)
  assert.deepEqual(await profile(ama), { kyc: 'verified', badge: 1, level: 'blue' })
  for (const make of [newPool, newMarket]) assert.ok((await make(ama)).id)
  assert.ok((await apply(ama)).error, 'nothing left to check')
  await s.run("UPDATE profiles SET verification_level = 'gray' WHERE id = ?", kofi.id)
  assert.ok((await decide((await apply(kofi)).id, true)).ok)
  assert.equal((await profile(kofi)).level, 'gray')
})

test('only admins decide, and only through the review', async () => {
  const esi = await s.join('Esi')
  await s.run('UPDATE profiles SET phone_verified = 1, email_verified = 1 WHERE id = ?', esi.id)
  const { id } = await apply(esi)
  for (const who of [esi, staff, s.person()]) assert.ok((await decide(id, true, '', who)).error)
  for (const who of [esi, admin]) assert.ok((await who.change('verification_requests', [['id', 'eq', id]], { status: 'approved' })).error)
  assert.equal((await profile(esi)).kyc, 'pending')
})

test('photos go 7 days after the decision, and not before', async () => {
  const rows = await s.all('SELECT id, user_id, id_document_url AS doc, selfie_url AS selfie, status FROM verification_requests ORDER BY created_at')
  const old = rows.find(r => r.user_id === kofi.id)
  await s.run("UPDATE verification_requests SET reviewed_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", old.id)
  await s.tick()
  for (const url of [old.doc, old.selfie]) assert.equal((await admin.raw(url)).status, 404)
  const kept = await s.one('SELECT id_document_url AS doc, selfie_url AS selfie, status, reviewed_by FROM verification_requests WHERE id = ?', old.id)
  assert.deepEqual(kept, { doc: null, selfie: null, status: 'approved', reviewed_by: admin.id })
  for (const r of rows.filter(r => r !== old)) assert.equal((await admin.raw(r.doc)).status, 200, r.status)
})

test('photos never sent in go too, but not ones still waiting', async () => {
  const day = 86_400_000
  const file = (key, days) => ({ key, uploaded: new Date(Date.now() - days * day) })
  const pages = [{ objects: [file('kyc/a/waiting.jpg', 30), file('kyc/a/unsent.jpg', 8)], truncated: true, cursor: 'x' }, { objects: [file('kyc/b/new.jpg', 1), file('kyc/gone/left.jpg', 9)], truncated: false }]
  const deleted = []
  const db = { sql: () => ({ all: async () => ({ results: [{ id: '1', id_document_url: '/api/files/kyc/a/waiting.jpg', selfie_url: null, status: 'pending', reviewed_at: null }] }) }) }
  await clearIdPhotos(db, { FILES: { list: async ({ cursor }) => pages[cursor ? 1 : 0], delete: async keys => { deleted.push(...keys) } } })
  assert.deepEqual(deleted.sort(), ['kyc/a/unsent.jpg', 'kyc/gone/left.jpg'])
})
