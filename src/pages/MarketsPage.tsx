import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ShoppingCart, Plus, Clock, Users, ArrowRight, Package, Search, Store } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Market } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDistanceToNow, isPast } from 'date-fns'

const STATUS_BADGE: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'destructive' | 'secondary' | 'accent' }> = {
  draft: { label: 'Draft', variant: 'secondary' },
  open: { label: 'Open', variant: 'success' },
  closed: { label: 'Closed', variant: 'accent' },
  fulfilled: { label: 'Fulfilled', variant: 'secondary' },
  cancelled: { label: 'Cancelled', variant: 'destructive' },
}

export default function MarketsPage() {
  const { profile } = useAuth()
  const [markets, setMarkets] = useState<Market[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')

  useEffect(() => {
    fetchMarkets()
    const interval = setInterval(fetchMarkets, 30000)
    return () => clearInterval(interval)
  }, [])

  async function fetchMarkets() {
    const { data, error } = await supabase
      .from('markets')
      .select('*, creator:profiles!creator_id(id, display_name, avatar_url, verification_level, is_verified)')
      .in('status', ['open', 'closed', 'fulfilled'])
      .order('created_at', { ascending: false })

    if (!error && data) {
      const ids = (data as { id: string }[]).map(m => m.id)
      const { data: statsData } = ids.length > 0
        ? await supabase.from('market_stats').select('*').in('market_id', ids)
        : { data: [] }
      const statsMap = new Map((statsData ?? []).map((s: { market_id: string; buyer_count: number; selection_count: number; total_raised: number }) => [s.market_id, s]))
      setMarkets((data as unknown as Market[]).map(m => {
        const s = statsMap.get(m.id)
        return { ...m, buyer_count: s?.buyer_count ?? 0, selection_count: s?.selection_count ?? 0, total_raised: s?.total_raised ?? 0 }
      }))
    }
    setLoading(false)
  }

  const filtered = markets.filter(m =>
    !query.trim() ||
    m.title.toLowerCase().includes(query.toLowerCase()) ||
    (m.description ?? '').toLowerCase().includes(query.toLowerCase())
  )

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight flex items-center gap-2">
            <Store className="size-6 text-primary" />
            Markets
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Group-buy deals curated by organizers. Pick your items, we pool the orders.
          </p>
        </div>
        {profile && (
          <Button asChild className="bg-primary hover:bg-primary/90">
            <Link to="/markets/new"><Plus className="size-4" />Create Market</Link>
          </Button>
        )}
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search markets…"
          className="pl-9"
        />
      </div>

      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-64 rounded-2xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 space-y-4">
          <div className="size-20 mx-auto rounded-3xl bg-primary/10 flex items-center justify-center">
            <ShoppingCart className="size-9 text-primary" />
          </div>
          <h3 className="font-bold text-xl">No markets found</h3>
          <p className="text-muted-foreground max-w-sm mx-auto">
            {query ? `Nothing matches "${query}".` : 'Be the first to open a group-buy market!'}
          </p>
          {profile && (
            <Button asChild size="lg" className="mt-2">
              <Link to="/markets/new"><Plus className="size-4" />Create a Market</Link>
            </Button>
          )}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map(market => {
            const status = STATUS_BADGE[market.status] ?? { label: market.status, variant: 'secondary' as const }
            const closePast = market.close_at ? isPast(new Date(market.close_at)) : false
            return (
              <Link
                key={market.id}
                to={`/markets/${market.id}`}
                className="group rounded-2xl border border-border/60 bg-card overflow-hidden shadow-sm hover:border-primary/30 hover:shadow-lg transition-all card-hover"
              >
                <div className="relative h-40 overflow-hidden">
                  {market.cover_image_url ? (
                    <img src={market.cover_image_url} alt={market.title} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-primary/30 via-primary/10 to-accent/20 flex items-center justify-center">
                      <ShoppingCart className="size-12 text-white/40" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                  <div className="absolute top-3 right-3">
                    <Badge variant={status.variant} className="text-xs font-bold shadow-lg backdrop-blur-sm">{status.label}</Badge>
                  </div>
                  <div className="absolute bottom-3 left-3 flex items-center gap-1.5 bg-black/40 backdrop-blur-sm rounded-full px-2.5 py-1">
                    <Users className="size-3 text-white/80" />
                    <span className="text-white/90 text-[10px] font-semibold">
                      {market.buyer_count ?? 0} buyer{(market.buyer_count ?? 0) === 1 ? '' : 's'}
                    </span>
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  <h3 className="font-bold text-sm leading-tight line-clamp-2 group-hover:text-primary transition-colors">
                    {market.title}
                  </h3>
                  <p className="text-xs text-muted-foreground line-clamp-2">{market.description}</p>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock className="size-3" />
                      {market.close_at
                        ? (closePast ? 'Closed' : `Closes ${formatDistanceToNow(new Date(market.close_at), { addSuffix: true })}`)
                        : 'No deadline'}
                    </span>
                    {(market.total_raised ?? 0) > 0 && (
                      <span className="font-bold text-primary">GHS {market.total_raised?.toLocaleString()}</span>
                    )}
                  </div>
                  {market.products && market.products.length > 0 && (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Package className="size-3" />
                      {market.products.length} item{market.products.length === 1 ? '' : 's'}
                    </div>
                  )}
                </div>
              </Link>
            )
          })}
        </div>
      )}

      <div className="flex justify-center">
        <Button variant="outline" asChild>
          <Link to="/pools"><ArrowRight className="size-4 rotate-180" />Browse Pools</Link>
        </Button>
      </div>
    </div>
  )
}
