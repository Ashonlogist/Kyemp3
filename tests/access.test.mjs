import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startServer } from './server.mjs'

let s, admin, staff, ama, kofi, organizer, guest, pool
before(async () => {
  s = await startServer()
  admin = await s.join('Admin', 'admin'); staff = await s.join('Staff', 'staff')
  ama = await s.join('Ama'); kofi = await s.join('Kofi'); organizer = await s.join('Organizer'); guest = s.person()
  pool = await s.openPool(organizer, admin)
})
after(() => s?.stop())

test('accounts: sign in by phone or email, wrong password, duplicates, sign out', async () => {
  const p = s.person()
  const phone = (await s.one('SELECT phone FROM profiles WHERE id = ?', ama.id)).phone
  assert.match(phone, /^\+233\d{9}$/)
  assert.equal((await p.post('auth/signin', { login: '0' + phone.slice(4), password: 'correct horse' })).user.id, ama.id)
  assert.equal((await p.post('auth/signin', { login: 'AMA@example.com', password: 'correct horse' })).user.id, ama.id)
  assert.equal((await p.post('auth/session')).user.id, ama.id)
  assert.match((await p.post('auth/signin', { login: 'ama@example.com', password: 'nope nope' })).error, /Wrong/)
  assert.ok((await p.post('auth/signout', {})).ok)
  assert.equal((await p.post('auth/session')).user, null)
  assert.match((await p.post('auth/signup', { display_name: 'X', email: 'Ama@Example.com', password: '12345678', phone: '0209999999' })).error, /email is already/)
  assert.match((await p.post('auth/signup', { display_name: 'X', email: 'x@example.com', password: '12345678', phone })).error, /phone number is already/)
  assert.match((await p.post('auth/signup', { display_name: 'X', email: 'x@example.com', password: 'short', phone: '0209999999' })).error, /8 characters/)
})

test('the session cookie is out of reach of scripts, and only its hash is stored', async () => {
  const res = await s.person().raw('/api/auth/signin', { login: 'ama@example.com', password: 'correct horse' })
  const set = res.headers.get('set-cookie')
  assert.match(set, /HttpOnly/); assert.match(set, /Secure/); assert.match(set, /SameSite=Lax/)
  const token = set.match(/=([0-9a-f]{64})/)[1]
  assert.equal(await s.one('SELECT 1 FROM sessions WHERE token_hash = ?', token), null)
})

test('password guessing gets blocked', async () => {
  const p = s.person()
  let last
  for (let i = 0; i < 11; i++) last = await p.raw('/api/auth/signin', { login: 'nobody@example.com', password: 'guess' + i })
  assert.equal(last.status, 429)
})

