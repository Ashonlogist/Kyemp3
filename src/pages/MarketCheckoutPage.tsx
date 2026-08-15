import { useState, useEffect, useRef } from 'react'
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom'
import {
  ArrowLeft, ShieldCheck, CreditCard, Smartphone, Info,
  Loader2, CheckCircle2, XCircle, Clock, ExternalLink
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { marketCheckout, marketCheckPayment, listSavedCards, removeCard, type MarketCartItem } from '@/lib/api'
import type { Market, MarketProduct, SavedPaymentMethod } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from 'sonner'

type PayStep = 'select' | 'momo_waiting' | 'card_redirect' | 'success' | 'failed'

interface CartLine {
  product: MarketProduct
  quantity: number
}

export default function MarketCheckoutPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { profile } = useAuth()
  const [market, setMarket] = useState<Market | null>(null)
  const [lines, setLines] = useState<CartLine[]>([])
  const [loading, setLoading] = useState(true)
  const [paymentMethod, setPaymentMethod] = useState<'mobile_money' | 'card'>('mobile_money')
  const [momoPhone, setMomoPhone] = useState('')
  const [payStep, setPayStep] = useState<PayStep>('select')
  const [currentRef, setCurrentRef] = useState<string | null>(null)
  const [momoDisplayText, setMomoDisplayText] = useState('')
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [savedCards, setSavedCards] = useState<SavedPaymentMethod[]>([])
  const [useSavedCard, setUseSavedCard] = useState<string>('new')
  const [saveCardOptIn, setSaveCardOptIn] = useState(false)
  const [loadingCards, setLoadingCards] = useState(false)

  useEffect(() => {
    if (!id) return
    ;(async () => {
      const items = (location.state as { items?: MarketCartItem[] } | null)?.items ?? []
      const [mRes, pRes] = await Promise.all([
        supabase.from('markets').select('*').eq('id', id).maybeSingle(),
        supabase.from('market_products').select('*').eq('market_id', id),
      ])
      const m = mRes.data as Market | null
      const products = (pRes.data ?? []) as MarketProduct[]
      setMarket(m ?? null)
      if (items.length > 0) {
        const pidToProduct = new Map(products.map(p => [p.id, p]))
        setLines(items
          .map(i => ({ product: pidToProduct.get(i.market_product_id), quantity: i.quantity }))
          .filter((l): l is CartLine => !!l.product))
      } else if (products.length > 0) {
        setLines(products.slice(0, 3).map(p => ({ product: p, quantity: p.min_quantity ?? 1 })))
      }
      setLoading(false)
    })()
  }, [id, location.state])

  useEffect(() => {
    if (profile?.phone) {
      const digits = profile.phone.replace(/^\+233/, '0')
      setMomoPhone(digits)
    }
  }, [profile])

  useEffect(() => {
    if (!profile) return
    setLoadingCards(true)
    listSavedCards().then(setSavedCards).catch(() => setSavedCards([])).finally(() => setLoadingCards(false))
  }, [profile])

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current) }, [])

  const totalAmount = lines.reduce((sum, l) => sum + l.product.unit_price * l.quantity, 0)

  function startPolling(reference: string) {
    let count = 0
    const MAX_POLLS = 24
    pollRef.current = setInterval(async () => {
      count++
      try {
        const result = await marketCheckPayment(reference)
        if (result.status === 'success') {
          clearInterval(pollRef.current!)
          setPayStep('success')
          toast.success('Payment confirmed! Your order is in.')
        } else if (result.status === 'failed') {
          clearInterval(pollRef.current!)
          setPayStep('failed')
          toast.error(result.message ?? 'Payment failed. Please try again.')
        } else if (result.display_text) {
          setMomoDisplayText(result.display_text)
        }
      } catch {
        // keep polling
      }
      if (count >= MAX_POLLS) {
        clearInterval(pollRef.current!)
        setPayStep('failed')
        toast.error('Payment timed out. If money left your account, please contact support.')
      }
    }, 5000)
  }

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold">Sign in to order</h2>
        <Button asChild><Link to="/auth">Sign In</Link></Button>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="max-w-xl mx-auto px-4 py-8 space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    )
  }

  if (!market) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <p>Market not found.</p>
        <Button asChild className="mt-4"><Link to="/markets">Back to Markets</Link></Button>
      </div>
    )
  }

  async function handlePay() {
    if (!profile || lines.length === 0 || !market) return
    setSubmitting(true)
    try {
      const items = lines.map(l => ({ market_product_id: l.product.id, quantity: l.quantity }))
      const result = await marketCheckout({
        market_id: market.id,
        items,
        channel: useSavedCard !== 'new' ? 'saved_card' : paymentMethod,
        phone: paymentMethod === 'mobile_money' ? momoPhone : undefined,
        save_card: paymentMethod === 'card' && saveCardOptIn,
        payment_method_id: useSavedCard !== 'new' ? useSavedCard : undefined,
      })
      setCurrentRef(result.reference ?? null)

      if (result.channel === 'saved_card' && result.status === 'success') {
        setPayStep('success')
        toast.success('Payment confirmed! Your order is in.')
        return
      }
      if (result.channel === 'saved_card' && (result.status === 'failed' || result.gateway_status === 'failed')) {
        setPayStep('failed')
        toast.error(result.display_text ?? 'Card charge failed. Please try again.')
        return
      }
      if (result.channel === 'saved_card' && result.reference) {
        setPayStep('card_redirect')
        setMomoDisplayText(result.display_text ?? 'Completing your payment… this page will update automatically.')
        startPolling(result.reference)
        return
      }

      if (paymentMethod === 'card' && result.authorization_url) {
        setPayStep('card_redirect')
        window.open(result.authorization_url, '_blank', 'noopener')
        if (result.reference) startPolling(result.reference)
      } else if (paymentMethod === 'mobile_money' && result.reference) {
        setPayStep('momo_waiting')
        setMomoDisplayText(result.display_text ?? 'Check your phone and approve the payment prompt.')
        startPolling(result.reference)
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to initiate payment')
    } finally {
      setSubmitting(false)
    }
  }

  if (payStep === 'success') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <CheckCircle2 className="size-16 text-success mx-auto" />
        <h2 className="text-2xl font-extrabold">Order confirmed!</h2>
        <p className="text-muted-foreground">Your payment has been verified and your order is locked in.</p>
        <Button onClick={() => navigate(`/markets/${market.id}`)}>View Market</Button>
      </div>
    )
  }

  if (payStep === 'failed') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <XCircle className="size-16 text-destructive mx-auto" />
        <h2 className="text-2xl font-extrabold">Payment failed</h2>
        <p className="text-muted-foreground">Your money has not been taken. Please try again.</p>
        <div className="flex gap-2 justify-center">
          <Button variant="outline" onClick={() => setPayStep('select')}>Try Again</Button>
          <Button variant="ghost" onClick={() => navigate(`/markets/${market.id}`)}>Back to Market</Button>
        </div>
      </div>
    )
  }

  if (payStep === 'momo_waiting' || payStep === 'card_redirect') {
    const isMomo = payStep === 'momo_waiting'
    return (
      <div className="max-w-xl mx-auto px-4 py-12 text-center space-y-6">
        <div className="relative inline-flex">
          <Loader2 className="size-16 text-primary animate-spin" />
          <Smartphone className="size-7 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-primary" />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-extrabold">
            {isMomo ? 'Approve on your phone' : 'Complete payment in new tab'}
          </h2>
          <p className="text-muted-foreground text-sm max-w-sm mx-auto">
            {isMomo
              ? momoDisplayText || 'A prompt has been sent to your phone. Open your Mobile Money app and approve the payment.'
              : 'A Paystack checkout page opened in a new tab. Complete your payment there — this page will update automatically.'}
          </p>
        </div>
        <Card className="text-left max-w-xs mx-auto">
          <CardContent className="pt-4 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Amount</span>
              <span className="font-bold">GHS {totalAmount.toLocaleString()}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Market</span>
              <span className="font-medium text-right max-w-[150px] truncate">{market.title}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Status</span>
              <span className="flex items-center gap-1 text-warning-foreground">
                <Clock className="size-3" /> Waiting…
              </span>
            </div>
          </CardContent>
        </Card>
        <div className="space-y-2">
          {!isMomo && currentRef && (
            <Button variant="outline" size="sm" onClick={() => currentRef && startPolling(currentRef)}>
              <ExternalLink className="size-3" />Reopen payment page
            </Button>
          )}
          <div>
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => {
              if (pollRef.current) clearInterval(pollRef.current)
              setPayStep('select')
            }}>
              Cancel and go back
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">This page checks every 5 seconds. Don't close or refresh.</p>
      </div>
    )
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-6 space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link to={`/markets/${id}`}><ArrowLeft className="size-4" />Back to Market</Link>
      </Button>

      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Checkout</h1>
        <p className="text-muted-foreground text-sm mt-1">{market.title}</p>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Order Summary</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {lines.map(l => (
            <div key={l.product.id} className="flex items-center justify-between gap-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium truncate">{l.product.name}</p>
                <p className="text-xs text-muted-foreground">{l.quantity} × GHS {l.product.unit_price.toLocaleString()}</p>
              </div>
              <span className="font-bold shrink-0">GHS {(l.product.unit_price * l.quantity).toLocaleString()}</span>
            </div>
          ))}
          <div className="bg-primary/5 border border-primary/20 rounded-lg p-4 flex justify-between items-center">
            <span className="font-semibold">Total to pay</span>
            <span className="text-xl font-extrabold text-primary">GHS {totalAmount.toLocaleString()}</span>
          </div>
          {market.shipping_fee_ghs > 0 && (
            <p className="text-xs text-muted-foreground">
              A GHS {market.shipping_fee_ghs.toLocaleString()} shipping pool is split proportionally among all buyers at close.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Payment Method</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {(['mobile_money', 'card'] as const).map(method => (
              <button
                key={method}
                type="button"
                onClick={() => setPaymentMethod(method)}
                className={`rounded-xl border-2 p-4 text-center transition-all cursor-pointer ${
                  paymentMethod === method ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'
                }`}
              >
                {method === 'mobile_money'
                  ? <Smartphone className="size-6 mx-auto mb-1.5 text-primary" />
                  : <CreditCard className="size-6 mx-auto mb-1.5 text-primary" />}
                <div className="font-semibold text-sm">
                  {method === 'mobile_money' ? 'Mobile Money' : 'Debit/Credit Card'}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {method === 'mobile_money' ? 'MTN, Telecel, AirtelTigo' : 'Visa, Mastercard'}
                </div>
              </button>
            ))}
          </div>

          {paymentMethod === 'card' && (
            <div className="space-y-4">
              {(savedCards.length > 0 || loadingCards) && (
                <div className="space-y-2">
                  <Label>Pay with a saved card</Label>
                  {loadingCards ? (
                    <Skeleton className="h-10 w-full rounded-lg" />
                  ) : (
                    <div className="space-y-2">
                      {savedCards.map(card => (
                        <div key={card.id} className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setUseSavedCard(card.id)}
                            className={`flex-1 rounded-lg border-2 p-3 text-left transition-all cursor-pointer ${
                              useSavedCard === card.id ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <CreditCard className="size-4 text-primary" />
                              <span className="font-semibold text-sm">
                                {card.brand || card.card_type || 'Card'} •••• {card.last4}
                              </span>
                              {card.exp_month && card.exp_year && (
                                <span className="text-xs text-muted-foreground">{card.exp_month}/{card.exp_year.slice(-2)}</span>
                              )}
                            </div>
                          </button>
                          <Button
                            variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive"
                            onClick={async () => {
                              try {
                                await removeCard(card.id)
                                setSavedCards(prev => prev.filter(c => c.id !== card.id))
                                if (useSavedCard === card.id) setUseSavedCard('new')
                                toast.success('Card removed')
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : 'Could not remove card')
                              }
                            }}
                          >
                            <CreditCard className="size-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setUseSavedCard('new')}
                    className={`w-full rounded-lg border-2 border-dashed p-3 text-sm text-muted-foreground hover:border-primary/50 transition-all cursor-pointer ${
                      useSavedCard === 'new' ? 'border-primary text-primary bg-primary/5' : ''
                    }`}
                  >
                    + Use a new card
                  </button>
                </div>
              )}

              {useSavedCard === 'new' && (
                <label className="flex items-start gap-3 rounded-lg border p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-primary"
                    checked={saveCardOptIn}
                    onChange={e => setSaveCardOptIn(e.target.checked)}
                  />
                  <span className="text-sm">
                    <span className="font-medium">Save this card for faster checkout next time</span>
                    <span className="block text-xs text-muted-foreground">
                      Securely tokenized by Paystack. Your card number is never stored by us.
                    </span>
                  </span>
                </label>
              )}
            </div>
          )}

          {paymentMethod === 'mobile_money' && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="momo_phone">Mobile Money Number</Label>
                <div className="flex">
                  <span className="inline-flex items-center px-3 rounded-l-md border border-r-0 border-input bg-muted text-sm text-muted-foreground">
                    🇬🇭 +233
                  </span>
                  <Input
                    id="momo_phone"
                    type="tel"
                    placeholder="0244 000 000"
                    value={momoPhone}
                    onChange={e => setMomoPhone(e.target.value)}
                    className="rounded-l-none"
                  />
                </div>
              </div>
              <div className="bg-muted/60 rounded-lg p-3 text-xs text-muted-foreground flex gap-2">
                <Info className="size-4 shrink-0 mt-0.5" />
                <span>You'll receive a USSD/app prompt on your phone to approve. Keep it nearby — approval may take up to 2 minutes.</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="bg-success/10 border border-success/20 rounded-xl p-4 flex gap-3">
        <ShieldCheck className="size-5 text-success shrink-0 mt-0.5" />
        <div className="text-sm">
          <p className="font-semibold text-success">Your money is protected</p>
          <p className="text-muted-foreground text-xs mt-0.5">
            Funds are held in escrow. Cancel anytime before the market closes — you'll get a full refund.
          </p>
        </div>
      </div>

      <Button
        size="lg" className="w-full"
        onClick={() => void handlePay()}
        disabled={submitting || lines.length === 0 || (paymentMethod === 'mobile_money' && !momoPhone.trim())}
      >
        {submitting
          ? <><Loader2 className="size-4 animate-spin" />Initiating payment…</>
          : `Pay GHS ${totalAmount.toLocaleString()}`}
      </Button>

      <p className="text-xs text-center text-muted-foreground">
        Powered by <strong>Paystack</strong>. By ordering you agree to the market terms and refund policy.
      </p>
    </div>
  )
}
