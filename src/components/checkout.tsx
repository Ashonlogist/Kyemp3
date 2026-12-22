import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { listSavedCards, removeCard } from '@/lib/api'
import type { PoolType, SavedPaymentMethod } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Icon, Photo, RoundButton } from '@/components/kit'
import { APPROVAL_SECONDS } from '@/hooks/usePaymentFlow'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { FEE_PERCENT, PAYSTACK_PERCENT, feesOn, ghs } from '@/lib/pools'

/** 'mobile_money', 'new_card', or the id of a saved card. */
export type PayWay = string

export function usePayWays() {
  const { profile } = useAuth()
  const [way, setWay] = useState<PayWay>('mobile_money')
  const [phone, setPhone] = useState('')
  const [cards, setCards] = useState<SavedPaymentMethod[]>([])
  const [saveCard, setSaveCard] = useState(false)

  const userId = profile?.id
  const savedPhone = profile?.phone

  // Keyed on plain values: the profile object is replaced whenever the session refreshes.
  useEffect(() => {
    if (!userId) return
    if (savedPhone) setPhone(savedPhone.replace(/^\+233/, '0'))
    let cancelled = false
    listSavedCards().then(c => { if (!cancelled) setCards(c) }).catch(() => {})
    return () => { cancelled = true }
  }, [userId, savedPhone])

  async function remove(id: string) {
    try {
      await removeCard(id)
      setCards(prev => prev.filter(c => c.id !== id))
      if (way === id) setWay('new_card')
      toast.success('Card removed')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove card')
    }
  }

  return {
    way, setWay, phone, setPhone, cards, remove, saveCard, setSaveCard,
    savedCardId: way !== 'mobile_money' && way !== 'new_card' ? way : null,
    ready: way !== 'mobile_money' || phone.replace(/\D/g, '').length >= 9,
  }
}

const ROW = 'flex min-h-[72px] w-full items-center gap-3.5 rounded-3xl bg-muted px-[18px] text-left'

function WayRow({ on, title, note, onPick, children }: { on: boolean; title: string; note: string; onPick: () => void; children?: ReactNode }) {
  return (
    <div className="relative">
      <button type="button" aria-pressed={on} onClick={onPick} className={cn(ROW, on && 'shadow-[inset_0_0_0_1.5px_var(--primary)]', children && 'pr-28')}>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-medium tracking-[-0.004em]">{title}</span>
          <span className="text-[15px] text-muted-foreground">{note}</span>
        </span>
        <span aria-hidden="true" className={cn('absolute right-[18px] size-[22px] rounded-full', on ? 'border-[7px] border-primary' : 'border-[1.5px] border-[#8A8A8E]')} />
      </button>
      {children}
    </div>
  )
}