test('password reset works once, ends old sessions, and never says who has an account', async () => {
  const esi = await s.join('Esi')
  assert.deepEqual(await guest.post('auth/forgot', { login: 'stranger@example.com' }), await guest.post('auth/forgot', { login: esi.email }))
  const mail = s.calls.findLast(c => c.host === 'api.resend.com').body
  assert.deepEqual(mail.to, [esi.email])
  const token = mail.html.match(/reset-password#([0-9a-f]{64})/)[1]
  const p = s.person()
  assert.equal((await p.post('auth/reset', { token, password: 'a new password' })).user.id, esi.id)
  assert.equal((await esi.post('auth/session')).user, null)
  assert.match((await s.person().post('auth/reset', { token, password: 'another one!' })).error, /expired/)
})

test('sign-in codes: work once, die after five wrong tries, and never for admins', async () => {
  const abena = await s.join('Abena')
  const { phone } = await s.one('SELECT phone FROM profiles WHERE id = ?', abena.id)
  const texts = () => s.calls.filter(c => c.host === 'kebsend.com')
  const ask = async () => { assert.ok((await guest.post('auth/send-code', { phone: '0' + phone.slice(4) })).ok); return texts().at(-1).body.message.match(/^\d{6}/)[0] }
  assert.equal((await guest.post('auth/options')).codes, true)

  const code = await ask()
  assert.equal(texts().at(-1).body.to, phone.slice(1))
  const both = await Promise.all([1, 2].map(() => s.person().post('auth/code', { phone, code })))
  assert.deepEqual(both.map(r => r.user?.id ?? 'no').sort(), [abena.id, 'no'].sort())

  const next = await ask()
  const guess = next === '000000' ? '000001' : '000000'
  for (let i = 0; i < 5; i++) assert.match((await guest.post('auth/code', { phone, code: guess })).error, /wrong/)
  assert.match((await guest.post('auth/code', { phone, code: next })).error, /wrong/)

  const last = await ask()
  await s.run("UPDATE sign_in_codes SET expires_at = '2020-01-01T00:00:00.000Z'")
  assert.match((await guest.post('auth/code', { phone, code: last })).error, /expired/)
  assert.match((await guest.post('auth/send-code', { phone })).error, /Too many/)

  const sent = texts().length
  const boss = await s.one('SELECT phone FROM profiles WHERE id = ?', admin.id)
  for (const p of [boss.phone, '0209999998']) assert.deepEqual(await guest.post('auth/send-code', { phone: p }), { ok: true })
  assert.equal(texts().length, sent)
  assert.ok((await admin.q({ table: 'sign_in_codes' })).error)
})

/** A browser with its own cookies that can make the trip to Google and back. */
function browser() {
  const jar = new Map()
  const me = {
    jar,
    async go(path, body) {
      const res = await s.send(path, { redirect: 'manual', method: body ? 'POST' : 'GET', headers: { cookie: [...jar].map(c => c.join('=')).join('; '), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
      for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); v ? jar.set(k, v) : jar.delete(k) }
      return res
    },
    async trip(who, change = q => q) {
      const out = new URL((await me.go('/api/auth/google')).headers.get('location'))
      me.out = out
      s.bank.google = who
      const q = change({ code: 'one-time', state: out.searchParams.get('state') })
      return (await me.go('/api/auth/google/callback?' + new URLSearchParams(q))).headers.get('location')
    },
    who: async () => (await (await me.go('/api/auth/session')).json()).user,
  }
  return me
}

test('old addresses forward to the site, page and all', async () => {
  const at = (url, init) => s.mf.dispatchFetch(url, { redirect: 'manual', ...init })
  for (const path of ['/', '/pools/1/join?from=share', '/api/auth/session']) {
    const res = await at(`https://old.example.com${path}`)
    assert.deepEqual([res.status, res.headers.get('location')], [308, `https://kyemp3.test${path}`])
  }
  assert.equal((await at('https://old.example.com//evil.com/x')).headers.get('location'), 'https://kyemp3.test//evil.com/x')
  assert.equal((await at('https://old.example.com/api/auth/signin', { method: 'POST', body: '{}' })).status, 308)
  assert.equal((await at('https://kyemp3.test/pools')).status, 200)
})

test('Google: someone new gives a phone number, then signs straight in next time', async () => {
  const b = browser()
  const adwoa = { sub: 'g-1', email: 'Adwoa@example.com', name: 'Adwoa Ɔsɛe' }
  assert.equal(await b.trip(adwoa), '/auth?google=finish')
  assert.equal(b.out.host, 'accounts.google.com')
  assert.equal(b.out.searchParams.get('redirect_uri'), 'https://kyemp3.test/api/auth/google/callback')
  const swap = s.calls.findLast(c => c.host === 'oauth2.googleapis.com').body
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(swap.code_verifier))).toString('base64url')
  assert.equal(b.out.searchParams.get('code_challenge'), hash)
  assert.equal(await b.who(), null)
  assert.deepEqual((await (await b.go('/api/auth/google/pending')).json()).pending, { email: 'adwoa@example.com', name: 'Adwoa Ɔsɛe' })
  assert.match((await (await b.go('/api/auth/google/finish', { display_name: 'Adwoa', phone: '12' })).json()).error, /phone/)
  assert.equal((await (await b.go('/api/auth/google/finish', { display_name: 'Adwoa', phone: '0277777771' })).json()).user.email, 'adwoa@example.com')
  assert.match((await (await b.go('/api/auth/google/finish', { display_name: 'Again', phone: '0277777772' })).json()).error, /too long/)
  assert.match((await (await b.go('/api/auth/email', { email: 'z@example.com', password: 'x' })).json()).error, /no password yet/)
  // Google's ID decides, even if the email there has changed since.
  const later = browser()
  assert.equal(await later.trip({ ...adwoa, email: 'married@example.com' }), '/')
  assert.equal((await later.who()).email, 'adwoa@example.com')
  assert.match((await guest.post('auth/signin', { login: 'adwoa@example.com', password: '' })).error, /Wrong/)
})

