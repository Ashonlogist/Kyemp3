import { Link, useLocation } from 'react-router-dom'
import { MessageCircle, Users } from 'lucide-react'
import { cn } from '@/lib/utils'

export default function ChatTabs() {
  const location = useLocation()
  const isGroups = location.pathname.startsWith('/groups')

  return (
    <div className="inline-flex rounded-xl border border-border/70 bg-card p-1">
      <Link
        to="/messages"
        className={cn(
          'flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-colors',
          !isGroups ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
        )}
      >
        <MessageCircle className="size-4" />Messages
      </Link>
      <Link
        to="/groups"
        className={cn(
          'flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-colors',
          isGroups ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
        )}
      >
        <Users className="size-4" />Groups
      </Link>
    </div>
  )
}
