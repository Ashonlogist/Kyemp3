import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { isPast } from 'date-fns'
import { toast } from 'sonner'
import { db } from '@/lib/db'
import type { Market, MarketProduct, MarketSelection } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { marketCloseAction, marketOrderAction } from '@/lib/api'
import { closesLabel, ghs, paidFor, refundFor } from '@/lib/pools'
import { Icon, Notice, Photo, RoundButton, RoundLink } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { DisplayName } from '@/components/VerifiedBadge'
import UserAvatar from '@/components/UserAvatar'
import ShareSheet from '@/components/ShareSheet'
import { cn } from '@/lib/utils'
import { titled } from '../../shared/pages'

const ORDER_STATUS: Record<string, string> = { pending: 'Waiting for payment', confirmed: 'Paid', paid: 'Paid', refunded: 'Refunded' }

export default function MarketDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [market, setMarket] = useState<Market | null>(null)
  const [products, setProducts] = useState<MarketProduct[]>([])
  const [orders, setOrders] = useState<MarketSelection[]>([])
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([])
  const [cart, setCart] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [shareOpen, setShareOpen] = useState(false)
  const [closeOpen, setCloseOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const userId = profile?.id

  const fetchData = useCallback(async () => {
    if (!id) return
    const [mRes, pRes, sRes, gRes, oRes] = await Promise.all([
      db.from('markets').select('*, creator:profiles!creator_id(id, display_name, avatar_url, verification_level, is_verified)').eq('id', id).maybeSingle(),
      db.from('market_products').select('*').eq('market_id', id).order('created_at', { ascending: true }),
      db.from('market_stats').select('buyer_count, selection_count, total_raised').eq('market_id', id).maybeSingle(),
      userId
        ? db.from('group_members').select('group:groups(id, name)').eq('user_id', userId)
        : Promise.resolve({ data: [] as unknown[] }),
      userId
        ? db.from('market_selections').select('*, product:market_products(*)').eq('market_id', id).eq('buyer_id', userId)
          .in('status', ['pending', 'confirmed', 'paid', 'refunded'])
        : Promise.resolve({ data: [] as unknown[] }),
    ])
    setMarket(mRes.data ? { ...(mRes.data as unknown as Market), ...sRes.data } : null)
    setProducts((pRes.data ?? []) as MarketProduct[])
    setOrders((oRes.data ?? []) as MarketSelection[])
    setGroups(((gRes.data ?? []) as { group: { id: string; name: string } | null }[]).map(r => r.group).filter(g => g !== null))
    setLoading(false)
  }, [id, userId])

  useEffect(() => { void fetchData() }, [fetchData])

  const title = market?.title
  useEffect(() => { if (title) document.title = titled(title) }, [title])

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1920px] lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-4 lg:px-4">
        <Skeleton className="h-[400px] rounded-t-none rounded-b-[38px] lg:h-[700px] lg:rounded-[36px]" />
        <div className="space-y-3 p-5"><Skeleton className="h-[100px]" /><Skeleton className="h-[100px]" /><Skeleton className="h-[100px]" /></div>
      </div>
    )
  }
  if (!market) {
    return <Notice title="We can't find that market"><Button asChild size="lg"><Link to="/markets">See all markets</Link></Button></Notice>
  }

  const isCreator = userId === market.creator_id
  const isOpen = market.status === 'open' && !(market.close_at && isPast(new Date(market.close_at)))
  const count = Object.values(cart).reduce((a, b) => a + b, 0)
  const total = products.reduce((sum, p) => sum + p.unit_price * (cart[p.id] ?? 0), 0)

  /** Steps by one, but never lands between zero and the product's minimum. */
  function change(p: MarketProduct, by: 1 | -1) {
    setCart(prev => {
      const min = Math.max(1, p.min_quantity ?? 1)
      const now = prev[p.id] ?? 0
      let next = now + by
      if (next < min) next = by > 0 ? min : 0
      if (p.max_quantity != null) next = Math.min(next, p.max_quantity)
      const { [p.id]: _, ...rest } = prev
      return next > 0 ? { ...rest, [p.id]: next } : rest
    })
  }

  async function closeMarket() {
    setClosing(true)
    try {
      await marketCloseAction(market!.id)
      toast.success('Market closed. Everyone has their freight share.')
      setCloseOpen(false)
      await fetchData()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not close the market')
    } finally {
      setClosing(false)
    }
  }

  async function cancelOrder(selectionId: string) {
    try {
      await marketOrderAction({ selection_id: selectionId, action: 'cancel' })
      toast.success('Order cancelled')
      void fetchData()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not cancel the order')
    }
  }

  function checkout() {
    if (!profile) return navigate('/auth')
    const items = Object.entries(cart).map(([pid, quantity]) => ({ market_product_id: pid, quantity }))
    navigate(`/markets/${market!.id}/checkout`, { state: { items } })
  }

  return (
    <div className="mx-auto w-full max-w-[1920px] lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-4 lg:px-4">
      <section className="relative h-[400px] overflow-hidden rounded-b-[38px] lg:sticky lg:top-[78px] lg:h-[min(640px,calc(100dvh-94px))] lg:rounded-[36px]">
        <Photo src={market.cover_image_url} kind="market" />
        <div className="absolute inset-x-[18px] top-[18px] flex justify-between lg:inset-x-6 lg:top-6">
          <RoundLink to="/markets" icon="back" label="All markets" tone="glass" />
          <RoundButton icon="share" label="Share" tone="glass" onClick={() => setShareOpen(true)} />
        </div>
        <div className="absolute inset-x-3 bottom-3 rounded-[28px] bg-white/86 p-[18px] text-ink backdrop-blur-xl lg:inset-x-6 lg:bottom-6 lg:p-7">
          <h1 className="text-[27px] leading-[1.05] font-medium tracking-[-0.017em] lg:text-[34px]">{market.title}</h1>
          <div className="mt-2.5 flex justify-between gap-3 text-[15px] text-[#4A4A4E] lg:text-[17px]">
            <span>{market.buyer_count ?? 0} {market.buyer_count === 1 ? 'buyer' : 'buyers'} in</span>
            <span>{!isOpen ? 'Closed' : market.close_at ? closesLabel(market.close_at) : 'No closing date'}</span>
          </div>
        </div>
      </section>

      <div className="flex min-w-0 flex-col px-5 pt-2.5 pb-5 lg:px-[clamp(16px,2.4vw,36px)]">
        {market.creator && (
          <Link to={`/profile/${market.creator_id}`} className="flex items-center gap-3 pt-3.5">
            <UserAvatar avatar_url={market.creator.avatar_url} display_name={market.creator.display_name} className="size-11" />
            <DisplayName name={market.creator.display_name} level={market.creator.verification_level} isVerified={market.creator.is_verified} className="font-semibold" />
          </Link>
        )}
        {market.description && <p className="pt-3.5 text-[17px] whitespace-pre-wrap text-muted-foreground">{market.description}</p>}

        {isCreator && (
          <div className="mt-5 rounded-[30px] bg-muted p-5">
            <h2 className="text-xl font-medium">Manage this market</h2>
            <p className="mt-1 mb-4 text-muted-foreground">{ghs(market.total_raised)} from {market.selection_count ?? 0} {market.selection_count === 1 ? 'order' : 'orders'}</p>
            <div className="flex flex-wrap gap-2">
              {market.status === 'open' && <Button onClick={() => setCloseOpen(true)}>Close and split freight</Button>}
              <Button asChild variant="secondary" className="bg-background"><Link to={`/markets/${market.id}/allocate`}>Orders</Link></Button>
            </div>
          </div>
        )}

        {products.length === 0 && <p className="py-14 text-center text-[17px] text-muted-foreground">Nothing is listed in this market yet.</p>}
        <ul className="xl:grid xl:grid-cols-2 xl:gap-x-8">
          {products.map(p => {
            const qty = cart[p.id] ?? 0
            const soldOut = p.max_quantity != null && (market.selection_count ?? 0) >= p.max_quantity
            const limits = [
              p.min_quantity && p.min_quantity > 1 ? `min ${p.min_quantity}` : '',
              p.max_quantity ? `max ${p.max_quantity}` : '',
            ].filter(Boolean).join(', ')
            return (
              <li key={p.id} className="flex items-center gap-3.5 border-b py-3.5">
                <span className="relative h-[100px] w-[88px] shrink-0 overflow-hidden rounded-[22px]"><Photo src={p.image_url} kind="market" /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[17px] leading-tight font-medium tracking-[-0.006em]">{p.name}</h2>
                  <p className="mt-1 text-muted-foreground">{ghs(p.unit_price)}</p>
                  {limits && <p className="text-[15px] text-muted-foreground">{limits.replace(/^m/, 'M')}</p>}
                </div>
                {!isOpen ? null : soldOut ? <span className="text-[15px] text-muted-foreground">Sold out</span> : (
                  <div className={cn('flex items-center rounded-full p-[3px]', qty > 0 && 'bg-muted')}>
                    {qty > 0 && (
                      <>
                        <button type="button" aria-label={`One fewer ${p.name}`} onClick={() => change(p, -1)} className="flex h-[46px] w-11 items-center justify-center rounded-full"><Icon name="minus" className="size-[18px]" /></button>
                        <span aria-live="polite" className="min-w-5 text-center font-medium tabular-nums">{qty}</span>
                      </>
                    )}
                    <RoundButton icon="plus" label={`Add ${p.name}`} tone={qty > 0 ? 'card' : 'soft'} className={qty > 0 ? 'ml-1.5' : undefined} disabled={p.max_quantity != null && qty >= p.max_quantity} onClick={() => change(p, 1)} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>

        {orders.length > 0 && (
          <section className="pt-8">
            <h2 className="mb-2 text-xl font-medium">Your orders</h2>
            <ul>
              {orders.map(o => (
                <li key={o.id} className="flex items-center justify-between gap-3 border-b py-3.5">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{o.quantity} × {o.product?.name ?? 'Item'}</span>
                    <span className="text-[15px] text-muted-foreground">{ORDER_STATUS[o.status] ?? o.status}</span>
                  </span>
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    {ghs(o.status === 'refunded' ? refundFor(o) : paidFor(o))}
                    {o.status === 'pending' && <Button size="sm" variant="secondary" onClick={() => void cancelOrder(o.id)}>Cancel</Button>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {isOpen && count > 0 && (
          <button type="button" onClick={checkout} className="sticky bottom-[calc(16px+env(safe-area-inset-bottom))] z-10 mt-5 flex min-h-[66px] items-center justify-between rounded-full bg-primary px-6 text-[17px] font-medium text-primary-foreground shadow-[0_8px_30px_rgba(12,12,13,.2)]">
            <span>{profile ? `Check out ${count} ${count === 1 ? 'item' : 'items'}` : 'Sign in to check out'}</span>
            <span>{ghs(total)}</span>
          </button>
        )}
      </div>

      <AlertDialog open={closeOpen} onOpenChange={setCloseOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close this market?</AlertDialogTitle>
            <AlertDialogDescription>No more orders come in, and freight is split between the paid ones. You can't undo this.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={closing}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={closing} onClick={e => { e.preventDefault(); void closeMarket() }}>{closing ? 'Closing…' : 'Close and split freight'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ShareSheet open={shareOpen} onOpenChange={setShareOpen} marketId={market.id} groups={groups} />
    </div>
  )
}
