import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { db } from '@/lib/db'
import { flagDispute, poolStatusAction } from '@/lib/api'
import type { Pool, PoolContribution, PoolTrackingStep, Profile } from '@/types'
import { picksText } from '../../shared/options'
import { CostLines } from '@/components/PriceCalculator'
import { TrackingForm, TrackingSteps } from '@/components/PoolTracking'
import { useAuth } from '@/contexts/AuthContext'
import { FEE_PERCENT, PAYSTACK_PERCENT, closesLabel, firstName, ghs, isJoinable, poolFill, poolPrice, paidFor, withPoolStats } from '@/lib/pools'
import { Bar, Icon, Money, Photo, RoundButton, RoundLink, Steps } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel,
} from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import CommentSection from '@/components/CommentSection'
import FollowButton from '@/components/FollowButton'
import LikeButton from '@/components/LikeButton'
import OrganizerRating from '@/components/OrganizerRating'
import PoolChatRoom from '@/components/PoolChatRoom'
import PoolGallery from '@/components/PoolGallery'
import PoolDescription, { parseDescription } from '@/components/PoolDescription'
import ShareSheet from '@/components/ShareSheet'
import UserAvatar, { AvatarStack } from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import { titled } from '../../shared/pages'

const STATUS_NOTE: Partial<Record<Pool['status'], string>> = {
  pending_approval: "An admin is checking this pool. Nobody can pay until it's approved.",
  confirmed_purchasing: 'This pool is closed and the order is being placed.',
  purchased: "The order is placed. You'll hear from us when it's ready.",
  fulfilled: 'Everyone in this pool has their order.',
  failed_refunded: "This pool didn't fill, so everyone was refunded.",
}