test('Google: an account that has the email already is only connected after its password', async () => {
  const yaa = await s.join('Yaa')
  const google = { sub: 'g-2', email: yaa.email, name: 'Yaa' }
  const b = browser()
  assert.equal(await b.trip(google), '/auth?google=connect')
  assert.equal(await b.who(), null)
  assert.match((await (await b.go('/api/auth/google/finish', { display_name: 'Yaa', phone: '0277777773' })).json()).error, /already in use/)
  // Signing in to some other account doesn't connect it.
  await b.go('/api/auth/signin', { login: organizer.email, password: 'correct horse' })
  assert.equal((await s.one('SELECT google_id g FROM users WHERE id = ?', organizer.id)).g, null)
  const c = browser()
  await c.trip(google)
  await c.go('/api/auth/signin', { login: yaa.email, password: 'wrong' })
  assert.equal(await browser().trip(google), '/auth?google=connect')
  await c.go('/api/auth/signin', { login: yaa.email, password: 'correct horse' })
  const d = browser()
  assert.equal(await d.trip(google), '/')
  assert.equal((await d.who()).id, yaa.id)
})

test('Google: forged, borrowed and unverified returns get nowhere', async () => {
  const ok = { sub: 'g-3', email: 'new3@example.com', name: 'N' }
  assert.equal(await browser().trip(ok, q => ({ ...q, state: 'a'.repeat(64) })), '/auth?google=failed')
  const other = browser(); await other.trip(ok)
  assert.equal(await browser().trip(ok, q => ({ ...q, state: other.out.searchParams.get('state') })), '/auth?google=failed')
  for (const wrong of [{ email_verified: false }, { aud: 'someone-else' }, { iss: 'https://evil.test' }, { exp: 1 }]) assert.equal(await browser().trip({ ...ok, ...wrong }), '/auth?google=failed', JSON.stringify(wrong))
  assert.equal(await browser().trip(null), '/auth?google=failed')
  assert.equal(await browser().trip(ok, () => ({ error: 'access_denied' })), '/auth')
  assert.ok((await admin.q({ table: 'google_pending' })).error)
})

test('changing email needs the password', async () => {
  assert.match((await kofi.post('auth/email', { email: 'new@example.com', password: 'wrong one' })).error, /password/)
  assert.ok((await kofi.post('auth/email', { email: 'kofi2@example.com', password: 'correct horse' })).ok)
})

test('phone, email and passwords stay private', async () => {
  const [seen] = await ama.read('profiles', [['id', 'eq', kofi.id]])
  assert.equal(seen.display_name, 'Kofi'); assert.equal(seen.phone, null); assert.equal(seen.email, null)
  assert.ok((await ama.read('profiles', [['id', 'eq', ama.id]]))[0].phone)
  assert.ok((await staff.read('profiles', [['id', 'eq', kofi.id]]))[0].phone)
  // Nor can they be guessed at with filters, or reached through a linked row.
  assert.ok((await ama.q({ table: 'profiles', filters: [['email', 'eq', 'kofi2@example.com']] })).error)
  assert.equal((await ama.read('pools', [], '*, organizer:profiles!organizer_id(*)'))[0].organizer.phone, null)
  for (const table of ['users', 'sessions', 'password_resets', 'sqlite_master', '__proto__', 'constructor']) assert.ok((await admin.q({ table })).error, table)
  assert.deepEqual(await guest.read('profiles'), [])
})

