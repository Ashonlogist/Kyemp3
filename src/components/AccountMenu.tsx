import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import { Presence } from '@/components/motion'
import { cn } from '@/lib/utils'

/** Avatar that opens the account menu, or a sign-in button for visitors. */
export default function AccountMenu() {
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => setOpen(false), [location.pathname])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!profile) return <Button asChild><Link to="/auth">Sign in</Link></Button>

  const isStaff = profile.role === 'staff' || profile.role === 'admin'
  const links = [
    { to: '/profile', label: 'My account' },
    { to: '/my-pools', label: 'My pools' },
    { to: '/verify', label: 'Verification' },
    { to: '/messages', label: 'Messages' },
    { to: '/groups', label: 'Groups' },
    { to: '/pools/new', label: 'Start a pool' },
    { to: '/requests', label: 'Requests' },
    { to: '/markets/new', label: 'Open a market' },
    { to: '/welcome', label: 'How it works' },
    ...(isStaff ? [{ to: '/staff', label: 'Hand over orders' }] : []),
    ...(profile.role === 'admin' ? [{ to: '/admin', label: 'Admin' }] : []),
  ]
  const item = 'block w-full rounded-[18px] px-4 py-2.5 text-left text-base font-medium hover:bg-secondary transition-colors'

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-label="Account menu" aria-expanded={open} className="block rounded-full">
        <UserAvatar avatar_url={profile.avatar_url} display_name={profile.display_name} className="size-[46px]" />
      </button>
      <Presence show={open}>
        <div className="glass absolute right-0 top-full z-50 mt-2 max-h-[75dvh] w-64 overflow-y-auto rounded-[28px] p-2 text-popover-foreground animate-scale-in origin-top-right">
          <div className="px-4 pt-2.5 pb-3">
            <DisplayName name={profile.display_name} level={profile.verification_level} isVerified={profile.is_verified} className="font-semibold" />
            <p className="truncate text-[15px] text-muted-foreground">{profile.phone}</p>
          </div>
          {links.map(l => <Link key={l.to} to={l.to} className={item}>{l.label}</Link>)}
          <button type="button" className={cn(item, 'text-brand-text')} onClick={async () => { setOpen(false); await signOut(); navigate('/pools') }}>
            Sign out
          </button>
        </div>
      </Presence>
    </div>
  )
}
