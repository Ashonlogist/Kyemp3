import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, ShoppingCart, Plus, Minus, Clock, Users, Trash2,
  Share2, CheckCircle2, PackageCheck, Loader2, Lock, ExternalLink
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Market, MarketProduct, MarketSelection } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { marketCloseAction } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { DisplayName } from '@/components/VerifiedBadge'
import ShareSheet from '@/components/ShareSheet'
import { formatDistanceToNow, isPast } from 'date-fns'
import { toast } from 'sonner'

export default function MarketDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [market, setMarket] = useState<Market | null>(null)
  const [products, setProducts] = useState<MarketProduct[]>([])
  const [mySelections, setMySelections] = useState<MarketSelection[]>([])
  const [cart, setCart] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [shareOpen, setShareOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([])

  const fetchData = useCallback(async () => {
    if (!id) return
    const [mRes, pRes, gRes] = await Promise.all([
      supabase.from('markets').select('*, creator:profiles!creator_id(id, display_name, avatar_url, verification_level, is_verified)').eq('id', id).maybeSingle(),
      supabase.from('market_products').select('*').eq('market_id', id).order('created_at', { ascending: true }),
      profile
        ? supabase.from('group_members').select('group:groups(id, name)').eq('user_id', profile.id)
        : Promise.resolve({ data: [] as unknown[] }),
    ])
    const m = mRes.data as unknown as Market | null
    setMarket(m ?? null)
    setProducts((pRes.data ?? []) as MarketProduct[])
    setGroups(((gRes.data ?? []) as unknown as { group: { id: string; name: string } | null }[])
      .map(r => r.group).filter((g): g is { id: string; name: string } => !!g))

    if (m && profile) {
      const [statsRes, selRes] = await Promise.all([
        supabase.from('market_stats').select('*').eq('market_id', id).maybeSingle(),
        supabase
          .from('market_selections')
          .select('*, product:market_products(*)')
          .eq('market_id', id)
          .eq('buyer_id', profile.id)
          .in('status', ['pending', 'confirmed', 'paid', 'refunded']),
      ])
      const s = statsRes.data as { buyer_count: number; selection_count: number; total_raised: number } | null
      setMarket(prev => prev ? { ...prev, ...s } : prev)
      setMySelections((selRes.data ?? []) as MarketSelection[])
    }
    setLoading(false)
  }, [id, profile])

  useEffect(() => { void fetchData() }, [fetchData])

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full rounded-2xl" />
        <div className="grid sm:grid-cols-2 gap-4">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      </div>
    )
  }

  if (!market) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <ShoppingCart className="size-12 text-muted-foreground/40 mx-auto" />
        <p>Market not found.</p>
        <Button asChild><Link to="/markets">Back to Markets</Link></Button>
      </div>
    )
  }

  const isCreator = profile?.id === market.creator_id
  const closePast = market.close_at ? isPast(new Date(market.close_at)) : false
  const isOpen = market.status === 'open' && !closePast
  const totalQty = Object.values(cart).reduce((a, b) => a + b, 0)
  const totalAmount = Object.entries(cart).reduce((sum, [pid, qty]) => {
    const p = products.find(pp => pp.id === pid)
    return sum + (p ? p.unit_price * qty : 0)
  }, 0)

  function setQty(pid: string, qty: number) {
    setCart(prev => {
      const next = { ...prev }
      const product = products.find(p => p.id === pid)
      if (qty <= 0 || (product?.min_quantity && qty < product.min_quantity)) {
        if (qty <= 0) { delete next[pid]; return next }
      }
      next[pid] = Math.min(qty, product?.max_quantity ?? 9999)
      return next
    })
  }

  async function handleClose() {
    if (!market) return
    setClosing(true)
    try {
      await marketCloseAction(market.id)
      toast.success('Market closed. Allocations created.')
      await fetchData()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to close market')
    } finally {
      setClosing(false)
    }
  }

  function checkout() {
    if (!market) return
    const items = Object.entries(cart)
      .map(([pid, qty]) => ({ market_product_id: pid, quantity: qty }))
    if (items.length === 0) return
    navigate(`/markets/${market.id}/checkout`, { state: { items, amount: totalAmount } })
  }

  const statusLabel = market.status === 'open'
    ? (closePast ? 'Closed' : 'Open')
    : market.status.charAt(0).toUpperCase() + market.status.slice(1)

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/markets"><ArrowLeft className="size-4" />Back to Markets</Link>
        </Button>
        <Button variant="outline" size="sm" onClick={() => setShareOpen(true)}>
          <Share2 className="size-4" />Share
        </Button>
      </div>

      {/* Cover */}
      <div className="relative h-56 lg:h-72 rounded-2xl overflow-hidden border border-border/60">
        {market.cover_image_url ? (
          <img src={market.cover_image_url} alt={market.title} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-primary/40 via-primary/15 to-accent/30" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
        <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between gap-3">
          <div>
            <Badge variant={isOpen ? 'success' : market.status === 'closed' ? 'accent' : 'secondary'} className="mb-2">
              {statusLabel}
            </Badge>
            <h1 className="text-2xl lg:text-3xl font-black text-white leading-tight">{market.title}</h1>
            <p className="text-white/80 text-sm mt-1 flex items-center gap-2 flex-wrap">
              <span className="flex items-center gap-1">
                <Users className="size-3.5" />
                <DisplayName
                  name={market.creator?.display_name}
                  level={market.creator?.verification_level}
                  isVerified={market.creator?.is_verified}
                />
              </span>
              {market.close_at && (
                <span className="flex items-center gap-1">
                  <Clock className="size-3.5" />
                  {closePast ? 'Closed' : `Closes ${formatDistanceToNow(new Date(market.close_at), { addSuffix: true })}`}
                </span>
              )}
            </p>
          </div>
        </div>
      </div>

      {market.description && (
        <p className="text-sm text-muted-foreground leading-relaxed">{market.description}</p>
      )}

      {/* Creator actions */}
      {isCreator && (
        <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 flex flex-wrap gap-2 items-center">
          <span className="text-sm font-semibold text-primary mr-auto">Manage this market</span>
          {market.status === 'open' && (
            <Button size="sm" variant="warning" onClick={() => void handleClose()} disabled={closing}>
              {closing ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />}
              Close & Allocate
            </Button>
          )}
          {(market.status === 'closed' || market.status === 'fulfilled') && (
            <Button size="sm" variant="outline" asChild>
              <Link to={`/markets/${market.id}/allocate`}><PackageCheck className="size-4" />Allocation List</Link>
            </Button>
          )}
          <Button size="sm" variant="outline" asChild>
            <Link to={`/markets/${market.id}/allocate`}><PackageCheck className="size-4" />Orders</Link>
          </Button>
        </div>
      )}

      {/* Stats strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl border border-border/60 bg-card p-3 text-center">
          <div className="text-xl font-black text-primary">{market.buyer_count ?? 0}</div>
          <div className="text-xs text-muted-foreground">Buyers</div>
        </div>
        <div className="rounded-xl border border-border/60 bg-card p-3 text-center">
          <div className="text-xl font-black text-primary">{market.selection_count ?? 0}</div>
          <div className="text-xs text-muted-foreground">Orders</div>
        </div>
        <div className="rounded-xl border border-border/60 bg-card p-3 text-center">
          <div className="text-xl font-black text-primary">GHS {(market.total_raised ?? 0).toLocaleString()}</div>
          <div className="text-xs text-muted-foreground">Raised</div>
        </div>
      </div>

      {/* Products */}
      <div>
        <h2 className="font-bold text-lg mb-3 flex items-center gap-2">
          <ShoppingCart className="size-5 text-primary" /> Choose your items
        </h2>
        {products.length === 0 ? (
          <div className="text-center py-12 border border-dashed border-border/70 rounded-2xl text-muted-foreground text-sm">
            No products listed yet.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            {products.map(product => {
              const qty = cart[product.id] ?? 0
              const soldOut = product.max_quantity != null && (market.selection_count ?? 0) >= product.max_quantity
              return (
                <div key={product.id} className="rounded-2xl border border-border/60 bg-card overflow-hidden">
                  {product.image_url && (
                    <div className="h-36 overflow-hidden">
                      <img src={product.image_url} alt={product.name} className="w-full h-full object-cover" />
                    </div>
                  )}
                  <div className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-sm">{product.name}</h3>
                        {product.supplier && <p className="text-xs text-muted-foreground">{product.supplier}</p>}
                      </div>
                      <span className="text-base font-black text-primary shrink-0">GHS {product.unit_price.toLocaleString()}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {product.min_quantity ? `Min ${product.min_quantity} unit${product.min_quantity === 1 ? '' : 's'} · ` : ''}
                      {product.max_quantity ? `Max ${product.max_quantity} units` : 'No max'}
                    </p>
                    {isOpen ? (
                      qty === 0 ? (
                        <Button
                          size="sm" className="w-full"
                          onClick={() => setQty(product.id, Math.max(product.min_quantity ?? 1, 1))}
                          disabled={soldOut}
                        >
                          {soldOut ? 'Sold out' : 'Add to cart'}
                        </Button>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Button size="icon" variant="outline" className="size-8" onClick={() => setQty(product.id, qty - 1)}>
                              <Minus className="size-4" />
                            </Button>
                            <span className="w-8 text-center font-bold text-sm">{qty}</span>
                            <Button size="icon" variant="outline" className="size-8" onClick={() => setQty(product.id, qty + 1)}>
                              <Plus className="size-4" />
                            </Button>
                          </div>
                          <Button size="icon" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={() => setCart(prev => { const n = { ...prev }; delete n[product.id]; return n })}>
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      )
                    ) : (
                      <p className="text-xs text-muted-foreground text-center">Orders closed</p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* My selections */}
      {mySelections.length > 0 && (
        <div>
          <h2 className="font-bold text-lg mb-3 flex items-center gap-2">
            <CheckCircle2 className="size-5 text-success" /> My orders
          </h2>
          <div className="space-y-2">
            {mySelections.map(sel => (
              <div key={sel.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{sel.product?.name ?? 'Order'}</p>
                  <p className="text-xs text-muted-foreground">
                    {sel.quantity} × GHS {sel.product?.unit_price.toLocaleString()}
                    {sel.paystack_reference && <span className="ml-2 font-mono text-[10px]">ref {sel.paystack_reference.slice(0, 16)}…</span>}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant={sel.status === 'confirmed' || sel.status === 'paid' ? 'success' : sel.status === 'pending' ? 'warning' : 'secondary'}>
                    {sel.status}
                  </Badge>
                  {sel.status === 'pending' && (
                    <Button
                      size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive"
                      onClick={async () => {
                        const { marketOrderAction } = await import('@/lib/api')
                        try {
                          await marketOrderAction({ selection_id: sel.id, action: 'cancel' })
                          toast.success('Order cancelled')
                          void fetchData()
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Could not cancel')
                        }
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sticky checkout bar */}
      {isOpen && totalQty > 0 && (
        <div className="sticky bottom-20 sm:bottom-4 z-30">
          <div className="glass border border-border/70 rounded-2xl p-3 flex items-center gap-3 shadow-2xl shadow-black/10">
            <div className="flex-1 min-w-0">
              <p className="text-xs text-muted-foreground">{totalQty} item{totalQty === 1 ? '' : 's'} selected</p>
              <p className="font-black text-lg text-primary">GHS {totalAmount.toLocaleString()}</p>
            </div>
            <Button size="lg" onClick={checkout} className="bg-primary hover:bg-primary/90">
              <ShoppingCart className="size-4" />Checkout
            </Button>
          </div>
        </div>
      )}

      {isCreator && !isOpen && market.status !== 'cancelled' && (
        <div className="rounded-xl border border-border/60 bg-card p-4 flex items-center gap-2">
          <ExternalLink className="size-4 text-muted-foreground" />
          <span className="text-sm text-muted-foreground">
            Buyers can no longer place orders. Track distribution in the allocation list.
          </span>
        </div>
      )}

      <ShareSheet open={shareOpen} onOpenChange={setShareOpen} marketId={market.id} groups={groups} />
    </div>
  )
}
