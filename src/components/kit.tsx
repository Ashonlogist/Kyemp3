import { useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Glyph } from '@/components/Logo'
import { SlidingPill } from '@/components/motion'
import { daysLabel, ghs, leftLabel, poolFill, poolPrice, usualPrice, isJoinable } from '@/lib/pools'
import type { Pool, PoolType } from '@/types'

const ICONS = {
  back: 'M14.5 5.5L8 12l6.5 6.5',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  heart: 'M12 19.5S4.5 15 4.5 9.5A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7.5 1.9c0 5.5-7.5 10-7.5 10z',
  share: 'M12 15V4M8 7.5L12 4l4 3.5M5.5 13v6.5h13V13',
  search: 'M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM16 16l4.5 4.5',
  bell: 'M6.5 16V11a5.5 5.5 0 0 1 11 0v5l1.5 2H5zM10 21h4',
  home: 'M4 10.5l8-6.5 8 6.5V20h-5.5v-5.5h-5V20H4z',
  grid: 'M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  bag: 'M5 8h14l1 12H4zM8.5 8a3.5 3.5 0 0 1 7 0',
  chat: 'M4 5.5h16V16h-9l-4.5 4V16H4z',
  lock: 'M6.5 11h11v8.5h-11zM8.5 11V8.5a3.5 3.5 0 0 1 7 0V11',
  phone: 'M7.5 3.5h9v17h-9zM11 17.5h2',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
} as const

export type IconName = keyof typeof ICONS

export function Icon({ name, className, filled }: { name: IconName; className?: string; filled?: boolean }) {
  return (
    <svg
      aria-hidden="true" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cn('size-5 shrink-0', className)}
    >
      <path d={ICONS[name]} />
    </svg>
  )
}

const ROUND = 'size-[46px] rounded-full flex items-center justify-center shrink-0 transition-[color,background-color,border-color,opacity,scale] duration-200 active:scale-[.96]'
const TONES = {
  glass: 'glass-photo hover:bg-black/55',
  soft: 'bg-secondary text-foreground hover:bg-accent',
  card: 'bg-card text-foreground hover:bg-accent',
}

type RoundProps = { icon: IconName; label: string; tone?: keyof typeof TONES; filled?: boolean; className?: string }

export function RoundButton({ icon, label, tone = 'soft', filled, className, ...props }: RoundProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={label} title={label} className={cn(ROUND, TONES[tone], 'disabled:opacity-40', className)} {...props}>
      <Icon name={icon} filled={filled} />
    </button>
  )
}

export function RoundLink({ to, icon, label, tone = 'soft', className }: RoundProps & { to: string }) {
  return (
    <Link to={to} aria-label={label} title={label} className={cn(ROUND, TONES[tone], className)}>
      <Icon name={icon} />
    </Link>
  )
}

/** Large cedi amount: small "GHS", full-size cedis, faded pesewas. */
export function Money({ amount, className }: { amount: number; className?: string }) {
  const [whole, cents] = (amount || 0).toFixed(2).split('.')
  return (
    // Google keeps old copies of its previews, and prices change.
    <span data-nosnippet="" className={cn('leading-none tracking-[-0.019em] whitespace-nowrap tabular-nums', className)}>
      <span className="text-[.5em] font-medium tracking-[-0.004em] mr-[.22em]">GHS</span>
      {Number(whole).toLocaleString('en-US')}
      <span className="opacity-50">.{cents}</span>
    </span>
  )
}

export function Ring({ pct, className }: { pct: number; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={cn('size-5 shrink-0 -rotate-90', className)}>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".28" strokeWidth="3" />
      {pct > 0 && (
        <circle
          cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="animate-ring-in transition-[stroke-dasharray] duration-500"
          strokeDasharray={`${(Math.min(100, pct) * 0.565).toFixed(1)} 56.5`}
        />
      )}
    </svg>
  )
}

export function Bar({ pct, className, fill }: { pct: number; className?: string; fill?: string }) {
  return (
    <div className={cn('h-2 rounded-full bg-track overflow-hidden', className)}>
      <div className={cn('h-full rounded-full bg-primary animate-bar-in transition-[width] duration-500', fill)} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  )
}

const EMPTY_TINTS: Record<PoolType | 'market', string> = {
  product: '#6B3A28', service: '#33475A', investment: '#4B5337', market: '#4A4452',
}

/** Fades in once loaded, instead of painting in strips. Already loaded ones just show. */
function FadeImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const ref = useRef<HTMLImageElement>(null)
  const [state, setState] = useState<'loading' | 'fading' | 'shown'>('loading')
  useLayoutEffect(() => { if (ref.current?.complete) setState('shown') }, [])
  const arrived = () => setState(s => s === 'loading' ? 'fading' : s)
  return (
    <img
      ref={ref} src={src} alt={alt} onLoad={arrived} onError={arrived}
      className={cn('absolute inset-0 size-full object-cover', className, state === 'loading' && 'opacity-0', state === 'fading' && 'animate-fade-in')}
    />
  )
}

