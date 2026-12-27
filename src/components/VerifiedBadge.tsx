import { BadgeCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { VerificationLevel } from '@/types'

export const TICK_FILLS: Record<Exclude<VerificationLevel, 'none'>, string> = {
  gray: '#64748B',
  green: '#10B981',
  blue: '#0EA5E9',
}

export function verifiedLevel(level: VerificationLevel | null | undefined, isVerified?: boolean | null): Exclude<VerificationLevel, 'none'> | null {
  if (level && level !== 'none') return level
  if (isVerified) return 'blue'
  return null
}

export default function VerifiedBadge({
  level,
  isVerified,
  className,
}: {
  level?: VerificationLevel | null
  isVerified?: boolean | null
  className?: string
}) {
  const lvl = verifiedLevel(level, isVerified)
  if (!lvl) return null
  return (
    <BadgeCheck
      className={cn('shrink-0', className)}
      style={{ fill: TICK_FILLS[lvl], color: '#ffffff' }}
      strokeWidth={2}
      aria-label="Verified"
    />
  )
}

export function DisplayName({
  name,
  level,
  isVerified,
  badgeClassName,
  className,
  wrap,
}: {
  name?: string | null
  level?: VerificationLevel | null
  isVerified?: boolean | null
  badgeClassName?: string
  className?: string
  /** For headings: a long name goes onto a second line instead of being cut short. */
  wrap?: boolean
}) {
  if (wrap) {
    const words = (name ?? 'Unknown').trim()
    const cut = words.lastIndexOf(' ') + 1
    const last = words.slice(cut)
    return (
      <span className={cn('wrap-anywhere', className)}>
        {words.slice(0, cut)}
        {/* The badge stays beside the last word, unless that word is too long to keep whole. */}
        <span className={last.length <= 14 ? 'whitespace-nowrap' : undefined}>
          {last}<VerifiedBadge level={level} isVerified={isVerified} className={cn('ml-1.5 inline align-[-0.2em]', badgeClassName ?? 'size-[1.15em]')} />
        </span>
      </span>
    )
  }
  return (
    <span className={cn('inline-flex max-w-full min-w-0 items-center gap-1', className)}>
      <span className="truncate">{name ?? 'Unknown'}</span>
      <VerifiedBadge level={level} isVerified={isVerified} className={badgeClassName ?? 'size-[1.15em]'} />
    </span>
  )
}
