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
}: {
  name?: string | null
  level?: VerificationLevel | null
  isVerified?: boolean | null
  badgeClassName?: string
  className?: string
}) {
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <span className="truncate">{name ?? 'Unknown'}</span>
      <VerifiedBadge level={level} isVerified={isVerified} className={badgeClassName ?? 'size-[1.15em]'} />
    </span>
  )
}