export default function PoolDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const userId = profile?.id
  const isAdmin = profile?.role === 'admin'
  const [pool, setPool] = useState<Pool | null>(null)
  const [mine, setMine] = useState<PoolContribution | null>(null)
  const [members, setMembers] = useState<Pick<Profile, 'id' | 'display_name' | 'avatar_url'>[]>([])
  const [tracking, setTracking] = useState<PoolTrackingStep[]>([])
  const [toOrder, setToOrder] = useState<{ label: string; units: number }[]>([])
  // Assume there's money in it until the server says otherwise.
  const [hasMoney, setHasMoney] = useState(true)
  const [showChat, setShowChat] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [confirming, setConfirming] = useState<'delete' | 'close' | null>(null)
  const [disputeOpen, setDisputeOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const fetchPool = useCallback(async () => {
    if (!id) return
    const { data, error } = await db
      .from('pools')
      .select('*, organizer:profiles!organizer_id(id, display_name, trust_score, avatar_url, created_at, is_verified, verification_level)')
      .eq('id', id)
      .maybeSingle()
    // A failed refresh keeps what's on screen; only a missing pool sends people away.
    if (error) { toast.error("Couldn't load the latest on this pool", { id: 'pool-refresh' }); return }
    if (!data) { navigate('/pools'); return }
    if (data.pool_type !== 'product' && !isAdmin && profile?.role !== 'staff') { navigate('/', { replace: true }); return }

    const [[withStats], { data: people }, { data: funded }, own, { data: steps }, picks] = await Promise.all([
      withPoolStats([data as unknown as Pool]),
      db.rpc('kyemp3_pool_members', { p_pool: id }),
      db.rpc('kyemp3_pool_has_money', { p_pool: id }),
      userId
        ? db.from('pool_contributions').select('*').eq('pool_id', id).eq('user_id', userId).eq('status', 'confirmed').order('created_at', { ascending: false }).limit(1)
        : null,
      db.from('pool_tracking').select('*').eq('pool_id', id),
      data.options && userId && (data.organizer_id === userId || isAdmin) ? db.rpc('kyemp3_pool_picks', { p_pool: id }) : null,
    ])
    setTracking((steps ?? []) as PoolTrackingStep[])
    setToOrder((picks?.data ?? []) as typeof toOrder)
    setPool(withStats)
    setMembers((people ?? []) as typeof members)
    setHasMoney(funded !== false)
    if (!own?.error) setMine((own?.data?.[0] ?? null) as PoolContribution | null)
  }, [id, navigate, userId, isAdmin, profile?.role])

  useEffect(() => {
    void fetchPool()
    const interval = setInterval(() => void fetchPool(), 15000)
    return () => clearInterval(interval)
  }, [fetchPool])

  const title = pool?.title
  useEffect(() => { if (title) document.title = titled(title) }, [title])

  if (!pool) {
    return (
      <div className="mx-auto w-full max-w-[1920px] lg:px-7 lg:pt-2 lg:grid lg:grid-cols-[minmax(0,min(44%,calc(100dvh-200px),600px))_minmax(0,1fr)] lg:items-start lg:gap-x-9 xl:grid-cols-[minmax(0,min(36%,calc(100dvh-200px),600px))_minmax(0,1fr)_minmax(340px,27%)]">
        <Skeleton className="aspect-square max-h-[62dvh] w-full rounded-none lg:max-h-none lg:rounded-[32px]" />
        <div className="space-y-5 p-5 lg:p-0"><Skeleton className="h-14" /><Skeleton className="h-20" /><Skeleton className="h-52" /></div>
      </div>
    )
  }

  const fill = poolFill(pool)
  const price = poolPrice(pool)
  const organizer = pool.organizer
  const name = firstName(organizer?.display_name)
  const isOrganizer = profile?.id === pool.organizer_id
  const canManage = isOrganizer || isAdmin
  const canDelete = isAdmin || (isOrganizer && !hasMoney)
  const joinable = isJoinable(pool)
  const n = (v: number) => v.toLocaleString('en-US')

  const desc = parseDescription(pool.description ?? '')
  const pictures = [...[pool.image_url, ...(pool.images ?? [])].filter(src => !!src).map(src => ({ type: 'image' as const, src: src! })), ...desc.media]
    .filter((m, i, all) => all.findIndex(o => o.src === m.src) === i)

  async function run(work: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true)
    try {
      await work()
      toast.success(done)
      setConfirming(null)
      return true
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : failed
      toast.error(msg.includes('policy') ? 'People have paid into this pool, so only an admin can delete it.' : msg)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function deletePool() {
    const ok = await run(async () => {
      const { error } = await db.from('pools').delete().eq('id', pool!.id)
      if (error) throw new Error(error.message)
    }, 'Pool deleted', 'Could not delete the pool')
    if (ok) navigate('/pools')
  }

  async function changeStatus(action: 'close' | 'mark_purchased') {
    const ok = await run(
      () => poolStatusAction({ action, pool_id: pool!.id }),
      action === 'close' ? 'Pool closed. Time to place the order.' : 'Marked as purchased',
      'Could not update the pool',
    )
    if (ok) await fetchPool()
  }

  const next = [
    { title: 'The pool fills', body: `${name} places the order, and only then is the money released.` },
    { title: 'It travels', body: 'Follow it on this page, from the supplier until it’s ready for you.' },
    { title: 'You collect', body: 'Show your pickup code, or ask the organizer about delivery.' },
    { title: "If it doesn't fill", body: `Your money goes back to your MoMo or card, minus Paystack's ${PAYSTACK_PERCENT}% charge.` },
  ]

  const facts: [string, ReactNode][] = [
    ['Bulk price per unit', ghs(pool.unit_bulk_price)],
    ['Minimum order', `${n(pool.moq_units ?? 0)} units`],
    ...(pool.options ?? []).map(o => [o.name, o.values.join(', ')] as [string, ReactNode]),
    ...(pool.supplier_link ? [['Supplier', <a key="s" href={pool.supplier_link} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Open their page</a>] as [string, ReactNode]] : []),
  ]
  facts.push(['Fees added when you pay', `${FEE_PERCENT}%, plus Paystack's ${PAYSTACK_PERCENT}%`])
  facts.push(['Closes', format(new Date(pool.deadline), 'd MMM yyyy, h:mm a')])

  const canJoin = joinable && !mine && fill.left > 0
  const joinLink = (
    <Link to={profile ? `/pools/${pool.id}/join` : '/auth'} className="group flex gap-1.5">
      <span data-nosnippet="" className="flex min-h-[62px] flex-1 items-center justify-center rounded-full bg-primary px-5 text-[17px] font-medium text-primary-foreground shadow-[0_8px_30px_rgba(12,12,13,.2)]">
        {profile ? `Join for ${ghs(price)}` : `Sign in to join for ${ghs(price)}`}
      </span>
      <span className="flex size-[62px] shrink-0 items-center justify-center rounded-full bg-brand text-ink transition-transform group-hover:translate-x-0.5"><Icon name="arrow" className="size-[22px]" /></span>
    </Link>
  )

  const controls = (
    <>
      <LikeButton poolId={pool.id} />
      <RoundButton icon="share" label="Share" tone="glass" onClick={() => setShareOpen(true)} />
    </>
  )

  return (
    <div className="mx-auto max-w-[1920px] lg:px-7 lg:pt-2">
      <div className="lg:grid lg:grid-cols-[minmax(0,min(44%,calc(100dvh-200px),600px))_minmax(0,1fr)] lg:items-start lg:gap-x-9 xl:grid-cols-[minmax(0,min(36%,calc(100dvh-200px),600px))_minmax(0,1fr)_minmax(340px,27%)]">
        <PoolGallery title={pool.title} items={pictures}>
          <RoundLink to="/pools" icon="back" label="All pools" tone="glass" />
          <span className="flex gap-2">{controls}</span>
        </PoolGallery>

        <section className="relative -mt-[38px] flex flex-col gap-[22px] rounded-t-[38px] bg-background px-5 pt-[26px] lg:mt-0 lg:rounded-none lg:p-0 xl:order-last">
          <h1 className="text-2xl leading-tight font-medium text-balance wrap-break-word lg:text-[32px] lg:leading-[1.08] lg:tracking-[-0.02em]">{pool.title}</h1>
          <div className="max-lg:-mt-3">
            <Money amount={price} className="text-[clamp(48px,15vw,60px)] lg:text-[52px]" />
          </div>
          <div className="rounded-[30px] bg-muted p-5 lg:rounded-[32px] lg:p-6">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
              <div className="text-[52px] leading-[.9] tracking-[-0.021em] lg:text-[48px]">
                {n(fill.filled)}<span className="text-muted-foreground">/{n(fill.total)}</span>
              </div>
              <div className="ml-auto text-right">
                <div className="text-[17px] font-medium">
                  {fill.left === 0 ? 'Full' : `${n(fill.left)} ${fill.left === 1 ? 'spot' : 'spots'} left`}
                </div>
                <div className="text-muted-foreground">{joinable || pool.status !== 'open' ? (pool.status === 'open' ? closesLabel(pool.deadline) : 'Closed') : 'Closed'}</div>
              </div>
            </div>
            <Bar pct={fill.pct} className="mt-5 mb-[18px]" />
            <div className="flex flex-wrap items-center justify-between gap-2.5 text-[15px] text-muted-foreground">
              {members.length > 0
                ? <AvatarStack people={members} max={4} total={members.length} />
                : <span>{pool.participant_count ? `${n(pool.participant_count)} joined` : 'Be the first to join'}</span>}
              {!!pool.total_raised && <span>{ghs(pool.total_raised)} {pool.status === 'open' ? 'in escrow' : 'raised'}</span>}
            </div>
          </div>
          {canJoin && <div className="hidden lg:block">{joinLink}</div>}
          {STATUS_NOTE[pool.status] && !(tracking.length && pool.status === 'purchased') && <p className="text-[17px]">{STATUS_NOTE[pool.status]}</p>}
          {mine && <MyOrder order={mine} pool={pool} />}
          {tracking.length > 0 && <TrackingSteps steps={tracking} />}
          <div className="flex items-center gap-3.5">
            <Link to={`/profile/${pool.organizer_id}`} className="flex min-w-0 flex-1 items-center gap-3.5">
              <UserAvatar avatar_url={organizer?.avatar_url} display_name={organizer?.display_name} className="size-[52px]" />
              <span className="min-w-0">
                <DisplayName name={organizer?.display_name ?? 'Pool organizer'} level={organizer?.verification_level} isVerified={organizer?.is_verified} className="text-[17px] font-semibold" />
                <span className="block text-[15px] text-muted-foreground">
                  {!organizer ? 'Sign in to see who' : organizer.trust_score ? `${organizer.trust_score.toFixed(1)} trust score` : 'No ratings yet'}
                </span>
              </span>
            </Link>
            {profile && !isOrganizer && (
              <>
                <FollowButton userId={pool.organizer_id} />
                <RoundLink to={`/messages?user=${pool.organizer_id}`} icon="chat" label={`Message ${name}`} />
              </>
            )}
          </div>
        </section>

        <section className="px-5 pt-[26px] lg:col-span-2 lg:px-0 lg:pt-10 xl:col-span-1 xl:pt-0">
          <PoolDescription text={desc.text} details={pool.details ?? []} />
        </section>
      </div>

      <div className="flex flex-col gap-[26px] px-5 pt-[26px] pb-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-14 lg:border-t lg:px-0 lg:pt-10 lg:mt-10">
        <div className="flex min-w-0 flex-col gap-[26px]">
          <div>
            <h2 className="mb-3.5 text-xl font-medium">What happens next</h2>
            <Steps items={next} />
          </div>
          <dl className="border-t">
            {facts.map(([k, v]) => (
              <div key={k} data-nosnippet="" className="flex justify-between gap-6 border-b py-3.5"><dt className="text-muted-foreground">{k}</dt><dd className="text-right wrap-anywhere">{v}</dd></div>
            ))}
          </dl>
        </div>
        <div className="flex min-w-0 flex-col gap-[26px]">
          {canManage && (
            <div className="rounded-[30px] bg-muted p-5">
              <h2 className="text-xl font-medium">Manage this pool</h2>
              <p className="mt-1 mb-4 text-muted-foreground">
                {pool.status === 'open'
                  ? fill.left === 0 ? "It's full. Close it to start the purchase." : 'You can close it once it fills.'
                  : canDelete ? 'Update its status, or run it again.' : 'People have paid in, so only an admin can delete it.'}
              </p>
              <div className="flex flex-wrap gap-2">
                {pool.status === 'open' && fill.left === 0 && <Button disabled={busy} onClick={() => setConfirming('close')}>Close and purchase</Button>}
                {pool.status === 'confirmed_purchasing' && <Button disabled={busy} onClick={() => void changeStatus('mark_purchased')}>Mark as purchased</Button>}
                {['confirmed_purchasing', 'purchased', 'fulfilled'].includes(pool.status) && (
                  <Button asChild variant="secondary" className="bg-background"><Link to={`/pools/new?repool=${pool.id}`}>Run it again</Link></Button>
                )}
                {canDelete && <Button variant="secondary" className="bg-background text-brand-text" onClick={() => setConfirming('delete')}>Delete</Button>}
              </div>
              {toOrder.length > 0 && (
                <div className="mt-5 border-t pt-5">
                  <h3 className="mb-1.5 text-[17px] font-medium">What to order</h3>
                  <dl>{toOrder.map(p => <div key={p.label} className="flex justify-between gap-4 py-1"><dt>{p.label}</dt><dd className="tabular-nums">{n(p.units)}</dd></div>)}</dl>
                </div>
              )}
              {pool.costs && (
                <details className="mt-5 border-t pt-4">
                  <summary className="min-h-8 cursor-pointer text-[17px] font-medium">How the price was worked out</summary>
                  <p className="mt-1 mb-2 text-[15px] text-muted-foreground">Per unit, for {n(pool.costs.units)} units at {pool.costs.unit_price} {pool.costs.currency}{pool.costs.currency !== 'GHS' && ` and ${ghs(pool.costs.rate)} to 1 ${pool.costs.currency}`}. Only you and Kyempɛ staff see this.</p>
                  <CostLines costs={pool.costs} />
                </details>
              )}
              {pool.status === 'purchased' && pool.pool_type === 'product' && <TrackingForm poolId={pool.id} steps={tracking} onSaved={fetchPool} />}
            </div>
          )}

          {pool.status === 'fulfilled' && mine && <OrganizerRating organizerId={pool.organizer_id} poolId={pool.id} />}
          {profile && (
            <div>
              <Button variant="secondary" onClick={() => setShowChat(s => !s)} aria-expanded={showChat}>{showChat ? 'Hide pool chat' : 'Open pool chat'}</Button>
              {showChat && <div className="mt-3"><PoolChatRoom poolId={pool.id} onClose={() => setShowChat(false)} /></div>}
            </div>
          )}
          <div>
            <h2 className="mb-3.5 text-xl font-medium">Questions about this pool</h2>
            <CommentSection poolId={pool.id} currentUserId={profile?.id ?? null} currentProfile={profile} />
          </div>
          {(mine || isOrganizer) && (
            <button type="button" onClick={() => setDisputeOpen(true)} className="min-h-11 self-start text-[15px] text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Report a problem with this pool
            </button>
          )}
        </div>
      </div>

      {canJoin && <div className="sticky bottom-[calc(16px+env(safe-area-inset-bottom))] z-10 px-5 pb-1 lg:hidden">{joinLink}</div>}

      <AlertDialog open={confirming !== null} onOpenChange={open => { if (!open) setConfirming(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirming === 'close' ? 'Close this pool now?' : 'Delete this pool?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirming === 'close'
                ? `Nobody else can join “${pool.title}” and the purchase starts. You can't undo this.`
                : `“${pool.title}” is deleted for good.${hasMoney ? ' People have paid in, and their escrow records are deleted with it.' : ''}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={e => { e.preventDefault(); void (confirming === 'close' ? changeStatus('close') : deletePool()) }}>
              {confirming === 'close' ? 'Close and purchase' : 'Delete pool'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DisputeDialog poolId={pool.id} open={disputeOpen} onOpenChange={setDisputeOpen} />
      <ShareSheet open={shareOpen} onOpenChange={setShareOpen} poolId={pool.id} />
    </div>
  )
}

function DisputeDialog({ poolId, open, onOpenChange }: { poolId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    try {
      await flagDispute(poolId, reason.trim())
      toast.success('Sent. An admin will look into it.')
      setReason('')
      onOpenChange(false)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not send your report')
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>What went wrong?</DialogTitle>
          <DialogDescription>An admin reads every report. Say what happened and when.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <Textarea aria-label="What went wrong" rows={5} value={reason} onChange={e => setReason(e.target.value)} />
          <Button type="submit" size="lg" className="w-full" disabled={sending || !reason.trim()}>{sending ? 'Sending…' : 'Send to an admin'}</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function MyOrder({ order, pool }: { order: PoolContribution; pool: Pool }) {
  const status = order.fulfillment_status
  if (status === 'ready_pickup' && order.pickup_code) {
    return (
      <Link to={`/pools/${pool.id}/pickup`} className="flex items-center justify-between gap-4 rounded-[30px] bg-brand p-5 text-ink">
        <span><span className="block text-xl font-medium">Ready for pickup</span>Show your code to collect it</span>
        <Icon name="arrow" className="size-6" />
      </Link>
    )
  }
  const courier = [order.delivery_partner, order.delivery_tracking_ref].filter(Boolean).join(', ')
  const [title, body] = status === 'out_for_delivery' ? ['On its way to you', courier]
    : status === 'delivered' ? ['Delivered', 'Report any damage within 48 hours, with photos.']
    : ["You're in", `${picksText(order.picks) || `${order.units} ${order.units === 1 ? 'unit' : 'units'}`}, ${ghs(paidFor(order))} paid`]
  return (
    <div className="rounded-[30px] bg-primary p-5 text-primary-foreground">
      <div className="text-xl font-medium">{title}</div>
      {body && <div className="opacity-75">{body}</div>}
    </div>
  )
}
