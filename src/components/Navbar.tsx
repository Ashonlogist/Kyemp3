import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import NotificationBell from '@/components/NotificationBell'
import SearchBar, { openSearch } from '@/components/SearchBar'
import AccountMenu from '@/components/AccountMenu'
import { Wordmark } from '@/components/Logo'
import { Icon, RoundButton, type IconName } from '@/components/kit'
import { SlidingPill } from '@/components/motion'
import { cn } from '@/lib/utils'

function useIsActive() {
  const { pathname } = useLocation()
  return (path: string) => path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(path + '/')
}

/** `desktopOnly` is for screens that draw their own header on phones. */
export default function Navbar({ desktopOnly }: { desktopOnly?: boolean }) {
  const { profile } = useAuth()
  const isActive = useIsActive()
  // Staff and admin screens live in the account menu, so this row stays short.
  const links = [
    { to: '/', label: 'Home', active: isActive('/') },
    { to: '/pools', label: 'Pools', active: isActive('/pools') },
    { to: '/markets', label: 'Markets', active: isActive('/markets') },
    ...(profile ? [
      { to: '/my-pools', label: 'My pools', active: isActive('/my-pools') },
      { to: '/messages', label: 'Chats', active: isActive('/messages') || isActive('/groups') },
    ] : []),
  ]

  return (
    <header className={cn('sticky top-0 z-40 w-full bg-background', desktopOnly && 'hidden lg:block')}>
      <div className="mx-auto flex h-[74px] max-w-[1920px] items-center justify-between gap-4 px-5 lg:px-7">
        <Link to="/" className="rounded-sm"><Wordmark className="h-[24px]" /></Link>

        <nav aria-label="Main" className="relative hidden lg:flex gap-0.5 rounded-full bg-nav p-[5px]">
          <SlidingPill />
          {links.map(l => (
            <Link
              key={l.to} to={l.to} aria-current={l.active ? 'page' : undefined}
              className={cn('relative rounded-full px-[18px] py-[9px] text-[15px] font-medium transition-colors duration-300', l.active ? 'text-primary-foreground' : 'hover:bg-background/60')}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <SearchBar mode="inline" />
          <RoundButton icon="search" label="Search" onClick={openSearch} className="lg:hidden" />
          <NotificationBell />
          <AccountMenu />
        </div>
      </div>
    </header>
  )
}

const TABS: { to: string; icon: IconName; label: string }[] = [
  { to: '/', icon: 'home', label: 'Home' },
  { to: '/pools', icon: 'grid', label: 'Pools' },
  { to: '/pools/new', icon: 'plus', label: 'Start a pool' },
  { to: '/markets', icon: 'bag', label: 'Markets' },
  { to: '/messages', icon: 'chat', label: 'Chats' },
]

export function BottomNav() {
  const { profile } = useAuth()
  const { pathname } = useLocation()
  const isActive = useIsActive()

  function active(to: string) {
    if (to === '/pools') return isActive('/pools') && pathname !== '/pools/new'
    if (to === '/messages') return isActive('/messages') || isActive('/groups')
    return isActive(to)
  }

  return (
    <nav aria-label="Main" className="lg:hidden fixed inset-x-0 bottom-0 z-40 flex justify-center pb-[calc(18px+env(safe-area-inset-bottom))] pointer-events-none">
      <div className="pointer-events-auto relative flex gap-1.5 rounded-full bg-nav p-[5px] shadow-[0_8px_30px_rgba(12,12,13,.16)]">
        <SlidingPill />
        {TABS.map(t => (
          <Link
            key={t.to} to={!profile && (t.to === '/pools/new' || t.to === '/messages') ? '/auth' : t.to}
            aria-label={t.label} title={t.label} aria-current={active(t.to) ? 'page' : undefined}
            className={cn('relative flex size-[52px] items-center justify-center rounded-full transition-[color,background-color,scale] duration-300 active:scale-90', active(t.to) ? 'text-primary-foreground' : 'hover:bg-background/60')}
          >
            <Icon name={t.icon} className="size-[22px]" />
          </Link>
        ))}
      </div>
    </nav>
  )
}