test('nobody can promote or verify themselves', async () => {
  for (const values of [{ role: 'admin' }, { is_verified: true }, { trust_score: 5 }, { verification_level: 'blue' }, { kyc_status: 'verified' }]) {
    assert.ok((await ama.change('profiles', [['id', 'eq', ama.id]], values)).error, JSON.stringify(values))
  }
  assert.ok((await ama.change('profiles', [['id', 'eq', kofi.id]], { bio: 'hacked' })).error)
  assert.ok((await ama.post('rpc/kyemp3_set_user_role', { p_user_id: ama.id, p_new_role: 'admin' })).error)
  assert.equal((await ama.change('profiles', [['id', 'eq', ama.id]], { bio: 'hello', phone: '024 400 0077' })).error, undefined)
  assert.equal((await s.one('SELECT phone FROM profiles WHERE id = ?', ama.id)).phone, '+233244000077')
  assert.equal((await admin.post('rpc/kyemp3_set_verification', { p_user_id: ama.id, p_verified: true, p_level: 'blue' })).error, undefined)
})

test('pools start unapproved and can only be changed by the right person', async () => {
  await s.verify(ama)
  const mine = await ama.add('pools', { pool_type: 'product', title: 'Oil', deadline: '2030-01-01', price_per_participant: 5, moq_units: 2, organizer_id: kofi.id, status: 'open' })
  assert.equal(mine.status, 'pending_approval'); assert.equal(mine.organizer_id, ama.id)
  assert.ok((await ama.change('pools', [['id', 'eq', mine.id]], { status: 'open' })).error)
  assert.ok((await ama.fn('pool-status', { action: 'approve', pool_id: mine.id })).error)
  assert.ok((await kofi.remove('pools', [['id', 'eq', mine.id]])).error)
  assert.equal((await ama.remove('pools', [['id', 'eq', mine.id]])).error, undefined)
  assert.ok((await guest.add('pools', { title: 'x' })).error)
  await s.run("UPDATE profiles SET kyc_status = 'none' WHERE id = ?", ama.id)
})

test('money tables are read-only, and orders are private to the buyer and staff', async () => {
  const started = await s.order(ama, pool)
  for (const table of ['pool_contributions', 'payments', 'refund_events', 'market_selections', 'market_payments', 'payout_transfers', 'payout_accounts', 'saved_payment_methods', 'stray_payments']) {
    assert.ok((await admin.add(table, { pool_id: pool.id, amount: 1 })).error, table)
    assert.ok((await admin.q({ table, op: 'update', filters: [['id', 'neq', 'x']], values: [{ status: 'confirmed' }] })).error, table)
    assert.ok((await admin.q({ table, op: 'delete', filters: [['id', 'neq', 'x']] })).error !== undefined || (await s.one('SELECT COUNT(*) n FROM pool_contributions')).n === 1, table)
  }
  await s.run("UPDATE pool_contributions SET pickup_code = 'SECRET' WHERE paystack_reference = ?", started.reference)
  assert.equal((await ama.read('pool_contributions'))[0].pickup_code, 'SECRET')
  assert.equal((await staff.read('pool_contributions')).length, 1)
  for (const who of [kofi, organizer, guest]) assert.deepEqual(await who.read('pool_contributions'), [])
})

test('pool members show names only, and private pools stay private', async () => {
  await s.run("UPDATE pool_contributions SET status = 'confirmed' WHERE user_id = ?", ama.id)
  assert.deepEqual((await guest.post('rpc/kyemp3_pool_members', { p_pool: pool.id })).data.map(m => Object.keys(m)), [['id', 'display_name', 'avatar_url']])
  await s.run("UPDATE pools SET visibility = 'private' WHERE id = ?", pool.id)
  assert.deepEqual((await guest.post('rpc/kyemp3_pool_members', { p_pool: pool.id })).data, [])
  assert.deepEqual(await kofi.read('pools', [['id', 'eq', pool.id]]), [])
  assert.equal((await ama.read('pools', [['id', 'eq', pool.id]])).length, 1)
  await s.run("UPDATE pools SET visibility = 'public' WHERE id = ?", pool.id)
})

