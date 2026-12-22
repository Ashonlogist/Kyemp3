import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { db } from '@/lib/db'
import { chargeCard, checkPayment, initiatePayment } from '@/lib/api'
import type { Pool } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { usePaymentFlow } from '@/hooks/usePaymentFlow'
import { closesLabel, feesOn, ghs, paidFor, refundFor, isJoinable, poolFill, poolPrice, withPoolStats } from '@/lib/pools'
import PickUnits, { blankPick, isPicked } from '@/components/PickUnits'
import type { Pick } from '../../shared/options'
import { FailScreen, JoinedScreen, PayWays, PriceLines, WaitScreen, usePayWays } from '@/components/checkout'
import { Icon, Notice, Photo, RoundButton, RoundLink } from '@/components/kit'
import ShareSheet from '@/components/ShareSheet'
import { Button } from '@/components/ui/button'
import { FormProblem } from '@/components/ui/form-problem'
import { Skeleton } from '@/components/ui/skeleton'

export default function JoinPoolPage() {
  const { id } = useParams<{ id: string }>()
  const { profile } = useAuth()
  const [pool, setPool] = useState<Pool | null>(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [problem, setProblem] = useState('')
  const [count, setUnits] = useState(1)
  const [picked, setPicked] = useState<Pick[]>([])
  const [shareOpen, setShareOpen] = useState(false)
  const ways = usePayWays()
  const flow = usePaymentFlow(checkPayment)
  const paid = flow.step === 'success'

  // Runs again after paying, so the finished screen counts this member too.
  useEffect(() => {
    if (!id) return
    let cancelled = false
    void (async () => {
      const { data } = await db.from('pools').select('*').eq('id', id).maybeSingle()
      const [withStats] = data ? await withPoolStats([data as Pool]) : []
      if (cancelled) return
      setPool(withStats ?? null)
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [id, paid])

  if (!profile) {
    return <Notice title="Sign in to join this pool"><Button asChild size="lg"><Link to="/auth">Sign in</Link></Button></Notice>
  }
  if (loading) {
    return (
      <div className="mx-auto max-w-[480px] space-y-4 px-4 py-[18px]">
        <Skeleton className="h-[46px]" />
        <Skeleton className="h-52" />
        <Skeleton className="h-36" />
      </div>
    )
  }
  if (!pool) {
    return <Notice title="We can't find that pool"><Button asChild size="lg"><Link to="/pools">See open pools</Link></Button></Notice>
  }

  const fill = poolFill(pool)
  const picture = { src: pool.image_url, kind: pool.pool_type }
  const back = `/pools/${pool.id}`

  if (flow.step === 'success') {
    const n = (v: number) => v.toLocaleString('en-US')
    return (
      <>
        <JoinedScreen
          picture={picture} filled={n(fill.filled)} total={n(fill.total)} pct={fill.pct} doneTo={back} onShare={() => setShareOpen(true)}
          after={fill.left === 0 ? 'Full. The order can go in.' : fill.money ? `${ghs(fill.left)} to go` : `${fill.left} ${fill.left === 1 ? 'spot' : 'spots'} to go`}
        />
        <ShareSheet open={shareOpen} onOpenChange={setShareOpen} poolId={pool.id} />
      </>
    )
  }

  if (!isJoinable(pool)) {
    return <Notice title="This pool has closed" body="It isn't taking new payments."><Button asChild size="lg"><Link to="/pools">See open pools</Link></Button></Notice>
  }

  const price = poolPrice(pool)
  const hasUnits = pool.pool_type !== 'service'
  const maxUnits = Math.max(1, fill.money ? Math.ceil(fill.left / (price || 1)) : fill.left)
  const options = pool.options ?? []
  const picks = options.length === 0 ? undefined : picked.length ? picked : [blankPick(options)]
  const units = picks ? picks.reduce((sum, p) => sum + p.units, 0) : count
  const chosen = !picks || picks.every(isPicked)
  const amount = price * (hasUnits ? units : 1)
  const order = { amount, ...feesOn(amount) }
  const total = paidFor(order)

  async function pay() {
    if (!pool) return
    setSubmitting(true)
    setProblem('')
    const bought = hasUnits ? units : 1
    try {
      if (ways.savedCardId) {
        const result = await chargeCard({ pool_id: pool.id, units: bought, picks, payment_method_id: ways.savedCardId })
        if (result.status === 'success') flow.succeed()
        else if (result.status === 'failed' || !result.reference) flow.fail(result.message)
        else flow.wait({ reference: result.reference, kind: 'card' })
        return
      }
      const momo = ways.way === 'mobile_money'
      const result = await initiatePayment({
        pool_id: pool.id,
        units: bought,
        picks,
        channel: momo ? 'mobile_money' : 'card',
        phone: momo ? ways.phone : undefined,
        save_card: !momo && ways.saveCard,
      })
      if (!momo && result.authorization_url) window.open(result.authorization_url, '_blank', 'noopener')
      flow.wait({ reference: result.reference, kind: momo ? 'momo' : 'card', url: momo ? null : result.authorization_url })
    } catch (err: unknown) {
      setProblem(err instanceof Error ? err.message : 'Could not start the payment')
    } finally {
      setSubmitting(false)
    }
  }

  if (flow.step === 'waiting' && flow.pending) {
    return <WaitScreen picture={picture} kind={flow.pending.kind} url={flow.pending.url} seconds={flow.seconds} title={pool.title} total={ghs(total)} onCancel={flow.reset} />
  }
  if (flow.step === 'failed' || flow.step === 'unknown') {
    return <FailScreen unknown={flow.step === 'unknown'} message={flow.message} onRetry={flow.reset} onRecheck={flow.recheck} backTo={back} backLabel="Back to the pool" />
  }

  const [whole, cents] = total.toFixed(2).split('.')
  return (
    <div className="mx-auto flex max-w-[480px] flex-1 flex-col px-4 pt-[18px] pb-5">
      <div className="flex items-center justify-between gap-3">
        <RoundLink to={back} icon="back" label="Back to the pool" />
        <span className="truncate font-medium">{pool.title}</span>
        <span className="relative size-[46px] shrink-0 overflow-hidden rounded-full"><Photo {...picture} /></span>
      </div>

      <div className="pt-[46px] pb-[30px] text-center">
        <h1 className="mb-3.5 text-base font-normal tracking-normal text-muted-foreground">You pay</h1>
        <div className="text-[clamp(52px,19vw,76px)] leading-none tracking-[-0.023em] whitespace-nowrap tabular-nums">
          <span className="mr-2 text-[28px] font-medium tracking-[-0.004em]">GHS</span>
          {Number(whole).toLocaleString('en-US')}<span className="text-muted-foreground">.{cents}</span>
        </div>
        {hasUnits && !picks && (
          <div className="mt-7 inline-flex items-center gap-1.5 rounded-full bg-muted p-1">
            <RoundButton icon="minus" label="One fewer" tone="card" disabled={units <= 1} onClick={() => setUnits(u => Math.max(1, u - 1))} />
            <span aria-live="polite" className="min-w-[76px] font-medium">{units} {units === 1 ? 'unit' : 'units'}</span>
            <RoundButton icon="plus" label="One more" tone="card" disabled={units >= maxUnits} onClick={() => setUnits(u => Math.min(maxUnits, u + 1))} />
          </div>
        )}
      </div>

      {picks && <PickUnits options={options} picks={picks} onChange={setPicked} max={maxUnits} />}
      <PriceLines order={order} className="mb-5" />
      <PayWays ways={ways} />

      <div className="mt-auto pt-6">
        <p className="mb-4 flex gap-2.5 text-[15px] text-muted-foreground">
          <Icon name="lock" />
          <span>Held in escrow. {closesLabel(pool.deadline)}. If the pool doesn't fill you get {ghs(refundFor(order))} back; Paystack keeps its charge.</span>
        </p>
        <FormProblem className="mb-3">{problem}</FormProblem>
        <Button size="xl" className="w-full" onClick={() => void pay()} disabled={submitting || !ways.ready || !chosen}>
          {submitting ? 'Starting payment…' : !chosen ? `Choose a ${options.map(o => o.name.toLowerCase()).join(' and ')}` : `Pay ${ghs(total)}`}
        </Button>
        <p className="mt-3 text-center text-sm text-muted-foreground">
          Paid through Paystack. By joining you agree to the <Link to="/terms" className="underline underline-offset-2">terms</Link>.
        </p>
      </div>
    </div>
  )
}
