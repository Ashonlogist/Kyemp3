import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { picksText, type Pick } from '../../shared/options'
import { db } from '@/lib/db'
import { fulfillmentAction } from '@/lib/api'
import type { Pool } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { ghs, paidFor } from '@/lib/pools'
import { Icon, Notice, Photo } from '@/components/kit'
import AccountMenu from '@/components/AccountMenu'
import UserAvatar from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'

interface Order {
  id: string
  pool_id: string
  amount: number
  picks?: Pick[] | null
  fee_ghs?: number
  processing_fee_ghs?: number
  units: number
  fulfillment_status: string | null
  fulfillment_method: 'pickup' | 'delivery' | null
  pickup_code: string | null
  delivery_partner: string | null
  delivery_tracking_ref: string | null
  user: { display_name?: string | null; phone?: string | null; avatar_url?: string | null } | null
}

type Action = Parameters<typeof fulfillmentAction>[0]

const CODE_LENGTH = 6
const IDLE = "Type the buyer's 6-character code."
/** The text that goes with each step. */
const TEXT_FOR: Record<string, string> = { ready_pickup: 'order_ready_pickup', out_for_delivery: 'order_out_for_delivery' }
const nameOf = (o: Order) => o.user?.display_name ?? 'Member'
const unitsOf = (o: Order) => `${o.units} ${o.units === 1 ? 'unit' : 'units'}`

