// Starts the real Worker on a real (in-memory) D1 and R2, with a pretend
// Paystack. Nothing here touches the internet.
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { createHmac } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'

const SECRET = 'sk_test_pretend'
const SITE = 'https://kyemp3.test'

export async function startServer() {
  const calls = []
  // Tests change these to decide how Paystack answers.
  const bank = { verify: 'pending', refundOk: true, saved: 'success', transfer: { status: true, data: { status: 'success', transfer_code: 'TRF_1' } }, slow: 0 }
  let nextId = 100

  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    scriptPath: '.wrangler/test/index.js',
    compatibilityDate: '2026-11-30',
    compatibilityFlags: ['nodejs_compat'],
    d1Databases: ['DB'],
    r2Buckets: ['FILES'],
    bindings: { PAYSTACK_SECRET_KEY: SECRET, RESEND_KEY: 're_pretend', SITE_URL: SITE, KEBSEND_API_KEY: 'ksnd_pretend', GOOGLE_CLIENT_ID: 'google-id', GOOGLE_CLIENT_SECRET: 'google-secret' },
    serviceBindings: { ASSETS: () => new Response('<html><head><title>site</title></head><body>site</body></html>', { headers: { 'Content-Type': 'text/html', ETag: '"app"' } }) },
    async outboundService(req) {
      const url = new URL(req.url)
      if (bank.pages && req.method === 'GET') {
        calls.push({ host: url.host, path: url.pathname })
        const page = bank.pages[url.host + url.pathname]
        if (page) return typeof page === 'string' ? new Response(page, { headers: { 'Content-Type': 'text/html' } }) : new Response(null, page)
      }
      if (url.host === 'oauth2.googleapis.com') {
        const form = Object.fromEntries(new URLSearchParams(await req.text()))
        calls.push({ host: url.host, path: url.pathname, body: form })
        if (!bank.google) return Response.json({ error: 'invalid_grant' }, { status: 400 })
        const claims = { iss: 'https://accounts.google.com', aud: 'google-id', exp: Date.now() / 1000 + 3600, email_verified: true, ...bank.google }
        return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` })
      }
      const body = req.method === 'POST' ? await req.json() : undefined
      if (url.host === 'kebsend.com') {
        calls.push({ host: url.host, path: url.pathname, body, key: req.headers.get('authorization') })
        if (url.pathname === '/api/v1/balance') return Response.json({ ok: true, balance: bank.sms?.balance ?? 100 })
        if (bank.sms?.slow) await new Promise(r => setTimeout(r, bank.sms.slow))
        if (bank.sms?.down) return new Response('down', { status: 502 })
        if (bank.sms?.refuse) return Response.json({ ok: false, message: bank.sms.refuse }, { status: bank.sms.status ?? 400 })
        return Response.json({ ok: true })
      }
      calls.push({ host: url.host, path: url.pathname, body })
      if (url.host !== 'api.paystack.co') return Response.json({ id: 'ok' })
      if (bank.slow) await new Promise(r => setTimeout(r, bank.slow))
      if (url.pathname === '/charge') return Response.json({ status: true, data: { status: 'pay_offline', display_text: 'Approve on your phone' } })
      if (url.pathname === '/transaction/initialize') return Response.json({ status: true, data: { authorization_url: 'https://checkout.paystack.com/x', access_code: 'x' } })
      if (url.pathname === '/transaction/charge_authorization') return Response.json({ status: true, data: { status: bank.saved, gateway_response: 'Declined', channel: 'card' } })
      if (url.pathname === '/refund') return Response.json(bank.refundOk ? { status: true, data: { id: nextId++ } } : { status: false, message: 'Insufficient balance' })
      if (url.pathname === '/transfer') return Response.json(bank.transfer)
      if (url.pathname === '/transfer/finalize_transfer') return Response.json({ status: true, data: { status: 'success' } })
      if (url.pathname.startsWith('/transaction/verify/')) {
        const reference = decodeURIComponent(url.pathname.split('/').pop())
        const start = calls.findLast(c => c.body?.reference === reference)
        return Response.json({ status: true, data: { status: bank.verify, reference, amount: start?.body.amount, metadata: start?.body.metadata, channel: 'mobile_money' } })
      }
      return Response.json({ status: true, data: {} })
    },
  }))

  const d1 = await mf.getD1Database('DB')
  // Split on ";" at the end of a line, keeping each trigger in one piece.
  const sql = readdirSync('migrations').sort().map(f => readFileSync(`migrations/${f}`, 'utf8')).join('\n').replace(/^\s*--.*$/gm, '')
  const statements = sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|[^;]+;/g).map(s => s.trim()).filter(Boolean)
  await d1.batch(statements.map(s => d1.prepare(s))).catch(async err => { await mf.dispose(); throw err })

  const send = (path, init = {}) => mf.dispatchFetch(`${SITE}${path}`, init)

  function person(cookie = '') {
    const me = {
      id: null,
      async raw(path, body, headers = {}) {
        const res = await send(path, body === undefined ? { headers: { cookie, ...headers } }
          : { method: 'POST', headers: { cookie, 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body) })
        const set = res.headers.get('set-cookie')
        if (set) cookie = set.split(';')[0]
        return res
      },
      /** The answer, or `{ error }`. */
      async post(path, body) { return (await me.raw(`/api/${path}`, body)).json() },
      fn: (name, body) => me.post(`fn/${name}`, body),
      q: query => me.post('db', { filters: [], any: [], order: [], op: 'select', ...query }),
      read: (table, filters = [], columns = '*') => me.q({ table, filters, columns }).then(r => r.data ?? r),
      add: (table, values, columns = '*') => me.q({ table, op: 'insert', values: [values], columns }).then(r => r.data?.[0] ?? r),
      change: (table, filters, values) => me.q({ table, op: 'update', filters, values: [values] }),
      remove: (table, filters) => me.q({ table, op: 'delete', filters }),
    }
    return me
  }

  let phones = 0
  async function join(name, role) {
    const me = person()
    const email = `${name.toLowerCase()}@example.com`
    const res = await me.post('auth/signup', { display_name: name, email, password: 'correct horse', phone: `02440000${String(++phones).padStart(2, '0')}` })
    if (!res.user) throw new Error(JSON.stringify(res))
    me.id = res.user.id
    me.email = email
    if (role) await run('UPDATE profiles SET role = ? WHERE id = ?', role, me.id)
    return me
  }

  const run = (text, ...p) => d1.prepare(text).bind(...p).run()
  const one = (text, ...p) => d1.prepare(text).bind(...p).first()
  const all = async (text, ...p) => (await d1.prepare(text).bind(...p).all()).results

  /** A message from Paystack, properly signed unless told otherwise. */
  async function paystackSays(event, data, signature) {
    const body = JSON.stringify({ event, data })
    const res = await send('/api/paystack/webhook', {
      method: 'POST', body, headers: { 'x-paystack-signature': signature ?? createHmac('sha512', SECRET).update(body).digest('hex') },
    })
    return res.status
  }
  /** The buyer approves the payment started with this reference. */
  function pays(reference, extra = {}) {
    const start = calls.findLast(c => c.body?.reference === reference).body
    return paystackSays('charge.success', { reference, amount: start.amount, metadata: start.metadata, channel: 'mobile_money', ...extra })
  }

  /** Lets somebody sell, as if an admin had checked their ID. */
  const verify = who => run("UPDATE profiles SET kyc_status = 'verified' WHERE id = ?", who.id)

  async function openPool(organizer, admin, extra = {}) {
    await verify(organizer)
    const pool = await organizer.add('pools', {
      pool_type: 'product', title: 'Rice', deadline: new Date(Date.now() + 86_400_000).toISOString(),
      unit_bulk_price: 1150, price_per_participant: 1150, moq_units: 2, ...extra,
    })
    if (!pool.id) throw new Error(JSON.stringify(pool))
    const ok = await admin.fn('pool-status', { action: 'approve', pool_id: pool.id })
    if (!ok.ok) throw new Error(JSON.stringify(ok))
    return pool
  }
  const order = (who, pool, units = 1) => who.fn('initiate-payment', { pool_id: pool.id, units, channel: 'mobile_money', phone: '0244000001' })
  const refunds = () => calls.filter(c => c.path === '/refund').map(c => c.body)
  const tick = async () => (await mf.getWorker()).scheduled({ cron: '*/15 * * * *' })

  return { mf, bank, calls, person, join, run, one, all, paystackSays, pays, verify, openPool, order, refunds, tick, send, stop: () => mf.dispose() }
}
