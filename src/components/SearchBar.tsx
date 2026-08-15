import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Users, Package, Store, MessagesSquare, X, Star, TrendingUp, ChevronRight } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import type { VerificationLevel } from '@/types'

export function openSearch() {
  window.dispatchEvent(new CustomEvent('kyemp3:open-search'))
}

interface PersonResult {
  id: string
  display_name: string | null
  avatar_url: string | null
  bio: string | null
  trust_score: number | null
  followers_count: number | null
  is_verified: boolean
  verification_level: VerificationLevel | null
}

interface PoolResult {
  id: string
  title: string
  image_url: string | null
  status: string
  pool_type: string
  price_per_participant: number | null
  discounted_price: number | null
  price_per_unit: number | null
  organizer: { display_name: string | null }[] | null
}

interface MarketResult {
  id: string
  title: string
  cover_image_url: string | null
  status: string
}

interface GroupResult {
  id: string
  name: string
  description: string | null
}

const POOL_STATUSES = ['open', 'confirmed_purchasing', 'purchased', 'fulfilled']

export default function SearchBar() {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [people, setPeople] = useState<PersonResult[]>([])
  const [pools, setPools] = useState<PoolResult[]>([])
  const [markets, setMarkets] = useState<MarketResult[]>([])
  const [groups, setGroups] = useState<GroupResult[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [overlay, setOverlay] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query])

  useEffect(() => {
    if (!debounced) {
      setPeople([])
      setPools([])
      setMarkets([])
      setGroups([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const limit = overlay ? 6 : 4
    Promise.all([
      supabase
        .from('profiles')
        .select('id, display_name, avatar_url, bio, trust_score, followers_count, is_verified, verification_level')
        .or(`display_name.ilike.%${debounced}%,bio.ilike.%${debounced}%`)
        .limit(limit),
      supabase
        .from('pools')
        .select('id, title, image_url, status, pool_type, price_per_participant, discounted_price, price_per_unit, organizer:profiles!organizer_id(display_name)')
        .in('status', POOL_STATUSES)
        .or(`title.ilike.%${debounced}%,description.ilike.%${debounced}%`)
        .order('created_at', { ascending: false })
        .limit(limit),
      supabase
        .from('markets')
        .select('id, title, cover_image_url, status')
        .in('status', ['open', 'closed'])
        .or(`title.ilike.%${debounced}%,description.ilike.%${debounced}%`)
        .order('created_at', { ascending: false })
        .limit(limit),
      supabase
        .from('groups')
        .select('id, name, description')
        .ilike('name', `%${debounced}%`)
        .order('created_at', { ascending: false })
        .limit(limit),
    ])
      .then(([p, q, m, g]) => {
        if (cancelled) return
        setPeople((p.data ?? []) as PersonResult[])
        setPools((q.data ?? []) as PoolResult[])
        setMarkets((m.data ?? []) as MarketResult[])
        setGroups((g.data ?? []) as GroupResult[])
      })
      .catch(() => {
        if (!cancelled) {
          setPeople([])
          setPools([])
          setMarkets([])
          setGroups([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [debounced, overlay])

  useEffect(() => {
    const onOpen = () => setOverlay(true)
    window.addEventListener('kyemp3:open-search', onOpen)
    return () => window.removeEventListener('kyemp3:open-search', onOpen)
  }, [])

  useEffect(() => {
    document.body.style.overflow = overlay ? 'hidden' : ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [overlay])

  useEffect(() => {
    if (overlay) setTimeout(() => inputRef.current?.focus(), 150)
  }, [overlay])

  function go(path: string) {
    setQuery('')
    setOpen(false)
    setOverlay(false)
    navigate(path)
  }

  const hasResults = people.length > 0 || pools.length > 0 || markets.length > 0 || groups.length > 0

  return (
    <>
      {/* ── Desktop expanding search ─────────────────────────── */}
      <div
        className="hidden md:block relative"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        <div
          className={cn(
            'flex items-center rounded-xl border transition-all duration-300 ease-out bg-card',
            open
              ? 'w-64 xl:w-72 border-primary/40 shadow-lg shadow-primary/10 ring-2 ring-primary/10'
              : 'w-36 xl:w-44 border-border/70 hover:border-primary/40'
          )}
        >
          <Search className={cn('ml-3 size-4 shrink-0 transition-colors', open ? 'text-primary' : 'text-muted-foreground')} />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onFocus={() => setOpen(true)}
            placeholder="Search people & pools"
            className="flex-1 bg-transparent outline-none text-sm px-2.5 py-2 min-w-0"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="mr-2 text-muted-foreground hover:text-foreground transition-colors shrink-0"
              aria-label="Clear search"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {open && query && (
          <div
            className="absolute left-0 right-0 top-full mt-2 z-50 rounded-2xl glass border border-border/60 shadow-2xl shadow-black/10 overflow-hidden animate-scale-in"
            onMouseDown={e => e.preventDefault()}
          >
            {loading ? (
              <div className="p-3 space-y-2">
                <div className="h-10 shimmer-bg rounded-lg" />
                <div className="h-10 shimmer-bg rounded-lg" />
                <div className="h-10 shimmer-bg rounded-lg" />
              </div>
            ) : !hasResults ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                <Search className="size-6 mx-auto mb-2 opacity-30" />
                No matches for “{debounced}”
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto py-1.5">
                {people.length > 0 && (
                  <>
                    <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                      <Users className="size-3" /> People
                    </p>
                    {people.map(p => (
                      <button
                        key={p.id}
                        onClick={() => go(`/profile/${p.id}`)}
                        className="w-full flex items-center gap-3 px-3 py-2 hover:bg-primary/5 transition-colors text-left"
                      >
                        <UserAvatar
                          avatar_url={p.avatar_url}
                          display_name={p.display_name}
                          verification_level={p.verification_level}
                          is_verified={p.is_verified}
                          className="size-8"
                        />
                        <div className="flex-1 min-w-0">
                          <span className="text-sm font-semibold flex items-center gap-1">
                            <DisplayName
                              name={p.display_name}
                              level={p.verification_level}
                              isVerified={p.is_verified}
                            />
                          </span>
                          <span className="text-xs text-muted-foreground flex items-center gap-2">
                            <span className="flex items-center gap-0.5">
                              <Star className="size-3 fill-amber-500 text-amber-500" />
                              {p.trust_score?.toFixed(1) ?? '—'}
                            </span>
                            <span>{p.followers_count ?? 0} followers</span>
                          </span>
                        </div>
                        <ChevronRight className="size-4 text-muted-foreground/40 shrink-0" />
                      </button>
                    ))}
                  </>
                )}

                {pools.length > 0 && (
                  <>
                    <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                      <Package className="size-3" /> Pools
                    </p>
                    {pools.map(p => (
                      <button
                        key={p.id}
                        onClick={() => go(`/pools/${p.id}`)}
                        className="w-full flex items-center gap-3 px-3 py-2 hover:bg-primary/5 transition-colors text-left"
                      >
                        <div className="size-8 rounded-lg overflow-hidden bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center shrink-0">
                          {p.image_url ? (
                            <img src={p.image_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Package className="size-4 text-primary/40" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="text-sm font-semibold block truncate">{p.title}</span>
                          <span className="text-xs text-muted-foreground block truncate">
                            {p.organizer?.[0]?.display_name?.split(' ')[0] ?? 'Unknown'}
                          </span>
                        </div>
                        <Badge variant="outline" className="text-[10px] shrink-0">{p.status}</Badge>
                      </button>
                    ))}
                  </>
                )}

                {markets.length > 0 && (
                  <>
                    <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                      <Store className="size-3" /> Markets
                    </p>
                    {markets.map(m => (
                      <button
                        key={m.id}
                        onClick={() => go(`/markets/${m.id}`)}
                        className="w-full flex items-center gap-3 px-3 py-2 hover:bg-primary/5 transition-colors text-left"
                      >
                        <div className="size-8 rounded-lg overflow-hidden bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center shrink-0">
                          {m.cover_image_url ? (
                            <img src={m.cover_image_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Store className="size-4 text-primary/40" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="text-sm font-semibold block truncate">{m.title}</span>
                          <span className="text-xs text-muted-foreground block truncate capitalize">Market</span>
                        </div>
                        <Badge variant="outline" className="text-[10px] shrink-0 capitalize">{m.status}</Badge>
                      </button>
                    ))}
                  </>
                )}

                {groups.length > 0 && (
                  <>
                    <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                      <MessagesSquare className="size-3" /> Groups
                    </p>
                    {groups.map(g => (
                      <button
                        key={g.id}
                        onClick={() => go(`/groups/${g.id}`)}
                        className="w-full flex items-center gap-3 px-3 py-2 hover:bg-primary/5 transition-colors text-left"
                      >
                        <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                          <MessagesSquare className="size-4 text-primary/60" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="text-sm font-semibold block truncate">{g.name}</span>
                          {g.description && <span className="text-xs text-muted-foreground block truncate">{g.description}</span>}
                        </div>
                        <ChevronRight className="size-4 text-muted-foreground/40 shrink-0" />
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Mobile full-screen search overlay ────────────────── */}
      {overlay && (
        <div className="fixed inset-0 z-50 bg-background/60 backdrop-blur-sm animate-fade-in">
          <div className="absolute inset-x-0 top-0 bg-background border-b border-border/60 shadow-2xl shadow-black/10 animate-slide-down">
            <div className="max-w-2xl mx-auto px-4 pt-4 pb-3 space-y-3">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => { setOverlay(false); setQuery('') }}
                  className="size-10 rounded-full border border-border/60 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors shrink-0"
                  aria-label="Close search"
                >
                  <X className="size-5" />
                </button>
                <div className="flex-1 flex items-center rounded-2xl border-2 border-primary/30 bg-muted/40 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/10 transition-all">
                  <Search className="ml-3.5 size-5 text-primary shrink-0" />
                  <input
                    ref={inputRef}
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Search people & pools…"
                    className="flex-1 bg-transparent outline-none text-base px-3 py-3.5 min-w-0"
                  />
                </div>
              </div>

              {!query ? (
                <div className="pt-4 pb-2">
                  <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
                    <TrendingUp className="size-3.5" /> Popular searches
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {['groceries', 'phones', 'rent', 'fashion', 'school fees'].map(s => (
                      <button
                        key={s}
                        onClick={() => setQuery(s)}
                        className="px-3.5 py-2 rounded-full border border-border/70 text-sm font-medium text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/5 transition-colors"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : loading ? (
                <div className="space-y-3 pt-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="h-16 shimmer-bg rounded-xl" />
                  ))}
                </div>
              ) : !hasResults ? (
                <div className="pt-10 pb-6 text-center text-muted-foreground">
                  <Search className="size-10 mx-auto mb-3 opacity-30" />
                  <p className="font-semibold">No matches for “{debounced}”</p>
                  <p className="text-sm text-muted-foreground/70 mt-1">Try a different name or keyword</p>
                </div>
              ) : (
                <div className="max-h-[65vh] overflow-y-auto pb-4">
                  {people.length > 0 && (
                    <>
                      <p className="px-1 pt-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                        <Users className="size-3.5" /> People
                      </p>
                      {people.map(p => (
                        <button
                          key={p.id}
                          onClick={() => go(`/profile/${p.id}`)}
                          className="w-full flex items-center gap-3.5 px-1 py-2.5 hover:bg-muted/50 active:bg-muted/70 rounded-xl transition-colors text-left"
                        >
                          <UserAvatar
                            avatar_url={p.avatar_url}
                            display_name={p.display_name}
                            verification_level={p.verification_level}
                            is_verified={p.is_verified}
                            className="size-11"
                          />
                          <div className="flex-1 min-w-0">
                            <span className="font-semibold text-[15px] flex items-center gap-1.5">
                              <DisplayName
                                name={p.display_name}
                                level={p.verification_level}
                                isVerified={p.is_verified}
                              />
                            </span>
                            {p.bio && <p className="text-sm text-muted-foreground truncate">{p.bio}</p>}
                            <span className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                              <span className="flex items-center gap-0.5">
                                <Star className="size-3 fill-amber-500 text-amber-500" />
                                {p.trust_score?.toFixed(1) ?? '—'}
                              </span>
                              <span>{p.followers_count ?? 0} followers</span>
                            </span>
                          </div>
                          <ChevronRight className="size-4 text-muted-foreground/40 shrink-0" />
                        </button>
                      ))}
                    </>
                  )}

                  {pools.length > 0 && (
                    <>
                      <p className="px-1 pt-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                        <Package className="size-3.5" /> Pools
                      </p>
                      {pools.map(p => (
                        <button
                          key={p.id}
                          onClick={() => go(`/pools/${p.id}`)}
                          className="w-full flex items-center gap-3.5 px-1 py-2.5 hover:bg-muted/50 active:bg-muted/70 rounded-xl transition-colors text-left"
                        >
                          <div className="size-11 rounded-xl overflow-hidden bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center shrink-0">
                            {p.image_url ? (
                              <img src={p.image_url} alt="" className="w-full h-full object-cover" />
                            ) : (
                              <Package className="size-5 text-primary/40" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <span className="font-semibold text-[15px] block truncate">{p.title}</span>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-xs text-muted-foreground truncate">
                                {p.organizer?.[0]?.display_name?.split(' ')[0] ?? 'Unknown'}
                              </span>
                              {p.status === 'open' && (
                                <Badge variant="success" className="text-[10px] px-2 py-0">Open</Badge>
                              )}
                            </div>
                          </div>
                          <ChevronRight className="size-4 text-muted-foreground/40 shrink-0" />
                        </button>
                      ))}
                    </>
                  )}

                  {markets.length > 0 && (
                    <>
                      <p className="px-1 pt-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                        <Store className="size-3.5" /> Markets
                      </p>
                      {markets.map(m => (
                        <button
                          key={m.id}
                          onClick={() => go(`/markets/${m.id}`)}
                          className="w-full flex items-center gap-3.5 px-1 py-2.5 hover:bg-muted/50 active:bg-muted/70 rounded-xl transition-colors text-left"
                        >
                          <div className="size-11 rounded-xl overflow-hidden bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center shrink-0">
                            {m.cover_image_url ? (
                              <img src={m.cover_image_url} alt="" className="w-full h-full object-cover" />
                            ) : (
                              <Store className="size-5 text-primary/40" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <span className="font-semibold text-[15px] block truncate">{m.title}</span>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-xs text-muted-foreground capitalize">Market</span>
                              {m.status === 'open' && (
                                <Badge variant="success" className="text-[10px] px-2 py-0">Open</Badge>
                              )}
                            </div>
                          </div>
                          <ChevronRight className="size-4 text-muted-foreground/40 shrink-0" />
                        </button>
                      ))}
                    </>
                  )}

                  {groups.length > 0 && (
                    <>
                      <p className="px-1 pt-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                        <MessagesSquare className="size-3.5" /> Groups
                      </p>
                      {groups.map(g => (
                        <button
                          key={g.id}
                          onClick={() => go(`/groups/${g.id}`)}
                          className="w-full flex items-center gap-3.5 px-1 py-2.5 hover:bg-muted/50 active:bg-muted/70 rounded-xl transition-colors text-left"
                        >
                          <div className="size-11 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                            <MessagesSquare className="size-5 text-primary/60" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <span className="font-semibold text-[15px] block truncate">{g.name}</span>
                            {g.description && <p className="text-sm text-muted-foreground truncate">{g.description}</p>}
                          </div>
                          <ChevronRight className="size-4 text-muted-foreground/40 shrink-0" />
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