export default function StaffDashboard() {
  const { profile } = useAuth()
  const isStaff = profile?.role === 'staff' || profile?.role === 'admin'
  const [pools, setPools] = useState<Pool[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  // "order id, kind of text" for each text that never arrived.
  const [missed, setMissed] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  const [message, setMessage] = useState(IDLE)
  const [form, setForm] = useState<{ kind: 'delivery' | 'dispatch'; order: Order } | null>(null)

  const load = useCallback(async () => {
    const { data: poolData, error } = await db
      .from('pools').select('*').in('status', ['confirmed_purchasing', 'purchased', 'fulfilled']).order('deadline', { ascending: false })
    if (error) { toast.error("Couldn't load the orders"); setLoading(false); return }
    const list = (poolData ?? []) as Pool[]
    const { data: orderData } = list.length > 0
      ? await db
        .from('pool_contributions').select('*, user:profiles!user_id(display_name, phone, avatar_url)')
        .in('pool_id', list.map(p => p.id)).eq('status', 'confirmed').order('created_at')
      : { data: [] }
    const { data: failed } = list.length > 0
      ? await db.from('sms_messages').select('contribution_id, type').in('pool_id', list.map(p => p.id)).in('type', Object.values(TEXT_FOR)).eq('status', 'failed')
      : { data: [] }
    setMissed(new Set(((failed ?? []) as { contribution_id: string | null; type: string }[]).map(t => `${t.contribution_id} ${t.type}`)))
    setPools(list)
    setOrders((orderData ?? []) as unknown as Order[])
    setLoading(false)
  }, [])

  useEffect(() => { if (isStaff) void load() }, [isStaff, load])

  if (!isStaff) {
    return <Notice title="This page is for staff" body="Orders are handed over from here."><Button asChild size="lg"><Link to="/pools">See open pools</Link></Button></Notice>
  }

  async function run(action: Action, done: string) {
    setBusy(true)
    try {
      await fulfillmentAction(action)
      toast.success(done)
      await load()
      return true
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'That didn\'t work')
      return false
    } finally {
      setBusy(false)
    }
  }

  const titleOf = (o: Order) => pools.find(p => p.id === o.pool_id)?.title ?? 'their order'
  const byCode = (c: string) => orders.find(o => o.pickup_code?.toUpperCase() === c)

  function typeCode(value: string) {
    const next = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH)
    setCode(next)
    const match = next.length === CODE_LENGTH ? byCode(next) : undefined
    setMessage(match ? `${nameOf(match)}, ${unitsOf(match)} of ${titleOf(match)}` : next.length === CODE_LENGTH ? 'No order has that code.' : IDLE)
  }

  async function handOver(e: React.FormEvent) {
    e.preventDefault()
    const order = byCode(code)
    if (!order) return setMessage(code.length === CODE_LENGTH ? 'No order has that code.' : IDLE)
    if (order.fulfillment_status === 'delivered') return setMessage(`${nameOf(order)} already collected.`)
    if (order.fulfillment_status !== 'ready_pickup') return setMessage(`${nameOf(order)}'s order isn't ready yet.`)
    if (await run({ action: 'delivered', contribution_id: order.id }, 'Handed over')) {
      setMessage(`Done. Give ${nameOf(order)} ${unitsOf(order)} of ${titleOf(order)}.`)
      setCode('')
    }
  }

  const active = pools.filter(p => p.status !== 'fulfilled')
  const finished = pools.filter(p => p.status === 'fulfilled')
  const cover = active[0] ?? finished[0]

  const section = (pool: Pool) => {
    const list = orders.filter(o => o.pool_id === pool.id)
    const done = list.filter(o => o.fulfillment_status === 'delivered').length
    return (
      <section key={pool.id} className="pb-9">
        <div className="mb-3.5 flex items-end justify-between gap-4">
          <h2 className="text-2xl leading-tight font-medium"><Link to={`/pools/${pool.id}`}>{pool.title}</Link></h2>
          <span className="whitespace-nowrap text-muted-foreground">{done} of {list.length} done</span>
        </div>
        {pool.status === 'confirmed_purchasing'
          ? <p className="border-t py-4 text-muted-foreground">Waiting for the purchase. Orders can go out once it's marked as purchased.</p>
          : list.length === 0 ? <p className="border-t py-4 text-muted-foreground">Nobody has a paid order in this pool.</p>
          : (
            <ul>
              {list.map(o => <OrderRow key={o.id} order={o} textFailed={missed.has(`${o.id} ${TEXT_FOR[o.fulfillment_status ?? '']}`)} busy={busy} run={run} openForm={kind => setForm({ kind, order: o })} />)}
            </ul>
          )}
      </section>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1920px] lg:grid lg:grid-cols-[minmax(380px,1fr)_1.4fr] lg:items-start lg:gap-10 lg:px-7">
      <section className="relative rounded-b-[38px] bg-ink px-5 pt-5 pb-6 text-white lg:sticky lg:top-[86px] lg:rounded-[36px] lg:p-8">
        <div className="absolute inset-0 overflow-hidden rounded-[inherit]"><Photo src={cover?.image_url} kind={cover?.pool_type} className="scale-130 blur-[30px] brightness-[.42]" /></div>
        <div className="relative z-10 flex items-center justify-between">
          <h1 className="text-2xl font-medium">Hand over</h1>
          <div className="lg:hidden"><AccountMenu /></div>
        </div>
        <form onSubmit={handOver} className="relative">
          <label className="mt-[34px] block text-center text-white/88">
            Pickup code
            <input
              value={code} onChange={e => typeCode(e.target.value)} placeholder="······" autoComplete="off" autoCapitalize="characters" spellCheck={false}
              className="mt-1 block min-h-[84px] w-full rounded-3xl bg-transparent pl-[.1em] text-center text-[clamp(44px,14vw,64px)] tracking-[.1em] text-white uppercase tabular-nums placeholder:text-white/40"
            />
          </label>
          <p aria-live="polite" className="glass-photo mt-[18px] rounded-[26px] px-4 py-3.5 text-center">{message}</p>
          <Button type="submit" size="lg" variant="white" className="mt-2.5 w-full" disabled={busy}>Hand over</Button>
        </form>
      </section>

      <div className="min-w-0 px-5 pt-[26px] lg:px-0 lg:pt-4">
        {loading ? (
          <div className="space-y-3"><Skeleton className="h-8 w-52" /><Skeleton className="h-[72px]" /><Skeleton className="h-[72px]" /></div>
        ) : (
          <>
            {active.length === 0 && <p className="py-12 text-center text-[17px] text-muted-foreground">Nothing to hand over. Pools show up here once their order is placed.</p>}
            {active.map(section)}
            {finished.length > 0 && (
              <details className="group border-t">
                <summary className="flex min-h-16 list-none items-center justify-between text-[17px] font-medium">
                  Finished pools ({finished.length})<Icon name="plus" className="transition-transform group-open:rotate-45" />
                </summary>
                <div className="pt-4">{finished.map(section)}</div>
              </details>
            )}
          </>
        )}
      </div>

      {form && <OrderForm key={form.order.id + form.kind} {...form} busy={busy} run={run} onClose={() => setForm(null)} />}
    </div>
  )
}

