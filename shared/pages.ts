// What each address on the site is, for browser tabs, Google and link previews.
// A new route in src/App.tsx needs a line here, or it's served as "not found".

export const SITE_TITLE = 'Kyempɛ: group buying for Ghana'
export const titled = (name: string) => `${name} | Kyempɛ`

interface PublicPage { kind: 'public'; title: string; description: string }
export type Page = PublicPage | { kind: 'pool' | 'market'; id: string } | { kind: 'private' }

const page = (title: string, description: string): PublicPage => ({ kind: 'public', title, description })

export const PUBLIC_PAGES: Record<string, PublicPage> = {
  '/': page(SITE_TITLE, 'Buy together and pay bulk prices. Join a pool with other people in Ghana, and the order is placed once it fills.'),
  '/pools': page(titled('Pools to join'), 'See what people in Ghana are buying together right now, and join a pool to share the bulk price.'),
  '/markets': page(titled('Markets'), 'Order from group-buy markets on Kyempɛ and share the cost of buying in bulk.'),
  '/requests': page(titled('Requested products'), 'Ask for a product you want to buy in bulk, or vote for the ones other people have asked for.'),
  '/terms': page(titled('Terms'), 'The terms for using Kyempɛ.'),
}

/** Real pages, but only useful to the person looking at them. */
const PRIVATE = [
  /^\/(auth|reset-password|confirm|verify|messages|my-pools|admin|staff)$/,
  /^\/profile(\/[^/]+)?$/,
  /^\/posts\/[^/]+$/,
  /^\/groups(\/[^/]+)?$/,
  /^\/(pools|markets)\/new$/,
  /^\/pools\/[^/]+\/(join|pickup)$/,
  /^\/markets\/[^/]+\/(checkout|allocate)$/,
]

/** Null means there's no such page. */
export function pageFor(pathname: string): Page | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (PUBLIC_PAGES[path]) return PUBLIC_PAGES[path]
  if (PRIVATE.some(p => p.test(path))) return { kind: 'private' }
  const [, area, id] = path.match(/^\/(pools|markets)\/([^/]+)$/) ?? []
  return area ? { kind: area === 'pools' ? 'pool' : 'market', id } : null
}
