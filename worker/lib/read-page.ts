// Reads a product's name, picture and price from a shop's page, using what the
// page publishes for link previews. Some shops only show programs a robot check;
// we don't try to get past it, and work with what the link says instead.

import { findLink, shorten, titleFromLink } from '../../shared/link.ts'
import { MAX_DETAILS, MAX_IMAGES, isPicture, type Detail } from '../../shared/details.ts'
import { CURRENCIES, type Currency } from '../../shared/landed.ts'

export interface Tier { from: number; price: number }
export interface Product {
  link: string
  title: string
  image: string | null
  price: number | null
  currency: Currency | null
  /** Prices by quantity, smallest first. Empty when the page doesn't say. */
  tiers: Tier[]
  min_order: number | null
  details: Detail[]
  /** Pictures besides the main one. */
  images: string[]
  /** True when the shop wouldn't show us the page. */
  blocked: boolean
}

const MAX_BYTES = 2_000_000

async function fetchPage(url: URL): Promise<string | null> {
  const signal = AbortSignal.timeout(10_000)
  let at: URL | null = url
  // By hand, so a redirect can't lead somewhere we wouldn't have gone.
  for (let hop = 0; at && hop < 5; hop++) {
    const res: Response = await fetch(at.toString(), { redirect: 'manual', signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)', Accept: 'text/html', 'Accept-Language': 'en' } })
    const next = res.headers.get('Location')
    if (res.status >= 300 && res.status < 400 && next) {
      await res.body?.cancel()
      try { at = findLink(new URL(next, at).toString()) } catch { return null }
      continue
    }
    if (!res.ok || !res.body || !(res.headers.get('Content-Type') ?? '').includes('html')) { await res.body?.cancel(); return null }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let html = '', size = 0
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read()
      if (done) return html + decoder.decode()
      size += value.byteLength
      html += decoder.decode(value, { stream: true })
    }
    await reader.cancel()
    return html
  }
  return null
}

const NAMED: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }
const plain = (s: string) => s.replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|(\w+));/gi, (all, dec, hex, name) =>
  dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : NAMED[name.toLowerCase()] ?? all).replace(/\s+/g, ' ').trim()

const amount = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/,/g, '')) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

/** The page's own description of its product, for search engines. */
function productData(html: string): Json {
  for (const [, body] of html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data: Json = JSON.parse(body)
      const list: Json[] = [data, data?.['@graph']].flat()
      const found = list.find(d => [d?.['@type']].flat().includes('Product'))
      if (found) return found
    } catch { /* Not ours to fix. */ }
  }
  return null
}

// Notes between factories and shops, which buyers don't need. Certificates are left
// out because nobody has checked them.
const TRADE = /^(model|hs code|trademark|brand|origin|transport|pack(age|aging|ing)?$|logo|oem|odm|custom|sample|moq|min|lead ?time|fob|port$|production|delivery|payment|keyword|product name|service|supply|certifi|after.?sales|with light source)/i

function detailsOf(data: Json): Detail[] {
  const seen = new Set<string>()
  return [data?.additionalProperty].flat().flatMap((p: Json) => {
    const name = plain(String(p?.name ?? '')).slice(0, 60), value = plain(String(p?.value ?? '')).slice(0, 300)
    if (!name || !value || name === value || TRADE.test(name) || seen.has(name.toLowerCase())) return []
    seen.add(name.toLowerCase())
    return [{ name, value }]
  }).slice(0, MAX_DETAILS)
}

function picturesOf(data: Json, main: string | null, url: URL): string[] {
  // Made-in-China lists its pictures as .webp, and the main one as .jpg.
  const same = (s: string) => s.replace(/\.(webp|jpe?g|png)$/i, '')
  const seen = new Set(main ? [same(main)] : [])
  return [data?.image].flat().flatMap((i: unknown) => {
    let src: string | undefined
    try { src = typeof i === 'string' ? findLink(new URL(i, url).toString())?.toString() : undefined } catch { /* Not a picture. */ }
    if (!src || !isPicture(src) || seen.has(same(src))) return []
    seen.add(same(src))
    return [src.replace(/^(https:\/\/image\.made-in-china\.com\/.*)\.webp$/, '$1.jpg')]
  }).slice(0, MAX_IMAGES)
}

export function readHtml(html: string, url: URL): Omit<Product, 'link'> {
  const meta = new Map<string, string>()
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attr = (name: string) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))?.slice(1).find(v => v !== undefined)
    const key = (attr('property') ?? attr('name'))?.toLowerCase()
    const value = plain(attr('content') ?? '')
    if (key && value && !meta.has(key)) meta.set(key, value)
  }
  const data = productData(html)
  const offer = [data?.offers].flat()[0]

  const name = plain(typeof data?.name === 'string' ? data.name : meta.get('og:title') ?? '').replace(/^\[[^\]]*\]\s*/, '').replace(/\s+[|–-]\s+[^|–-]*\.(com|cn|net)\b.*$/i, '')
  if (!name) return { title: titleFromLink(url), image: null, price: null, currency: null, tiers: [], min_order: null, details: [], images: [], blocked: true }

  const picture = meta.get('og:image') ?? [data?.image].flat().find((i: unknown) => typeof i === 'string')
  let image: string | null = null
  try { image = picture ? findLink(new URL(picture, url).toString())?.toString() ?? null : null } catch { /* No picture, then. */ }

  const more = { details: detailsOf(data), images: picturesOf(data, image, url) }

  // Made-in-China lists a price for each quantity. The single price it gives to
  // link previews is the lowest one, which a small order doesn't get.
  const tiers = [...html.matchAll(/swiper-money-container">\s*US\$\s*([\d.,]+)\s*<[\s\S]{0,200}?swiper-unit-container">\s*([\d,]+)/g)]
    .map(([, price, from]) => ({ from: amount(from), price: amount(price) }))
    .filter((t): t is Tier => t.from !== null && t.price !== null)
    .sort((a, b) => a.from - b.from)
  if (tiers.length) return { title: shorten(name), image, price: tiers[0].price, currency: 'USD', tiers, min_order: tiers[0].from, ...more, blocked: false }

  const code = String(meta.get('product:price:currency') ?? meta.get('og:price:currency') ?? offer?.priceCurrency ?? '').toUpperCase().replace('RMB', 'CNY')
  const currency = CURRENCIES.includes(code as Currency) ? code as Currency : null
  // The dearest price listed, so a guess never makes the pool too cheap.
  const price = currency && (amount(offer?.highPrice) ?? amount(offer?.price) ?? amount(meta.get('product:price:amount') ?? meta.get('og:price:amount')) ?? amount(offer?.lowPrice))
  return { title: shorten(name), image, price, currency: price ? currency : null, tiers: [], min_order: null, ...more, blocked: false }
}

export async function readPage(url: URL): Promise<Product> {
  const html = await fetchPage(url).catch(err => { console.warn('Could not open', url.hostname, String(err)); return null })
  return { link: url.toString(), ...readHtml(html ?? '', url) }
}
