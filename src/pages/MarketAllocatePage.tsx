import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, PackageCheck, Truck, HandMetal, Banknote, Loader2 } from 'lucide-react'
import { db } from '@/lib/db'
import type { Market, MarketSelection, MarketAllocation, Profile } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { DisplayName } from '@/components/VerifiedBadge'
import { format } from 'date-fns'
import { toast } from 'sonner'

const STATUS_META: Record<string, { label: string; icon: typeof HandMetal; variant: 'secondary' | 'warning' | 'accent' | 'success' }> = {
  pending: { label: 'Pending', icon: PackageCheck, variant: 'secondary' },
  handed_over: { label: 'Handed over', icon: HandMetal, variant: 'warning' },
  shipped: { label: 'Shipped', icon: Truck, variant: 'accent' },
  paid: { label: 'Paid', icon: Banknote, variant: 'success' },
}

interface Row extends Omit<MarketSelection, 'product'> {
  allocation?: MarketAllocation
  product?: { id: string; name: string; unit_price: number }
  buyer?: Profile
}

export default function MarketAllocatePage() {
  const { id } = useParams<{ id: string }>()
  const { profile } = useAuth()
  const [market, setMarket] = useState<Market | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [isCreator, setIsCreator] = useState(false)
  const [updating, setUpdating] = useState<string | null>(null)

  const fetchAll = useCallback(async () => {
    if (!id) return
    const [mRes, selRes] = await Promise.all([
      db.from('markets').select('*').eq('id', id).maybeSingle(),
      db
        .from('market_selections')
        .select('*, product:market_products(id, name, unit_price), buyer:profiles!buyer_id(id, display_name, avatar_url, verification_level, is_verified)')
        .eq('market_id', id)
        .in('status', ['confirmed', 'paid']),
    ])
    const m = mRes.data as Market | null
    setMarket(m ?? null)
    setIsCreator(profile?.id === m?.creator_id)

    const sels = (selRes.data ?? []) as unknown as Row[]
    if (sels.length > 0) {
      const ids = sels.map(s => s.id)
      const { data: allocData } = await db.from('market_allocations').select('*').in('market_selection_id', ids)
      const allocMap = new Map(((allocData ?? []) as MarketAllocation[]).map(a => [a.market_selection_id, a]))
      setRows(sels.map(s => ({ ...s, allocation: allocMap.get(s.id) })))
    } else {
      setRows([])
    }
    setLoading(false)
  }, [id, profile?.id])

  useEffect(() => { void fetchAll() }, [fetchAll])

  async function setStatus(rowId: string, status: MarketAllocation['status']) {
    setUpdating(rowId)
    try {
      const alloc = rows.find(r => r.id === rowId)?.allocation
      if (!alloc) throw new Error('Allocation not found')
      const { error } = await db.from('market_allocations').update({ status }).eq('id', alloc.id)
      if (error) throw error
      setRows(prev => prev.map(r => r.id === rowId ? { ...r, allocation: { ...r.allocation!, status } } : r))
      toast.success('Status updated')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update status')
    } finally {
      setUpdating(null)
    }
  }

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1920px] px-4 lg:px-7 py-8 space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    )
  }

  if (!market) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <p>Market not found.</p>
        <Button asChild><Link to="/markets">Back to Markets</Link></Button>
      </div>
    )
  }

  const totalShipping = rows.reduce((sum, r) => sum + (r.allocation?.shipping_allocated ?? 0), 0)
  const confirmedCount = rows.filter(r => r.allocation).length

  return (
    <div className="mx-auto w-full max-w-[1920px] px-4 lg:px-7 py-6 space-y-6">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" asChild>
          <Link to={`/markets/${market.id}`}><ArrowLeft className="size-4" />Back to Market</Link>
        </Button>
        {!isCreator && profile?.role === 'member' && (
          <Badge variant="secondary">You're viewing orders</Badge>
        )}
      </div>

      <div>
        <h1 className="text-2xl font-extrabold tracking-tight flex items-center gap-2">
          <PackageCheck className="size-6 text-primary" />Allocation List
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          {market.title} · orders to pack and distribute
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl border border-border/60 bg-card p-3 text-center">
          <div className="text-xl font-black text-primary">{rows.length}</div>
          <div className="text-xs text-muted-foreground">Orders</div>
        </div>
        <div className="rounded-xl border border-border/60 bg-card p-3 text-center">
          <div className="text-xl font-black text-primary">{confirmedCount}</div>
          <div className="text-xs text-muted-foreground">Allocated</div>
        </div>
        <div className="rounded-xl border border-border/60 bg-card p-3 text-center">
          <div className="text-xl font-black text-primary">GHS {totalShipping.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
          <div className="text-xs text-muted-foreground">Shipping split</div>
        </div>
      </div>

      <div className="bg-muted/50 rounded-xl p-4 text-sm text-muted-foreground">
        <p>
          <strong className="text-foreground">Proportional shipping split:</strong> the market's{' '}
          GHS {market.shipping_fee_ghs.toLocaleString()} shipping pool is divided across buyers in proportion
          to their order value. Each buyer's share is shown below.
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-border/70 rounded-2xl text-muted-foreground">
          <PackageCheck className="size-10 mx-auto mb-3 opacity-30" />
          No confirmed orders yet.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 min-[94rem]:grid-cols-3">
          {rows.map(row => {
            const meta = STATUS_META[row.allocation?.status ?? 'pending']
            const Icon = meta.icon
            return (
              <div key={row.id} className="rounded-xl border border-border/60 bg-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-sm flex items-center gap-1.5">
                      <DisplayName
                        name={row.buyer?.display_name}
                        level={row.buyer?.verification_level}
                        isVerified={row.buyer?.is_verified}
                      />
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">
                      {row.product?.name} · {row.quantity} × GHS {row.product?.unit_price.toLocaleString()}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Order total: <span className="font-bold text-foreground">GHS {row.amount.toLocaleString()}</span>
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs text-muted-foreground">Shipping share</div>
                    <div className="font-black text-primary">
                      GHS {(row.allocation?.shipping_allocated ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </div>
                    <Badge variant={meta.variant} className="mt-1.5">
                      <Icon className="size-3 mr-1" />{meta.label}
                    </Badge>
                  </div>
                </div>

                {isCreator && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-border/50">
                    {(Object.keys(STATUS_META) as MarketAllocation['status'][]).map(status => {
                      const st = STATUS_META[status]
                      const active = (row.allocation?.status ?? 'pending') === status
                      return (
                        <Button
                          key={status}
                          size="sm"
                          variant={active ? 'default' : 'outline'}
                          className="h-8 text-xs"
                          disabled={updating === row.id}
                          onClick={() => void setStatus(row.id, status)}
                        >
                          {updating === row.id && active && <Loader2 className="size-3 mr-1 animate-spin" />}
                          {status.charAt(0).toUpperCase() + status.slice(1).replace('_', ' ')}
                        </Button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground text-center">
        Generated on {format(new Date(market.updated_at), 'PPP p')} · shipping pool GHS {market.shipping_fee_ghs.toLocaleString()}
      </p>
    </div>
  )
}
