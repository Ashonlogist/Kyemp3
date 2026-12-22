// Product links, as people paste them: often with a sentence around them and a
// tail of tracking codes.

const SHOPS = ['alibaba.com', '1688.com', 'aliexpress.com', 'aliexpress.us', 'made-in-china.com', 'dhgate.com', 'taobao.com', 'tmall.com', 'temu.com', 'globalsources.com']

/** The first web address in some text, or null. Never an address inside a network. */
export function findLink(text: unknown): URL | null {
  const found = typeof text === 'string' && text.length < 5000 ? text.match(/https?:\/\/[^\s<>"']+/i)?.[0] ?? (/^[\w-]+(\.[\w-]+)+\/\S*$/.test(text.trim()) ? `https://${text.trim()}` : null) : null
  if (!found) return null
  let url: URL
  try { url = new URL(found) } catch { return null }
  url.protocol = 'https:'
  url.hash = ''
  const host = url.hostname
  // A normal public name: no IP addresses, ports, passwords or local names.
  if (url.port || url.username || url.password || !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host) || /\.(local|internal|localhost|lan|home|arpa)$/.test(host)) return null
  return url
}

/** The same for every way of linking to one product. */
export function linkKey(url: URL): string {
  const host = url.hostname.replace(/^(www|m)\./, '')
  const path = decodeURI(url.pathname).replace(/\/+$/, '')
  if (!SHOPS.some(s => host === s || host.endsWith(`.${s}`))) return host + path + url.search
  const id = url.searchParams.get('id')
  return host + path + (id ? `?id=${id}` : '')
}

/** Shops put the product's name in the address. Reads it from there, or gives ''. */
export function titleFromLink(url: URL): string {
  const parts = url.pathname.split('/').map(p => { try { return decodeURIComponent(p) } catch { return p } })
    .map(p => p.replace(/\.html?$/i, '').replace(/[_-]\d{6,}$/, '').replace(/[-_+]+/g, ' ').replace(/^China (?=\S+ \S)/, '').trim())
    .filter(p => p.split(' ').length >= 3 && /[a-z]{3}/i.test(p))
  return shorten(parts.sort((a, b) => b.length - a.length)[0] ?? '')
}

export function shorten(title: string, max = 90): string {
  if (title.length <= max) return title
  return title.slice(0, max + 1).replace(/\s+\S*$/, '').slice(0, max)
}
