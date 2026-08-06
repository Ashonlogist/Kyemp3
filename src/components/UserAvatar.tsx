import { BadgeCheck } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import type { VerificationLevel } from '@/types'

const TICK_COLORS: Record<Exclude<VerificationLevel, 'none'>, string> = {
  gray: 'bg-slate-500 ring-background',
  green: 'bg-emerald-500 ring-background',
  blue: 'bg-sky-500 ring-background',
}

export function verificationTickColor(level: VerificationLevel | null | undefined): string | null {
  if (!level || level === 'none') return null
  return TICK_COLORS[level]
}

interface UserAvatarProps {
  avatar_url?: string | null
  display_name?: string | null
  verification_level?: VerificationLevel | null
  is_verified?: boolean | null
  className?: string
  fallbackClassName?: string
  showTick?: boolean
  tickClassName?: string
}

export default function UserAvatar({
  avatar_url,
  display_name,
  verification_level,
  is_verified,
  className,
  fallbackClassName,
  showTick = true,
  tickClassName,
}: UserAvatarProps) {
  const level = verification_level && verification_level !== 'none' ? verification_level : null
  const tickColor = level ? TICK_COLORS[level] : is_verified ? TICK_COLORS.blue : null
  const show = showTick && !!tickColor

  return (
    <div className={cn('relative inline-block shrink-0', className)}>
      <Avatar className="size-full">
        {avatar_url && <AvatarImage src={avatar_url} alt={display_name ?? ''} />}
        <AvatarFallback className={cn('bg-primary/15 text-primary font-bold', fallbackClassName)}>
          {(display_name ?? '?').charAt(0).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      {show && (
        <span
          className={cn(
            'absolute -bottom-0.5 -right-0.5 rounded-full ring-2 flex items-center justify-center',
            tickColor,
            tickClassName ?? 'size-[38%]',
          )}
        >
          <BadgeCheck className="size-[78%] text-white fill-white/30" strokeWidth={2.5} />
        </span>
      )}
    </div>
  )
}
