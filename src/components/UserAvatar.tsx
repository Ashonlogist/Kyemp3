import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

interface UserAvatarProps {
  avatar_url?: string | null
  display_name?: string | null
  verification_level?: string | null
  is_verified?: boolean | null
  className?: string
  fallbackClassName?: string
}

const TINTS = ['#D9CFC4', '#B9C6D3', '#E3B9A6', '#C5CDB4', '#CDBFD6']

function tint(name: string) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return TINTS[h % TINTS.length]
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

export default function UserAvatar({ avatar_url, display_name, className, fallbackClassName }: UserAvatarProps) {
  const name = display_name ?? ''
  return (
    <div className={cn('@container relative inline-block shrink-0 rounded-full', className)}>
      <Avatar className="size-full">
        {avatar_url && <AvatarImage src={avatar_url} alt={name} className="object-cover" />}
        <AvatarFallback className={cn('text-[32cqw] font-semibold text-ink', fallbackClassName)} style={{ background: tint(name) }}>
          {initials(name)}
        </AvatarFallback>
      </Avatar>
    </div>
  )
}

export function AvatarStack({ people, max = 5, total, ring = 'ring-muted' }: {
  people: { id: string; display_name?: string | null; avatar_url?: string | null }[]
  max?: number
  total?: number
  ring?: string
}) {
  const shown = people.slice(0, max)
  const more = (total ?? people.length) - shown.length
  return (
    <span className="flex items-center">
      {shown.map((p, i) => (
        <UserAvatar key={p.id} display_name={p.display_name} avatar_url={p.avatar_url} className={cn('size-[38px] ring-[2.5px]', ring, i > 0 && '-ml-[7px]')} />
      ))}
      {more > 0 && <span className="ml-2.5 text-[15px] text-muted-foreground">and {more} more</span>}
    </span>
  )
}
