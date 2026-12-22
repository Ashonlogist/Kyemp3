// The site's pages, with the title, description and photo that Google and
// WhatsApp read. They don't wait for the app to load, so it has to be in the HTML.

import { pageFor, PUBLIC_PAGES, SITE_TITLE, titled } from '../shared/pages.ts'
import { viewerOf } from './auth.ts'
import { Db } from './db.ts'
import type { Env } from './env.ts'

/** Pages for a kind of pool we no longer have. */
const RETIRED = /^\/invest(ments?|ors?|ing)?(\/|$)/i

interface About { title: string; description?: string; image?: string | null; index: boolean; status?: number }

const MISSING: About = { title: titled('Page not found'), index: false, status: 404 }
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** One short line, without the photo links people paste into descriptions. */
function summary(text: unknown): string {
  const line = String(text ?? '').replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim()
  return line.length <= 160 ? line : `${line.slice(0, 160).replace(/\s+\S*$/, '')}…`
}

// Prices are left out on purpose: Google and WhatsApp keep old copies, and these can change.
async function aboutPage(url: URL, req: Request, env: Env): Promise<About> {
  const page = pageFor(url.pathname)
  if (!page) return MISSING
  if (page.kind === 'public') return { ...page, index: true }
  if (page.kind === 'private') return { title: SITE_TITLE, index: false }

  const pool = page.kind === 'pool'
  // Asks as whoever is looking, so a private pool's name never reaches anyone else.
  const { data } = await new Db(env, await viewerOf(req, env)).from(pool ? 'pools' : 'markets')
    .select(`title, description, status, visibility, ${pool ? 'image_url' : 'cover_image_url'}`).eq('id', page.id).maybeSingle()
  if (!data) return MISSING
  return {
    title: titled(data.title),
    description: summary(data.description),
    image: pool ? data.image_url : data.cover_image_url,
    index: data.visibility === 'public' && !['pending_approval', 'draft', 'cancelled'].includes(data.status),
  }
}

/** Google reads the site's name from the homepage, and otherwise shows the address. */
const siteName = (site: string) => `<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org', '@type': 'WebSite', name: 'Kyempɛ', alternateName: ['Kyempe', 'Kyemp3', 'kyemp3.store'], url: `${site}/`,
})}</script>`

function tags(about: About, url: URL, site: string): string {
  const address = site + (url.pathname.replace(/\/+$/, '') || '/')
  // Apps remember pictures by address, so give a new banner a new file name.
  const banner = `${site}/kyempe-share.jpg`
  let image = banner
  try { if (about.image) image = new URL(about.image, site).href } catch { /* a broken photo link: keep the banner */ }
  const meta: [string, string, string | undefined][] = [
    ['name', 'description', about.description],
    ['name', 'robots', about.index ? undefined : 'noindex'],
    ['property', 'og:site_name', 'Kyempɛ'],
    ['property', 'og:type', 'website'],
    ['property', 'og:title', about.title],
    ['property', 'og:description', about.description],
    ['property', 'og:url', address],
    ['property', 'og:image', image],
    ['property', 'og:image:width', image === banner ? '1200' : undefined],
    ['property', 'og:image:height', image === banner ? '630' : undefined],
    ['name', 'twitter:card', 'summary_large_image'],
  ]
  return meta.filter(m => m[2]).map(([kind, name, value]) => `<meta ${kind}="${name}" content="${esc(value!)}" />`).join('')
    + (about.index ? `<link rel="canonical" href="${esc(address)}" />` : '')
    + (url.pathname === '/' ? siteName(site) : '')
}

/** Staff still need these pages, to sort out anything left over. */
async function isRetired(id: string, req: Request, env: Env): Promise<boolean> {
  const old = await env.DB.prepare("SELECT 1 FROM pools WHERE id = ? AND pool_type <> 'product'").bind(id).first()
  if (!old) return false
  const viewer = await viewerOf(req, env)
  return viewer?.role !== 'admin' && viewer?.role !== 'staff'
}

export async function servePage(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url)
  const site = env.SITE_URL ? new URL(env.SITE_URL).origin : url.origin
  if (req.method !== 'GET' && req.method !== 'HEAD') return env.ASSETS.fetch(req)
  if (url.pathname === '/sitemap.xml') return sitemap(env, site)

  if (RETIRED.test(url.pathname)) return Response.redirect(`${site}/`, 301)
  const poolId = url.pathname.match(/^\/pools\/([^/]+)/)?.[1]
  if (poolId && await isRetired(poolId, req, env).catch(() => false)) return Response.redirect(`${site}/`, 302)

  // Icons and other files. Anything that isn't one comes back as the app's HTML.
  if (!pageFor(url.pathname)) {
    const file = await env.ASSETS.fetch(req)
    if (file.status !== 200 || !file.headers.get('Content-Type')?.includes('text/html')) return file
  }

  const about = await aboutPage(url, req, env).catch((err): About => {
    // The page itself still works without these.
    console.error('Page details failed:', err)
    return { title: SITE_TITLE, index: true }
  })
  const app = await env.ASSETS.fetch(new Request(new URL('/', url), { method: req.method }))
  const headers = new Headers(app.headers)
  headers.delete('ETag')
  headers.set('Cache-Control', 'private, no-cache')
  return new HTMLRewriter()
    .on('title', { element: el => { el.setInnerContent(about.title) } })
    .on('head', { element: el => { el.append(tags(about, url, site), { html: true }) } })
    .transform(new Response(app.body, { status: app.ok ? about.status ?? 200 : app.status, headers }))
}

async function sitemap(env: Env, site: string): Promise<Response> {
  const open = (table: 'pools' | 'markets', ends: string, also = '') =>
    env.DB.prepare(`SELECT id, updated_at FROM ${table} WHERE status = 'open' AND visibility = 'public' ${also} AND (${ends} IS NULL OR ${ends} > ?) ORDER BY created_at DESC LIMIT 5000`)
      .bind(new Date().toISOString()).all<{ id: string; updated_at: string }>()
  const [pools, markets] = await Promise.all([open('pools', 'deadline', "AND pool_type = 'product'"), open('markets', 'close_at')])
  const urls = [
    ...Object.keys(PUBLIC_PAGES).map(p => `<url><loc>${site}${p}</loc></url>`),
    ...[['pools', pools], ['markets', markets]].flatMap(([area, found]) =>
      (found as typeof pools).results.map(r => `<url><loc>${site}/${area}/${encodeURIComponent(r.id)}</loc><lastmod>${esc(r.updated_at)}</lastmod></url>`)),
  ]
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' },
  })
}