function OrderRow({ order: o, textFailed, busy, run, openForm }: {
  order: Order; textFailed: boolean; busy: boolean; run: (a: Action, done: string) => Promise<boolean>; openForm: (kind: 'delivery' | 'dispatch') => void
}) {
  const status = o.fulfillment_status ?? 'pending'
  const courier = [o.delivery_partner, o.delivery_tracking_ref].filter(Boolean).join(', ')
  const how = o.fulfillment_method === 'pickup' ? 'Pickup' : o.fulfillment_method === 'delivery' ? courier || 'Delivery' : 'Not chosen yet'
  const act = (a: Action, done: string, label: string) => (
    <Button variant="secondary" disabled={busy} onClick={() => void run(a, done)}>{label}</Button>
  )
  return (
    <li className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t py-[13px]">
      <UserAvatar display_name={o.user?.display_name} avatar_url={o.user?.avatar_url} className="size-[46px]" />
      <div className="min-w-32 flex-1">
        <div className="truncate text-[17px] font-medium tracking-[-0.004em]">{nameOf(o)}</div>
        <div className="text-[15px] text-muted-foreground">{how}, {o.picks?.length ? picksText(o.picks) : unitsOf(o)}</div>
        {o.user?.phone && <a href={`tel:${o.user.phone}`} className="text-[15px] text-muted-foreground underline underline-offset-2">{o.user.phone}</a>}
        {textFailed && <p className="text-[15px] text-destructive">Text didn't arrive. Call them.</p>}
      </div>
      <div className="flex items-center gap-1.5 text-[15px] text-muted-foreground">
        {status === 'delivered' ? (o.fulfillment_method === 'delivery' ? 'Delivered' : 'Collected')
          : status === 'ready_pickup' ? <>Has a code {act({ action: 'delivered', contribution_id: o.id }, 'Marked as collected', 'Collected')}</>
          : status === 'out_for_delivery' ? act({ action: 'delivered', contribution_id: o.id }, 'Marked as delivered', 'Mark delivered')
          : o.fulfillment_method === 'pickup' ? act({ action: 'ready_pickup', contribution_id: o.id }, `${nameOf(o)} has their code`, 'Mark ready')
          : o.fulfillment_method === 'delivery' ? <Button variant="secondary" disabled={busy} onClick={() => openForm('dispatch')}>Send out</Button>
          : (
            <>
              {act({ action: 'set_method', contribution_id: o.id, method: 'pickup' }, 'Set to pickup', 'Pickup')}
              <Button variant="secondary" disabled={busy} onClick={() => openForm('delivery')}>Delivery</Button>
            </>
          )}
      </div>
    </li>
  )
}

function OrderForm({ kind, order, busy, run, onClose }: {
  kind: 'delivery' | 'dispatch'; order: Order; busy: boolean; run: (a: Action, done: string) => Promise<boolean>; onClose: () => void
}) {
  const [fee, setFee] = useState('')
  const [partner, setPartner] = useState('')
  const [tracking, setTracking] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const ok = kind === 'delivery'
      ? await run({ action: 'set_method', contribution_id: order.id, method: 'delivery', delivery_fee_ghs: Number(fee) || undefined }, 'Set to delivery')
      : await run({ action: 'out_for_delivery', contribution_id: order.id, partner: partner.trim() || undefined, tracking_ref: tracking.trim() || undefined }, 'Sent out')
    if (ok) onClose()
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind === 'delivery' ? `Deliver to ${nameOf(order)}` : `Send out ${nameOf(order)}'s order`}</DialogTitle>
          <DialogDescription>{unitsOf(order)}, {ghs(paidFor(order))} paid</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {kind === 'delivery' ? (
            <div className="space-y-2"><Label htmlFor="fee">Delivery fee in GHS (optional)</Label><Input id="fee" type="number" min="0" step="0.01" inputMode="decimal" value={fee} onChange={e => setFee(e.target.value)} /></div>
          ) : (
            <>
              <div className="space-y-2"><Label htmlFor="partner">Courier (optional)</Label><Input id="partner" value={partner} onChange={e => setPartner(e.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="tracking">Tracking number (optional)</Label><Input id="tracking" value={tracking} onChange={e => setTracking(e.target.value)} /></div>
            </>
          )}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>{kind === 'delivery' ? 'Set to delivery' : 'Send out'}</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