export function PayWays({ ways }: { ways: ReturnType<typeof usePayWays> }) {
  return (
    <div role="group" aria-label="Payment method" className="flex flex-col gap-2">
      <WayRow on={ways.way === 'mobile_money'} title="Mobile money" note="MTN, Telecel, AirtelTigo" onPick={() => ways.setWay('mobile_money')} />
      {ways.way === 'mobile_money' && (
        <label className={cn(ROW, 'gap-3 has-focus-visible:outline-3 has-focus-visible:outline-ring')}>
          <Icon name="phone" className="size-[22px]" />
          <input
            type="tel" inputMode="tel" autoComplete="tel" aria-label="Mobile money number" placeholder="0244 000 000"
            value={ways.phone} onChange={e => ways.setPhone(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-2xl tracking-[-0.008em] outline-none! placeholder:text-muted-foreground"
          />
        </label>
      )}
      {ways.cards.map(card => (
        <WayRow
          key={card.id} on={ways.way === card.id} onPick={() => ways.setWay(card.id)}
          title={`${(card.brand || card.card_type || 'Card').trim().replace(/^\w/, c => c.toUpperCase())} ending ${card.last4}`}
          note={card.exp_month && card.exp_year ? `Expires ${card.exp_month}/${card.exp_year.slice(-2)}` : 'Saved card'}
        >
          <button type="button" onClick={() => void ways.remove(card.id)} aria-label={`Remove card ending ${card.last4}`} className="absolute right-12 top-1/2 min-h-11 -translate-y-1/2 px-2 text-[15px] text-muted-foreground hover:text-foreground">
            Remove
          </button>
        </WayRow>
      ))}
      <WayRow on={ways.way === 'new_card'} title={ways.cards.length ? 'New card' : 'Card'} note="Visa or Mastercard, on Paystack's page" onPick={() => ways.setWay('new_card')} />
      {ways.way === 'new_card' && (
        <label className={cn(ROW, 'cursor-pointer')}>
          <span className="flex-1 text-[15px]">
            <span className="block font-medium">Save this card for next time</span>
            <span className="text-muted-foreground">Paystack keeps it. We never see the number.</span>
          </span>
          <input type="checkbox" className="size-[22px] accent-primary" checked={ways.saveCard} onChange={e => ways.setSaveCard(e.target.checked)} />
        </label>
      )}
    </div>
  )
}

/** Full-screen step. On a wide screen the content stays in a phone-width column. */
export function FullScreen({ children, className, backdrop, embedded }: {
  children: ReactNode; className?: string; backdrop?: ReactNode; embedded?: boolean
}) {
  return (
    <div className={cn('overflow-hidden', embedded ? 'relative h-full' : 'fixed inset-0 z-50 overflow-y-auto bg-background')}>
      {backdrop && <div className={cn('inset-0 overflow-hidden', embedded ? 'absolute' : 'fixed')}>{backdrop}</div>}
      <div className={cn('relative mx-auto flex w-full max-w-[480px] flex-col px-5 pb-[22px]', embedded ? 'h-full' : 'min-h-full', className)}>
        {children}
      </div>
    </div>
  )
}

interface Picture { src: string | null | undefined; kind: PoolType | 'market' }

export function WaitScreen({ picture, kind, seconds, title, total, url, onCancel }: {
  picture: Picture; kind: 'momo' | 'card'; seconds: number; title: string; total: string; url?: string | null; onCancel: () => void
}) {
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return (
    <FullScreen className="items-center pt-24 text-white" backdrop={<Photo {...picture} className="scale-125 blur-[26px] brightness-50" />}>
      <div className="relative size-[236px] shrink-0">
        <svg aria-hidden="true" viewBox="0 0 236 236" fill="none" className="absolute inset-0 -rotate-90">
          <circle cx="118" cy="118" r="112" stroke="#fff" strokeOpacity=".2" strokeWidth="3" />
          <circle cx="118" cy="118" r="112" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(703.7 * seconds / APPROVAL_SECONDS).toFixed(1)} 704`} className="transition-[stroke-dasharray] duration-1000 ease-linear" />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
          <span className="text-[64px] leading-none tracking-[-0.021em] tabular-nums">{clock}</span>
          <span className="text-white/85">{kind === 'momo' ? 'to approve' : 'to finish'}</span>
        </div>
      </div>
      <h1 className="mt-[52px] text-center text-[40px] leading-[1.02] font-medium tracking-[-0.021em]">
        {kind === 'momo' ? 'Check your phone' : 'Finish on Paystack'}
      </h1>
      <p className="mt-3.5 max-w-[300px] text-center text-[17px] text-balance text-white/90">
        {kind === 'momo'
          ? "Approve the mobile money prompt with your PIN. We'll never ask you for it."
          : url
            ? 'The payment page opened in a new tab. This screen updates by itself when you finish there.'
            : 'Your card is being charged. This screen updates by itself.'}
      </p>
      {kind === 'card' && url && (
        <Button asChild variant="white" className="mt-6"><a href={url} target="_blank" rel="noopener noreferrer">Open the payment page</a></Button>
      )}
      <div className="glass-photo mt-auto flex w-full items-center justify-between gap-4 rounded-[26px] px-5 py-[18px]">
        <span className="truncate">{title}</span>
        <span className="font-medium whitespace-nowrap">{total}</span>
      </div>
      <button type="button" onClick={onCancel} className="mt-2 min-h-[50px] px-6">Cancel</button>
    </FullScreen>
  )
}

export function FailScreen({ unknown, message, onRetry, onRecheck, backTo, backLabel }: {
  unknown?: boolean; message?: string | null; onRetry: () => void; onRecheck: () => void; backTo: string; backLabel: string
}) {
  return (
    <FullScreen className="pt-[18px]">
      <div className="mt-[120px] flex size-[92px] shrink-0 items-center justify-center rounded-full bg-brand text-ink">
        <Icon name={unknown ? 'phone' : 'close'} className="size-[38px]" />
      </div>
      <h1 className="mt-9 text-5xl leading-[.98] font-medium tracking-[-0.023em]">
        {unknown ? "We haven't heard back yet" : "That payment didn't go through"}
      </h1>
      <p className="mt-[18px] mb-8 text-lg text-muted-foreground">
        {unknown
          ? "If money left your account, don't pay again. Your network can take a few minutes to confirm it, so check again shortly."
          : `${message ? `${message.replace(/\.?\s*$/, '.')} ` : ''}Check your balance, or use a different way to pay.`}
      </p>
      <Button size="xl" className="mt-auto w-full" onClick={unknown ? onRecheck : onRetry}>{unknown ? 'Check again' : 'Try again'}</Button>
      <Link to={backTo} className="flex min-h-[50px] items-center justify-center">{backLabel}</Link>
    </FullScreen>
  )
}

export function JoinedScreen({ picture, filled, total, after, pct, onShare, doneTo, embedded }: {
  picture: Picture; filled: string; total: string; after: string; pct: number; onShare?: () => void; doneTo: string; embedded?: boolean
}) {
  return (
    <FullScreen embedded={embedded} className="pt-[26px] text-white" backdrop={<><Photo {...picture} className="object-[center_60%]" /><span className="scrim-top" /><span className="scrim h-3/4" /></>}>
      <h1 className="animate-slide-up text-[84px] leading-[.86] font-medium tracking-[-0.029em]">You're<br />in.</h1>
      <div className="animate-slide-up stagger-3 mt-auto">
        <div className="glass-photo rounded-[30px] p-5">
          <div className="flex items-end justify-between gap-4">
            <span className="text-[46px] leading-[.9] tracking-[-0.021em] whitespace-nowrap">{filled}<span className="opacity-70">/{total}</span></span>
            <span className="text-right text-[15px]">{after}</span>
          </div>
          <div className="mt-[18px] h-1.5 rounded-full bg-white/28"><div className="h-full rounded-full bg-white animate-bar-in stagger-5" style={{ width: `${pct}%` }} /></div>
        </div>
        <Button size="xl" variant="white" className="mt-2.5 w-full" onClick={onShare}>Share to fill it faster</Button>
        <Link to={doneTo} className="flex min-h-[50px] items-center justify-center">Done</Link>
      </div>
    </FullScreen>
  )
}

export function PickupScreen({ picture, code, title, units, backTo, onShare, action, embedded }: {
  picture: Picture; code: string; title: string; units: string; backTo: string; onShare?: () => void; action?: ReactNode; embedded?: boolean
}) {
  return (
    <FullScreen embedded={embedded} className="pt-[18px] text-white" backdrop={<><Photo {...picture} className="object-[center_60%]" /><span className="scrim-top" /><span className="scrim h-4/5" /></>}>
      <div className="flex justify-between">
        <Link to={backTo} aria-label="Back" className="glass-photo flex size-[46px] items-center justify-center rounded-full"><Icon name="back" /></Link>
        <RoundButton icon="share" label="Share the code" tone="glass" onClick={onShare} />
      </div>
      <h1 className="mt-[26px] text-[58px] leading-[.92] font-medium tracking-[-0.025em]">Ready for<br />pickup.</h1>
      <div className="mt-auto rounded-[32px] bg-white px-[22px] py-6 text-center text-ink">
        <div className="text-[#66666A]">Show this code</div>
        <div className="mt-2 mb-5 text-[clamp(44px,14vw,62px)] leading-none tracking-[.02em] whitespace-nowrap tabular-nums">
          {code.slice(0, 3)} {code.slice(3)}
        </div>
        <div className="flex justify-between gap-4 border-t border-[#E6E6E2] pt-4 text-left">
          <span className="truncate">{title}</span>
          <span className="whitespace-nowrap text-[#66666A]">{units}</span>
        </div>
      </div>
      {action}
    </FullScreen>
  )
}

/** What the total is made of, so no fee comes as a surprise. */
export function PriceLines({ order, className }: { order: ReturnType<typeof feesOn> & { amount: number }; className?: string }) {
  const lines = [
    ['Price', order.amount],
    [`Kyempɛ fee (${FEE_PERCENT}%)`, order.fee_ghs],
    [`Paystack charge (${PAYSTACK_PERCENT}%)`, order.processing_fee_ghs],
  ] as const
  return (
    <dl className={cn('space-y-1.5 px-1.5 text-[15px]', className)}>
      {lines.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="tabular-nums">{ghs(value)}</dd></div>
      ))}
    </dl>
  )
}