test('direct messages: only the two people, sent as yourself, one email per unread thread', async () => {
  const before = s.calls.filter(c => c.host === 'api.resend.com').length
  const dm = await ama.add('dms', { recipient_id: kofi.id, sender_id: admin.id, content: '<b>hi</b>' })
  assert.equal(dm.sender_id, ama.id)
  await ama.add('dms', { recipient_id: kofi.id, content: 'again' })
  await new Promise(r => setTimeout(r, 300))
  const mails = s.calls.filter(c => c.host === 'api.resend.com').slice(before)
  assert.equal(mails.length, 1); assert.ok(!mails[0].body.html.includes('<b>hi'))
  assert.equal((await kofi.read('dms')).length, 2)
  for (const who of [organizer, admin, guest]) assert.deepEqual(await who.read('dms'), [])
  assert.ok((await ama.change('dms', [['id', 'eq', dm.id]], { read: true })).error)
  assert.equal((await kofi.change('dms', [['id', 'eq', dm.id]], { read: true })).error, undefined)
})

test('groups: members only, and joining never makes you an admin', async () => {
  const group = await ama.add('groups', { name: 'Hall 3' })
  assert.equal((await ama.read('group_members'))[0].role, 'owner')
  assert.deepEqual(await kofi.read('groups'), [])
  assert.ok((await kofi.add('group_messages', { group_id: group.id, content: 'let me in' })).error)
  assert.ok((await kofi.add('group_members', { group_id: group.id, user_id: organizer.id })).error)
  assert.equal((await ama.add('group_members', { group_id: group.id, user_id: kofi.id, role: 'owner' })).role, 'member')
  const msg = await kofi.add('group_messages', { group_id: group.id, content: 'look', message_type: 'pool_share', reference_id: pool.id }, '*, pool:pools(*), market:markets(*)')
  assert.equal(msg.pool.title, 'Rice'); assert.equal(msg.market, null)
})

test('counts, likes, votes and reviews', async () => {
  await ama.add('follows', { following_id: kofi.id })
  assert.equal((await s.one('SELECT followers_count n FROM profiles WHERE id = ?', kofi.id)).n, 1)
  assert.match((await ama.add('follows', { following_id: kofi.id })).error, /duplicate/)
  await ama.remove('follows', [['following_id', 'eq', kofi.id], ['follower_id', 'eq', ama.id]])
  assert.equal((await s.one('SELECT followers_count n FROM profiles WHERE id = ?', kofi.id)).n, 0)
  assert.ok((await kofi.add('organizer_reviews', { organizer_id: organizer.id, pool_id: pool.id, rating: 1 })).error, 'not a buyer')
  await ama.add('organizer_reviews', { organizer_id: organizer.id, pool_id: pool.id, rating: 4 })
  assert.equal((await s.one('SELECT trust_score n FROM profiles WHERE id = ?', organizer.id)).n, 4)
  const post = await ama.add('posts', { content: 'poll', poll_options: ['a', 'b'] })
  assert.deepEqual(post.poll_options, ['a', 'b'])
  assert.ok((await kofi.remove('posts', [['id', 'eq', post.id]])).error)
  assert.equal((await admin.remove('posts', [['id', 'eq', post.id]])).error, undefined)
})

