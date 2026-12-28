import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { pageFor } from '../shared/pages.ts'
import { startServer } from './server.mjs'

let s, admin, organizer, ama, guest
before(async () => { s = await startServer(); admin = await s.join('Admin', 'admin'); organizer = await s.join('Organizer'); ama = await s.join('Ama'); guest = s.person(); await s.verify(organizer) })
after(() => s?.stop())

const see = async (path, who = guest) => { const res = await who.raw(path); return { status: res.status, html: await res.text(), headers: res.headers } }

test('a pool has its own title, summary and photo, but no price', async () => {
  const pool = await s.openPool(organizer, admin, { title: 'Pots "big" <script>', description: `Nice pots. https://x.com/a.jpg ${'word '.repeat(60)}`, image_url: '/api/files/public/a.jpg' })
  const { status, html, headers } = await see(`/pools/${pool.id}`)
  assert.equal(status, 200)
  assert.match(html, /<title>Pots "big" &lt;script(>|&gt;) \| Kyempɛ<\/title>/)
  assert.match(html, /property="og:title" content="Pots &quot;big&quot; &lt;script&gt; \| Kyempɛ"/)
  assert.match(html, /property="og:image" content="https:\/\/kyemp3\.test\/api\/files\/public\/a\.jpg"/)
  assert.match(html, new RegExp(`rel="canonical" href="https://kyemp3.test/pools/${pool.id}"`))
  const about = html.match(/name="description" content="([^"]*)"/)[1]
  assert.ok(about.startsWith('Nice pots. word') && about.endsWith('…') && about.length <= 161, about)
  assert.doesNotMatch(html, /noindex|<script>|1,?150|GHS/)
  assert.equal(headers.get('etag'), null)
})

test('private and unapproved pools stay out of Google, and private names stay private', async () => {
  const hidden = await s.openPool(organizer, admin, { title: 'Secret pots', visibility: 'private' })
  const waiting = await organizer.add('pools', { pool_type: 'product', title: 'Waiting', deadline: new Date(Date.now() + 9e7).toISOString(), unit_bulk_price: 5, price_per_participant: 5, moq_units: 2 })
  for (const who of [guest, ama]) {
    const { status, html } = await see(`/pools/${hidden.id}`, who)
    assert.equal(status, 404); assert.doesNotMatch(html, /Secret/)
  }
  const mine = await see(`/pools/${hidden.id}`, organizer)
  assert.equal(mine.status, 200); assert.match(mine.html, /Secret pots/); assert.match(mine.html, /noindex/)
  assert.match((await see(`/pools/${waiting.id}`)).html, /noindex/)
  const map = (await see('/sitemap.xml')).html
  assert.ok(!map.includes(hidden.id) && !map.includes(waiting.id))
})

test('the sitemap lists open pools and drops them once they end', async () => {
  const pool = await s.openPool(organizer, admin)
  const map = await see('/sitemap.xml')
  assert.match(map.headers.get('content-type'), /xml/)
  assert.ok(map.html.includes(`<loc>https://kyemp3.test/pools/${pool.id}</loc>`) && map.html.includes('<loc>https://kyemp3.test/requests</loc>'))
  await s.run("UPDATE pools SET deadline = '2020-01-01T00:00:00.000Z' WHERE id = ?", pool.id)
  assert.ok(!(await see('/sitemap.xml')).html.includes(pool.id))
})

test('missing pages say so, and other addresses go to the main one', async () => {
  for (const path of ['/not-a-page', '/pools/nope', '/pools/a/b/c']) assert.equal((await see(path)).status, 404, path)
  for (const path of ['/', '/pools', '/pools/', '/auth', '/admin', '/groups/x']) assert.equal((await see(path)).status, 200, path)
  assert.match((await see('/auth')).html, /noindex/)
  const www = await s.mf.dispatchFetch('https://www.kyemp3.test/pools?a=1', { redirect: 'manual' })
  assert.deepEqual([www.status, www.headers.get('location')], [308, 'https://kyemp3.test/pools?a=1'])
})

test('pages without a photo of their own share the banner', async () => {
  const plain = await s.openPool(organizer, admin)
  for (const path of ['/', '/pools', `/pools/${plain.id}`]) assert.match((await see(path)).html, /og:image" content="https:\/\/kyemp3\.test\/kyempe-share\.jpg".*og:image:width" content="1200"/, path)
  assert.ok(readFileSync('public/kyempe-share.jpg').length < 300_000, 'WhatsApp skips big pictures')
})

test('the homepage, and only that, tells Google the name of the site', async () => {
  const label = html => html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1]
  const { '@type': type, name, url } = JSON.parse(label((await see('/')).html))
  assert.deepEqual([type, name, url], ['WebSite', 'Kyempɛ', 'https://kyemp3.test/'])
  assert.equal(label((await see('/pools')).html), undefined)
})

test('every route in the app is a known page', () => {
  const routes = [...readFileSync('src/App.tsx', 'utf8').matchAll(/<Route path="(\/[^"]*)"/g)].map(m => m[1])
  assert.ok(routes.length > 20)
  for (const r of routes) assert.ok(pageFor(r.replace(/:\w+/g, 'x')), r)
})
