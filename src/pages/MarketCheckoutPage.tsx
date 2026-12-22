import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { db } from '@/lib/db'
import { marketCheckout, marketCheckPayment, type MarketCartItem } from '@/lib/api'
import type { Market, MarketProduct } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { usePaymentFlow } from '@/hooks/usePaymentFlow'
import { closesLabel, feesOn, ghs, paidFor } from '@/lib/pools'
import { FailScreen, FullScreen, PayWays, PriceLines, WaitScreen, usePayWays } from '@/components/checkout'
import { Money, Notice, Photo, RoundLink } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { FormProblem } from '@/components/ui/form-problem'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

interface CartLine { product: MarketProduct; quantity: number }

export default function MarketCheckoutPage() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()
  const { profile } = useAuth()
  const [market, setMarket] = useState<Market | null>(null)
  const [lines, setLines] = useState<CartLine[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [problem, setProblem] = useState('')
  const ways = usePayWays()
  const flow = usePaymentFlow(marketCheckPayment)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    void (async () => {
      const items = (location.state as { items?: MarketCartItem[] } | null)?.items ?? []
      const [mRes, pRes] = await Promise.all([
        db.from('markets').select('*').eq('id', id).maybeSingle(),
        db.from('market_products').select('*').eq('market_id', id),
      ])
      if (cancelled) return
      const products = new Map(((pRes.data ?? []) as MarketProduct[]).map(p => [p.id, p]))
      setMarket(mRes.data as Market | null)
      setLines(items.flatMap(i => {
        const product = products.get(i.market_product_id)
        return product ? [{ product, quantity: i.quantity }] : []
      }))
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [id, location.state])

  if (!profile) {
    return <Notice title="Sign in to order"><Button asChild size="lg"><Link to="/auth">Sign in</Link></Button></Notice>
  }
  if (loading) {
    return <div className="mx-auto max-w-[480px] space-y-4 px-4 py-[18px]"><Skeleton className="h-[46px]" /><Skeleton className="h-[190px]" /><Skeleton className="h-36" /></div>
  }
  if (!market) {
    return <Notice title="We can't find that market"><Button asChild size="lg"><Link to="/markets">See all markets</Link></Button></Notice>
  }
  const back = `/markets/${market.id}`
  if (lines.length === 0) {
    return <Notice title="Your order is empty" body="Add something from the market first."><Button asChild size="lg"><Link to={back}>Back to the market</Link></Button></Notice>
  }

  const goods = lines.reduce((sum, l) => sum + l.product.unit_price * l.quantity, 0)
  // Fees are worked out per item, the same way the server charges them.
  const fees = lines.map(l => feesOn(l.product.unit_price * l.quantity))
  const order = {
    amount: goods,
    fee_ghs: fees.reduce((sum, f) => sum + f.fee_ghs, 0),
    processing_fee_ghs: fees.reduce((sum, f) => sum + f.processing_fee_ghs, 0),
  }
  const total = paidFor(order)
  const picture = { src: market.cover_image_url ?? lines[0].product.image_url, kind: 'market' as const }
  const freight = market.shipping_fee_ghs > 0

  async function pay() {
    setSubmitting(true)
    setProblem('')
    const momo = ways.way === 'mobile_money'
    try {
      const result = await marketCheckout({
        market_id: market!.id,
        items: lines.map(l => ({ market_product_id: l.product.id, quantity: l.quantity })),
        channel: ways.savedCardId ? 'saved_card' : momo ? 'mobile_money' : 'card',
        phone: momo ? ways.phone : undefined,
        save_card: ways.way === 'new_card' && ways.saveCard,
        payment_method_id: ways.savedCardId ?? undefined,
      })
      if (ways.savedCardId && result.status === 'success') return flow.succeed()
      if (!result.reference || result.status === 'failed' || result.gateway_status === 'failed') return flow.fail(result.display_text)
      const url = ways.way === 'new_card' ? result.authorization_url : null
      if (url) window.open(url, '_blank', 'noopener')
      flow.wait({ reference: result.reference, kind: momo ? 'momo' : 'card', url })
    } catch (err: unknown) {
      setProblem(err instanceof Error ? err.message : 'Could not start the payment')
    } finally {
      setSubmitting(false)
    }
  }

  if (flow.step === 'waiting' && flow.pending) {
    return <WaitScreen picture={picture} kind={flow.pending.kind} url={flow.pending.url} seconds={flow.seconds} title={market.title} total={ghs(total)} onCancel={flow.reset} />
  }
  if (flow.step === 'failed' || flow.step === 'unknown') {
    return <FailScreen unknown={flow.step === 'unknown'} message={flow.message} onRetry={flow.reset} onRecheck={flow.recheck} backTo={back} backLabel="Back to the market" />
  }
  if (flow.step === 'success') {
    return (
      <FullScreen className="pt-[26px] text-white" backdrop={<><Photo {...picture} /><span className="scrim-top" /><span className="scrim h-3/4" /></>}>
        <h1 className="text-[72px] leading-[.88] font-medium tracking-[-0.027em]">It's on<br />the list.</h1>
        <p className="mt-auto mb-5 text-lg">
          You paid {ghs(total)}. {market.close_at ? `The market ${closesLabel(market.close_at).replace('Closes', 'closes')}` : 'The order goes in when the market closes'}{freight ? ', and your freight share comes then.' : '.'}
        </p>
        <Button asChild size="xl" variant="white" className="w-full"><Link to={back}>Done</Link></Button>
      </FullScreen>
    )
  }

  return (
    <div className="mx-auto flex max-w-[480px] flex-1 flex-col px-4 pt-[18px] pb-5">
      <div className="flex items-center justify-between">
        <RoundLink to={back} icon="back" label="Back to the market" />
        <h1 className="text-base font-medium tracking-normal">Your order</h1>
        <span className="w-[46px]" />
      </div>

      <ul className={cn('no-scrollbar mt-[18px] flex gap-2 overflow-x-auto', lines.length > 2 && '-mx-4 px-4')}>
        {lines.map(l => (
          <li key={l.product.id} className={cn('relative h-[190px] overflow-hidden rounded-[28px] text-white', lines.length > 2 ? 'w-[160px] shrink-0' : 'min-w-0 flex-1')}>
            <Photo src={l.product.image_url} kind="market" />
            <span className="scrim" />
            <span className="absolute right-2.5 bottom-3 left-3.5 text-[15px] leading-tight">
              <span className="line-clamp-2 font-medium">{l.product.name}</span>
              {l.quantity} × {ghs(l.product.unit_price)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mx-1 mt-6 mb-[22px]">
        <Money amount={total} className="text-[52px]" />
        <PriceLines order={order} className="mt-4 px-0" />
        <p className="mt-3 text-muted-foreground">
          {freight
            ? `Plus your share of ${ghs(market.shipping_fee_ghs)} freight, worked out when the market closes. Bigger orders carry more of it.`
            : 'Held in escrow until the market closes.'}
        </p>
      </div>

      <PayWays ways={ways} />

      <div className="mt-auto pt-6">
        <FormProblem className="mb-3">{problem}</FormProblem>
        <Button size="xl" className="w-full" onClick={() => void pay()} disabled={submitting || !ways.ready}>{submitting ? 'Starting payment…' : `Pay ${ghs(total)}`}</Button>
        <p className="mt-3 text-center text-sm text-muted-foreground">
          Paid through Paystack. By ordering you agree to the <Link to="/terms" className="underline underline-offset-2">terms</Link>.
        </p>
      </div>
    </div>
  )
}