test('photos: public ones open, identity documents only for owner and admin', async () => {
  const up = (who, folder, type) => who.raw(`/api/files/${folder}`, new Uint8Array([1, 2, 3]), { 'Content-Type': type }).then(async r => [r.status, await r.json()])
  const [, pic] = await up(ama, 'public', 'image/png')
  assert.equal((await guest.raw(pic.url)).status, 200)
  assert.equal((await up(ama, 'public', 'image/svg+xml'))[0], 415)
  assert.equal((await up(ama, 'public', 'text/html'))[0], 415)
  assert.equal((await up(guest, 'public', 'image/png'))[0], 401)
  const [, id] = await up(ama, 'kyc', 'image/jpeg')
  assert.equal((await ama.raw(id.url)).status, 200); assert.equal((await admin.raw(id.url)).status, 200)
  for (const who of [kofi, staff, guest]) assert.equal((await who.raw(id.url)).status, 404)
  assert.equal((await guest.raw(id.url.replace('/kyc/', '/public/..%2Fkyc%2F'))).status, 404)
  await s.run('UPDATE profiles SET phone_verified = 1, email_verified = 1 WHERE id IN (?, ?)', ama.id, kofi.id)
  assert.ok((await ama.add('verification_requests', { id_document_url: 'https://evil.test/x', selfie_url: id.url })).error)
  assert.ok((await kofi.add('verification_requests', { id_document_url: id.url, selfie_url: id.url })).error)
  assert.equal((await ama.add('verification_requests', { id_document_url: id.url, selfie_url: id.url })).status, 'pending')
  assert.equal((await s.one('SELECT kyc_status k FROM profiles WHERE id = ?', ama.id)).k, 'pending')
})

test('admin tools are for admins', async () => {
  for (const [name, body] of [['send-email', { userId: kofi.id, subject: 'x', title: 'x', body: 'x' }], ['force-follow', { targetId: ama.id }], ['process-deadlines', {}],
    ['market-deadlines', {}], ['admin-delete-user', { user_id: kofi.id }], ['payout-transfer', { action: 'initiate' }]]) {
    for (const who of [ama, staff, guest]) assert.ok((await who.fn(name, body)).error, name)
  }
  assert.equal((await admin.fn('force-follow', { targetId: ama.id })).total, (await s.one('SELECT COUNT(*) n FROM profiles')).n - 1)
  assert.match((await admin.fn('admin-delete-user', { user_id: ama.id })).error, /still has money/)
  assert.ok((await admin.fn('admin-delete-user', { user_id: kofi.id })).ok)
  assert.equal(await s.one('SELECT 1 FROM users WHERE id = ?', kofi.id), null)

  // It's on record, for admins only, and nobody can touch the record.
  const gone = await s.join('Gone')
  await s.run('DELETE FROM users WHERE id = ?', gone.id)
  const list = await admin.read('deleted_accounts')
  assert.deepEqual([kofi.id, gone.id].map(id => { const d = list.find(x => x.user_id === id); return [d.name, d.email_hint, d.deleted_by_name] }),
    [['Kofi', 'ko***@example.com', 'Admin'], ['Gone', 'go***@example.com', null]])
  for (const who of [ama, staff, guest]) assert.equal([].concat(await who.read('deleted_accounts')).filter(x => x.user_id).length, 0)
  assert.ok((await admin.remove('deleted_accounts', [['user_id', 'eq', kofi.id]])).error)
})

test('other websites, odd input and injection attempts get nowhere', async () => {
  const cross = await ama.raw('/api/db', { table: 'posts', op: 'insert', values: [{ content: 'spam' }], filters: [], any: [], order: [] }, { 'Sec-Fetch-Site': 'cross-site' })
  assert.equal(cross.status, 403)
  for (const q of [{ columns: 'id; DROP TABLE users' }, { columns: 'id, (SELECT 1)' }, { filters: [['id = id OR 1', 'eq', 1]] }, { filters: [['id', 'OR', 1]] }, { order: [['id; --', true]] }, { limit: '1; DROP' }, { filters: 'x' }]) {
    assert.ok((await ama.q({ table: 'posts', ...q })).error, JSON.stringify(q))
  }
  assert.ok((await ama.q({ table: 'posts', op: 'delete' })).error, 'delete without a filter')
  assert.equal((await ama.raw('/api/nothing')).status, 404)
  assert.match(await (await guest.raw('/pools')).text(), /<body>site<\/body>/)
})
