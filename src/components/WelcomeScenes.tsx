import { useEffect, useState } from 'react'
import { Icon } from '@/components/kit'
import { cn } from '@/lib/utils'

/** Counts from 0 to 1 while its screen is showing. Straight to 1 for people who turn motion off. */
function usePlay(playing: boolean, ms: number, delay = 450) {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!playing) { setT(0); return }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setT(1); return }
    let frame = 0
    const start = performance.now() + delay
    const tick = (now: number) => {
      const next = Math.min(1, Math.max(0, (now - start) / ms))
      setT(next)
      if (next < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, ms, delay])
  return t
}

const CHAIRS = 50
const ALONE = 1680
const TOGETHER = 1150

/** Fifty chairs light up, and the price of one falls as they do. */
export function PriceDrops({ playing }: { playing: boolean }) {
  const t = usePlay(playing, 2600)
  const eased = 1 - (1 - t) ** 2
  const lit = Math.max(1, Math.round(eased * CHAIRS))
  const price = Math.round((ALONE - (ALONE - TOGETHER) * eased) / 10) * 10
  return (
    <div role="img" aria-label={`Example: a chair costs GHS ${ALONE.toLocaleString('en-US')} alone and GHS ${TOGETHER.toLocaleString('en-US')} when 50 people order together`}>
      <div className="grid grid-cols-10 gap-x-1.5 gap-y-[min(10px,1.2dvh)]">
        {Array.from({ length: CHAIRS }, (_, i) => (
          <svg key={i} viewBox="0 0 24 26" className={cn('w-full max-h-[5dvh] transition-[color,scale] duration-300', i < lit ? 'scale-100 text-brand' : 'scale-90 text-white/18')}>
            <rect x="3" y="1" width="18" height="10" rx="3" fill="currentColor" />
            <rect x="1.5" y="13" width="21" height="5.5" rx="2.75" fill="currentColor" />
            <path d="M5 18.5L3.8 25M19 18.5l1.2 6.5M7 10.5v3M17 10.5v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        ))}
      </div>
      <div className="mt-[min(26px,3dvh)] flex items-end justify-between gap-3 tabular-nums">
        <span className="text-[clamp(44px,14vw,64px)] leading-[.9] tracking-[-0.023em] whitespace-nowrap"><span className="mr-1.5 text-[.4em] font-medium tracking-normal">GHS</span>{price.toLocaleString('en-US')}</span>
        <span className="text-right text-[17px] leading-tight text-white/80"><s className={cn('block transition-opacity duration-500', t < .25 && 'opacity-0')}>{ALONE.toLocaleString('en-US')}</s>{lit === 1 ? '1 person' : `${lit} people`}</span>
      </div>
    </div>
  )
}

const PEOPLE = ['You', 'Ama', 'Kofi', 'Esi', 'Yaw', 'Abena', 'Kojo', 'Efua', 'Kwame', 'Akua', 'Fiifi', 'Adwoa']
const TINTS = ['#FF5C2B', '#C6CDB5', '#CDBBD9', '#F2C9A8', '#A9C7DC', '#E3D58F']

/** People join, the money stays locked, and only a full pool goes to the supplier. */
export function PoolFills({ playing }: { playing: boolean }) {
  const t = usePlay(playing, 3000)
  const joined = Math.min(PEOPLE.length, Math.floor(t * PEOPLE.length / .85) + (t > 0 ? 1 : 0))
  const full = t >= .97
  return (
    <div role="img" aria-label="Example: twelve people join a pool. Their money is held until it's full, then the order goes in">
      <div className="grid grid-cols-6 gap-[min(10px,1.4dvh)]">
        {PEOPLE.map((name, i) => (
          <span key={name} className="relative mx-auto flex aspect-square w-full max-w-[7.5dvh] items-center justify-center rounded-full border-2 border-dashed border-white/30">
            {i < joined && <span className="absolute -inset-0.5 flex items-center justify-center rounded-full text-[15px] font-semibold text-ink animate-pop" style={{ background: TINTS[i % TINTS.length] }}>{i === 0 ? 'You' : name[0]}</span>}
          </span>
        ))}
      </div>
      <div className={cn('mt-[min(20px,2.6dvh)] flex items-center gap-3.5 rounded-[26px] p-4 transition-colors duration-500', full ? 'bg-white text-ink' : 'bg-black/35')}>
        <span key={String(full)} className={cn('flex size-11 shrink-0 items-center justify-center rounded-full animate-pop', full ? 'bg-brand' : 'bg-white/15')}><Icon name={full ? 'bag' : 'lock'} className="size-[22px]" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-medium">{full ? "It's full. The order goes in." : 'Money held safely'}</span>
          <span className={cn('mt-2 block h-1.5 overflow-hidden rounded-full', full ? 'bg-ink/12' : 'bg-white/25')}><span className={cn('block h-full rounded-full transition-[width] duration-300', full ? 'bg-brand' : 'bg-white')} style={{ width: `${joined / PEOPLE.length * 100}%` }} /></span>
        </span>
        <span className="text-[17px] tabular-nums">{joined}/{PEOPLE.length}</span>
      </div>
    </div>
  )
}
