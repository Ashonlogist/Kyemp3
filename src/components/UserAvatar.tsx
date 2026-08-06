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

export default function UserAvatar({
  avatar_url,
  display_name,
  className,
  fallbackClassName,
}: UserAvatarProps) {
  return (
    <div className={cn('relative inline-block shrink-0', className)}>
      <Avatar className="size-full">
        {avatar_url && <AvatarImage src={avatar_url} alt={display_name ?? ''} />}
        <AvatarFallback className={cn('bg-primary/15 text-primary font-bold', fallbackClassName)}>
          {(display_name ?? '?').charAt(0).toUpperCase()}
        </AvatarFallback>
      </Avatar>
    </div>
  )
}
