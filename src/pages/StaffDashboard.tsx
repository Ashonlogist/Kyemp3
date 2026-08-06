import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { PackageCheck, MapPin, Truck, RefreshCw, ChevronDown, ChevronRight } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { fulfillmentAction } from '@/lib/api'
import type { Pool } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'

type OrderRow = {
  id: string
  user_id: string
  amount: number
  fulfillment_status: string | null
  fulfillment_method: 'pickup' | 'delivery' | null
  pickup_code: string | null
  pickup_verified_at: string | null
  delivery_partner: string | null
  delivery_tracking_ref: string | null
  delivery_fee_ghs: number | null
  delivered_at: string | null
  user: { display_name?: string; phone?: string } | null
}

const STATUS_BADGE: Record<string, { label: string; variant: 'secondary' | 'success' | 'accent' | 'warning' }> = {
  pending: { label: 'Pending', variant: 'secondary' },
  ready_pickup: { label: 'Ready for Pickup', variant: 'accent' },
  out_for_delivery: { label: 'Out for Delivery', variant: 'warning' },
  delivered: { label: 'Delivered', variant: 'success' },
}

export default function StaffDashboard() {
  const { profile } = useAuth()
  const isStaff = profile?.role === 'staff' || profile?.role === 'admin'

  const [pools, setPools] = useState<Pool[]>([])
  const [orders, setOrders] = useState<Record<string, OrderRow[]>>({})
  const [expanded, setExpanded] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [deliveryFeeInput, setDeliveryFeeInput] = useState<Record<string, string>>({})
  const [deliveryPartner, setDeliveryPartner] = useState<Record<string, string>>({})
  const [trackingInput, setTrackingInput] = useState<Record<string, string>>({})

  useEffect(() => {
    if (isStaff) fetchPools()
    else setLoading(false)
  }, [profile])

  async function fetchPools() {
    setLoading(true)
    const { data } = await supabase
      .from('pools')
      .select('*, organizer:profiles!organizer_id(display_name)')
      .in('status', ['confirmed_purchasing', 'purchased', 'fulfilled'])
      .order('deadline', { ascending: false })
    setPools((data ?? []) as unknown as Pool[])
    setLoading(false)
  }

  async function loadOrders(poolId: string) {
    if (orders[poolId]) return
    const { data } = await supabase
      .from('pool_contributions')
      .select('*, user:profiles!user_id(display_name, phone)')
      .eq('pool_id', poolId)
      .eq('status', 'confirmed')
      .order('created_at')
    setOrders(prev => ({ ...prev, [poolId]: (data ?? []) as unknown as OrderRow[] }))
  }

  async function run(action: Parameters<typeof fulfillmentAction>[0], orderId: string, poolId: string, successMsg: string) {
    setBusy(`${action.action}:${orderId}`)
    try {
      await fulfillmentAction(action)
      toast.success(successMsg)
      const { data } = await supabase
        .from('pool_contributions')
        .select('*, user:profiles!user_id(display_name, phone)')
        .eq('pool_id', poolId)
        .eq('status', 'confirmed')
        .order('created_at')
      setOrders(prev => ({ ...prev, [poolId]: (data ?? []) as unknown as OrderRow[] }))
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Action failed')
    } finally {
      setBusy(null)
    }
  }

  if (!profile || !isStaff) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <PackageCheck className="size-12 mx-auto mb-3 opacity-30" />
        <h1 className="text-xl font-bold mb-2">Staff access only</h1>
        <p className="text-sm text-muted-foreground mb-6">
          This dashboard is for Kyemp3 staff managing order fulfilment.
        </p>
        <Button asChild><Link to="/pools">Browse pools</Link></Button>
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Staff Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Manage pickup and delivery of orders for purchased pools.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={fetchPools} disabled={loading}>
          <RefreshCw className="size-4 mr-1" />Refresh
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : pools.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <PackageCheck className="size-10 mx-auto mb-2 opacity-30" />
          <p>No purchased pools awaiting fulfilment yet.</p>
        </div>
      ) : pools.map(pool => (
        <Card key={pool.id}>
          <CardContent className="pt-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <Link to={`/pools/${pool.id}`} className="font-semibold hover:underline text-sm">{pool.title}</Link>
                <div className="flex gap-2 mt-1 flex-wrap">
                  <Badge variant="secondary" className="text-xs">{pool.pool_type}</Badge>
                  <Badge variant={pool.status === 'fulfilled' ? 'success' : 'accent'} className="text-xs capitalize">
                    {pool.status.replace(/_/g, ' ')}
                  </Badge>
                  {pool.status === 'confirmed_purchasing' && (
                    <span className="text-xs text-muted-foreground">
                      Closed — awaiting admin to mark as purchased.
                    </span>
                  )}
                  {pool.status === 'purchased' && (
                    <span className="text-xs text-muted-foreground">
                      Purchase done — manage each member's pickup or delivery below.
                    </span>
                  )}
                  {pool.status === 'fulfilled' && (
                    <span className="text-xs text-muted-foreground">
                      All items distributed.
                    </span>
                  )}
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const next = expanded === pool.id ? null : pool.id
                  setExpanded(next)
                  if (next) void loadOrders(pool.id)
                }}
              >
                {expanded === pool.id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                {expanded === pool.id ? 'Collapse' : 'Manage Orders'}
              </Button>
            </div>

            {expanded === pool.id && (
              <div className="space-y-2 pt-1">
                {!orders[pool.id] ? (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                ) : orders[pool.id].length === 0 ? (
                  <p className="text-sm text-muted-foreground">No confirmed participants yet.</p>
                ) : orders[pool.id].map(o => {
                  const badge = STATUS_BADGE[o.fulfillment_status ?? 'pending'] ?? STATUS_BADGE.pending
                  const isPending = !o.fulfillment_status || o.fulfillment_status === 'pending'
                  const busyKey = `${o.id}`
                  return (
                    <div key={o.id} className="bg-muted/40 rounded-lg px-3 py-3 space-y-2">
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div>
                          <div className="text-sm font-medium">
                            {(o.user as { display_name?: string })?.display_name ?? 'Member'}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            GHS {Number(o.amount).toLocaleString()}
                            {o.user?.phone ? ` · ${o.user.phone}` : ''}
                          </div>
                        </div>
                        <Badge variant={badge.variant} className="text-xs">{badge.label}</Badge>
                      </div>

                      {o.fulfillment_method && (
                        <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                          {o.fulfillment_method === 'pickup' ? <MapPin className="size-3" /> : <Truck className="size-3" />}
                          {o.fulfillment_method === 'pickup' ? 'Pickup' : 'Delivery'}
                          {o.fulfillment_method === 'pickup' && o.pickup_code && (
                            <span className="font-mono font-semibold text-foreground ml-1 tracking-widest">
                              {o.pickup_code}
                            </span>
                          )}
                          {o.fulfillment_method === 'delivery' && (
                            <span className="ml-1">
                              {o.delivery_partner ?? ''}
                              {o.delivery_tracking_ref ? ` · ${o.delivery_tracking_ref}` : ''}
                              {o.delivery_fee_ghs != null ? ` · GHS ${o.delivery_fee_ghs}` : ''}
                            </span>
                          )}
                        </div>
                      )}

                      {o.fulfillment_status === 'delivered' && o.delivered_at && (
                        <div className="text-xs text-muted-foreground">
                          Delivered {new Date(o.delivered_at).toLocaleString()}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {!o.fulfillment_method && (
                          <>
                            <Button size="sm" variant="outline" disabled={busy === busyKey}
                              onClick={() => run({ action: 'set_method', contribution_id: o.id, method: 'pickup' }, o.id, pool.id, 'Fulfilment method set to pickup')}>
                              <MapPin className="size-4" />Pickup
                            </Button>
                            <Input
                              placeholder="Delivery fee GHS (optional)"
                              value={deliveryFeeInput[o.id] ?? ''}
                              onChange={e => setDeliveryFeeInput(p => ({ ...p, [o.id]: e.target.value }))}
                              className="h-8 w-36 text-xs"
                            />
                            <Button size="sm" variant="outline" disabled={busy === busyKey}
                              onClick={() => run({ action: 'set_method', contribution_id: o.id, method: 'delivery', delivery_fee_ghs: Number(deliveryFeeInput[o.id] || 0) || undefined }, o.id, pool.id, 'Fulfilment method set to delivery')}>
                              <Truck className="size-4" />Delivery
                            </Button>
                          </>
                        )}

                        {o.fulfillment_method === 'pickup' && isPending && (
                          <Button size="sm" variant="success" disabled={busy === busyKey}
                            onClick={() => run({ action: 'ready_pickup', contribution_id: o.id }, o.id, pool.id, 'Order marked ready for pickup')}>
                            <MapPin className="size-4" />Mark Ready for Pickup
                          </Button>
                        )}

                        {o.fulfillment_method === 'delivery' && isPending && (
                          <>
                            <Input
                              placeholder="Courier (optional)"
                              value={deliveryPartner[o.id] ?? ''}
                              onChange={e => setDeliveryPartner(p => ({ ...p, [o.id]: e.target.value }))}
                              className="h-8 w-40 text-xs"
                            />
                            <Input
                              placeholder="Tracking ref (optional)"
                              value={trackingInput[o.id] ?? ''}
                              onChange={e => setTrackingInput(p => ({ ...p, [o.id]: e.target.value }))}
                              className="h-8 w-36 text-xs"
                            />
                            <Button size="sm" variant="success" disabled={busy === busyKey}
                              onClick={() => run({
                                action: 'out_for_delivery',
                                contribution_id: o.id,
                                partner: deliveryPartner[o.id] || undefined,
                                tracking_ref: trackingInput[o.id] || undefined,
                              }, o.id, pool.id, 'Order out for delivery')}>
                              <Truck className="size-4" />Dispatch
                            </Button>
                          </>
                        )}

                        {(o.fulfillment_status === 'ready_pickup' || o.fulfillment_status === 'out_for_delivery') && (
                          <Button size="sm" variant="success" disabled={busy === busyKey}
                            onClick={() => run({ action: 'delivered', contribution_id: o.id }, o.id, pool.id, 'Order marked delivered')}>
                            <PackageCheck className="size-4" />Mark Delivered
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