/** Fills its positioned parent. Falls back to a flat tint when there is no picture. */
export function Photo({ src, alt = '', kind = 'product', className }: {
  src: string | null | undefined; alt?: string; kind?: PoolType | 'market'; className?: string
}) {
  if (src) return <FadeImage key={src} src={src} alt={alt} className={className} />
  return (
    <span aria-hidden="true" className={cn('absolute inset-0 flex items-center justify-center text-white/15', className)} style={{ background: EMPTY_TINTS[kind] }}>
      <Glyph className="h-2/5 max-h-48" />
    </span>
  )
}

export function LeftChip({ pool, ring = true, className }: { pool: Pool; ring?: boolean; className?: string }) {
  return (
    <span className={cn('glass-photo inline-flex items-center gap-[7px] rounded-full py-1.5 pr-3 text-sm font-medium leading-tight whitespace-nowrap', ring ? 'pl-[7px]' : 'pl-3', className)}>
      {ring && <Ring pct={poolFill(pool).pct} />}
      {leftLabel(pool)}
    </span>
  )
}

/** Photo card for a pool. `row` puts the price beside the title, `stack` puts it underneath. */
export function PoolTile({ pool, layout = 'stack', className, ring }: {
  pool: Pool; layout?: 'row' | 'stack' | 'grid'; className?: string; ring?: boolean
}) {
  const usual = usualPrice(pool)
  return (
    <Link to={`/pools/${pool.id}`} className={cn('group relative block overflow-hidden rounded-[26px] bg-track text-white transition-[scale] duration-200 active:scale-[.98]', className)}>
      <Photo src={pool.image_url} kind={pool.pool_type} className="transition-[scale] duration-700 ease-glide group-hover:scale-[1.03]" />
      <span className="scrim" />
      <LeftChip pool={pool} ring={ring ?? layout !== 'grid'} className={cn('absolute', layout === 'row' ? 'top-5 left-5' : 'top-2.5 left-2.5')} />
      {layout === 'row' ? (
        <span className="absolute inset-x-[26px] bottom-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <span className="text-2xl leading-[1.15] font-medium tracking-[-0.013em] line-clamp-2">{pool.title}</span>
          <span data-nosnippet="" className="text-[17px] whitespace-nowrap">
            {ghs(poolPrice(pool))}
            {usual && <s className="ml-2.5 opacity-70">{usual.toLocaleString('en-US')}</s>}
          </span>
        </span>
      ) : (
        <span className="absolute inset-x-3.5 bottom-[13px]">
          <span className="block text-[17px] leading-tight font-medium tracking-[-0.008em] line-clamp-2">{pool.title}</span>
          <span className="mt-1 flex justify-between gap-2 text-[15px] text-white/85">
            <span data-nosnippet="">{ghs(poolPrice(pool))}</span>
            {layout === 'grid' && isJoinable(pool) && <span>{daysLabel(pool.deadline)}</span>}
          </span>
        </span>
      )}
    </Link>
  )
}

/** The "what happens next" list with its connecting line. */
export function Steps({ items }: { items: { title: string; body: string }[] }) {
  return (
    <ol>
      {items.map((s, i) => (
        <li key={s.title} className="flex gap-4">
          <span aria-hidden="true" className="w-[11px] shrink-0 flex flex-col items-center">
            <span className="size-[11px] rounded-full bg-primary mt-1.5" />
            {i < items.length - 1 && <span className="flex-1 w-px bg-input mt-1.5" />}
          </span>
          <span className={cn(i < items.length - 1 && 'pb-5')}>
            <span className="block text-[17px] font-medium tracking-[-0.004em]">{s.title}</span>
            <span className="text-muted-foreground">{s.body}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

export function Segmented<T extends string>({ options, value, onChange, label, className }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; className?: string
}) {
  return (
    <div role="group" aria-label={label} className={cn('relative flex gap-1 rounded-full bg-muted p-1', className)}>
      <SlidingPill />
      {options.map(o => (
        <button
          key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={cn('relative flex-1 min-h-11 rounded-full px-3 text-[15px] font-medium whitespace-nowrap transition-colors duration-300', value === o.value ? 'text-primary-foreground' : 'hover:bg-accent')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function SearchPill({ value, onChange, placeholder, label }: {
  value: string; onChange: (v: string) => void; placeholder: string; label: string
}) {
  return (
    <label className="flex min-h-[54px] items-center gap-2.5 rounded-full bg-muted px-[18px] has-focus-visible:outline-3 has-focus-visible:outline-ring">
      <Icon name="search" />
      <input
        type="search" aria-label={label} placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)}
        className="min-w-0 flex-1 bg-transparent text-base outline-none! placeholder:text-muted-foreground"
      />
    </label>
  )
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="text-[46px] leading-none font-medium tracking-[-0.023em]">{children}</h1>
}

/** Centred message for signed-out, missing and empty pages. */
export function Notice({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-5 py-24 text-center">
      <h1 className="text-[32px] leading-[1.05] font-medium tracking-[-0.021em]">{title}</h1>
      {body && <p className="mt-3 text-[17px] text-muted-foreground">{body}</p>}
      {children && <div className="mt-7 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  )
}
