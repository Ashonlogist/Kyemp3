import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { LayoutGrid, User, Plus, Sparkles, MessageCircle, Search, LogOut, Settings, ShieldCheck, Home, Package, Wallet, UserCog, ChevronDown, Store, Users } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import NotificationBell from '@/components/NotificationBell'
import SearchBar, { openSearch } from '@/components/SearchBar'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import { cn } from '@/lib/utils'

export default function Navbar() {
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [scrolled, setScrolled] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [manageOpen, setManageOpen] = useState(false)
  const manageRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    setMenuOpen(false)
    setManageOpen(false)
  }, [location.pathname])

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (manageRef.current && !manageRef.current.contains(e.target as Node)) setManageOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  const isActive = (path: string) => location.pathname === path || location.pathname.startsWith(path + '/')
  const manageActive = isActive('/staff') || isActive('/admin')

  return (
    <header
      className={cn(
        'sticky top-0 z-40 w-full transition-all duration-300',
        scrolled
          ? 'glass shadow-lg shadow-primary/10 border-b border-white/20'
          : 'bg-transparent border-b border-transparent'
      )}
    >
      <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-3 group shrink-0">
          <div className="relative size-9 rounded-xl overflow-hidden shadow-lg shadow-primary/20 sm:hidden">
            <img src="/favicon.svg" alt="Kyemp3" className="size-full object-cover" />
          </div>
          <img src="/logo.svg" alt="Kyemp3" className="hidden sm:block h-12 w-auto transition-transform duration-200 group-hover:scale-105" />
        </Link>

        <nav className="hidden lg:flex items-center gap-1 min-w-0 overflow-x-auto scrollbar-hide">
          <NavLink to="/" active={location.pathname === '/'}>
            <Home className="size-4 mr-1.5" />Home
          </NavLink>
          <NavLink to="/pools" active={isActive('/pools')}>
            <LayoutGrid className="size-4 mr-1.5" />Pools
          </NavLink>
          <NavLink to="/markets" active={isActive('/markets')}>
            <Store className="size-4 mr-1.5" />Markets
          </NavLink>
          {profile && (
            <>
              <NavLink to="/my-pools" active={isActive('/my-pools')}>
                <Wallet className="size-4 mr-1.5" />My Pools
              </NavLink>
              <NavLink to="/messages" active={isActive('/messages') || isActive('/groups')}>
                <MessageCircle className="size-4 mr-1.5" />Chats
              </NavLink>
              <NavLink to="/profile" active={isActive('/profile')}>
                <User className="size-4 mr-1.5" />My Account
              </NavLink>
              {/*
                Manage dropdown — the designated home for ALL admin/staff-only nav entries.
                Add future admin surfaces (Payouts, etc.) as MenuItems here, NOT as new flat
                top-level NavLinks, to avoid reintroducing desktop navbar overflow.
              */}
              {(profile.role === 'staff' || profile.role === 'admin') && (
                <div className="relative" ref={manageRef}>
                  <button
                    type="button"
                    onClick={() => setManageOpen(o => !o)}
                    aria-expanded={manageOpen}
                    className={cn(
                      'relative px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5 transition-all duration-200 cursor-pointer whitespace-nowrap',
                      manageActive
                        ? 'text-primary bg-primary/10'
                        : 'text-muted-foreground hover:text-foreground hover:bg-muted/80'
                    )}
                  >
                    <UserCog className="size-4" />
                    Manage
                    <ChevronDown className={cn('size-3 transition-transform', manageOpen && 'rotate-180')} />
                  </button>
                  {manageOpen && (
                    <div className="absolute left-0 top-full mt-2 w-56 rounded-2xl glass border border-border/60 shadow-2xl shadow-black/10 overflow-hidden animate-scale-in z-50">
                      <MenuItem
                        onClick={() => { setManageOpen(false); navigate('/staff') }}
                        icon={<Package className="size-4" />}
                        label="Fulfillment"
                      />
                      {profile.role === 'admin' && (
                        <MenuItem
                          onClick={() => { setManageOpen(false); navigate('/admin') }}
                          icon={<ShieldCheck className="size-4" />}
                          label="Admin Dashboard"
                        />
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </nav>

        <div className="ml-auto">
          <SearchBar />
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={openSearch}
            className="md:hidden size-10 rounded-xl flex items-center justify-center text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-all cursor-pointer"
            aria-label="Search"
          >
            <Search className="size-5" />
          </button>
          <NotificationBell />
          {profile ? (
            <>
              <Button
                size="sm"
                asChild
                className="relative overflow-hidden bg-primary hover:bg-primary/90 shadow-lg shadow-primary/25 transition-all duration-200 hover:shadow-primary/40 hover:-translate-y-0.5"
              >
                <Link to="/pools/new">
                  <Plus className="size-4" />
                  <span className="hidden sm:inline">Create Pool</span>
                </Link>
              </Button>
              <button
                onClick={() => setMenuOpen(o => !o)}
                className="relative size-10 rounded-xl flex items-center justify-center hover:bg-muted/70 transition-all cursor-pointer"
                aria-label="Account menu"
              >
                <UserAvatar
                  avatar_url={profile.avatar_url}
                  display_name={profile.display_name}
                  verification_level={profile.verification_level}
                  is_verified={profile.is_verified}
                  className="size-8"
                />
              </button>
              {menuOpen && (
                <div className="absolute right-4 top-16 z-50 w-56 rounded-2xl glass border border-border/60 shadow-2xl shadow-black/10 overflow-hidden animate-scale-in">
                  <div className="px-4 py-3 border-b border-border/50">
                    <p className="font-bold text-sm">
                      <DisplayName
                        name={profile.display_name}
                        level={profile.verification_level}
                        isVerified={profile.is_verified}
                      />
                    </p>
                    <p className="text-xs text-muted-foreground truncate">{profile.phone}</p>
                  </div>
                  <MenuItem onClick={() => navigate('/profile')} icon={<Settings className="size-4" />} label="My Account" />
                  <MenuItem onClick={() => navigate('/my-pools')} icon={<Wallet className="size-4" />} label="My Pools" />
                  <MenuItem onClick={() => navigate('/verify')} icon={<ShieldCheck className="size-4" />} label="Verification" />
                  <div className="hidden sm:block">
                    <MenuItem onClick={() => navigate('/pools/new')} icon={<Plus className="size-4" />} label="Create Pool" />
                  </div>
                  <MenuItem onClick={() => navigate('/markets')} icon={<Store className="size-4" />} label="Markets" />
                  <div className="hidden sm:block">
                    <MenuItem onClick={() => navigate('/markets/new')} icon={<Plus className="size-4" />} label="Create Market" />
                  </div>
                  <MenuItem onClick={() => navigate('/groups')} icon={<Users className="size-4" />} label="Groups" />
                  {(profile.role === 'staff' || profile.role === 'admin') && (
                    <MenuItem onClick={() => navigate('/staff')} icon={<Package className="size-4" />} label="Fulfillment" />
                  )}
                  {profile.role === 'admin' && (
                    <MenuItem onClick={() => navigate('/admin')} icon={<ShieldCheck className="size-4" />} label="Admin" />
                  )}
                  <MenuItem onClick={() => navigate('/messages')} icon={<MessageCircle className="size-4" />} label="Messages" />
                  <MenuItem
                    onClick={async () => { setMenuOpen(false); await signOut(); navigate('/pools') }}
                    icon={<LogOut className="size-4" />}
                    label="Sign Out"
                    danger
                  />
                </div>
              )}
            </>
          ) : (
            <Button
              size="sm"
              asChild
              className="relative overflow-hidden bg-primary hover:bg-primary/90 shadow-lg shadow-primary/25 transition-all duration-200 hover:shadow-primary/40 hover:-translate-y-0.5"
            >
              <Link to="/auth">
                <Sparkles className="size-4" />
                <span className="hidden sm:inline">Sign In</span>
              </Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}

function MenuItem({ onClick, icon, label, danger }: {
  onClick: () => void
  icon: React.ReactNode
  label: string
  danger?: boolean
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold transition-colors cursor-pointer',
        danger ? 'text-destructive hover:bg-destructive/10' : 'hover:bg-muted/70'
      )}
    >
      {icon}
      {label}
    </button>
  )
}

function NavLink({ to, active, children }: { to: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className={cn(
        'relative px-4 py-2 rounded-lg text-sm font-semibold flex items-center transition-all duration-200',
        active
          ? 'text-primary bg-primary/10'
          : 'text-muted-foreground hover:text-foreground hover:bg-muted/80'
      )}
    >
      {children}
      {active && (
        <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-4 h-0.5 rounded-full bg-primary" />
      )}
    </Link>
  )
}

export function BottomNav() {
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const isActive = (path: string) => location.pathname === path || location.pathname.startsWith(path + '/')

  if (location.pathname === '/auth') return null

  return (
    <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 pb-[env(safe-area-inset-bottom)]">
      <div className="mx-4 mb-4">
        <div className="relative glass border border-white/20 shadow-2xl shadow-black/20 rounded-[1.75rem] px-2 flex items-center justify-around h-[4.25rem]">
          {profile ? (
            <>
              <BottomNavItem to="/" icon={<Home className="size-[22px]" />} label="Home" active={isActive('/')} />
              <BottomNavItem to="/pools" icon={<LayoutGrid className="size-[22px]" />} label="Pools" active={isActive('/pools')} />
              <Link to="/pools/new" className="flex flex-col items-center -mt-7 shrink-0" aria-label="Create pool">
                <div className="size-14 rounded-full hero-gradient flex items-center justify-center shadow-xl shadow-primary/40 border-4 border-background active:scale-95 transition-transform animate-pulse-glow">
                  <Plus className="size-7 text-white" />
                </div>
                <span className="text-[10px] font-semibold text-muted-foreground mt-0.5">Create</span>
              </Link>
              <BottomNavItem to="/markets" icon={<Store className="size-[22px]" />} label="Markets" active={isActive('/markets')} />
              <BottomNavItem to="/messages" icon={<MessageCircle className="size-[22px]" />} label="Messages" active={isActive('/messages')} />
            </>
          ) : (
            <>
              <BottomNavItem to="/pools" icon={<LayoutGrid className="size-[22px]" />} label="Pools" active={isActive('/pools')} />
              <BottomNavItem onClick={openSearch} icon={<Search className="size-[22px]" />} label="Search" active={false} />
              <BottomNavItem to="/auth" icon={<Home className="size-[22px]" />} label="Home" active={isActive('/')} />
            </>
          )}
        </div>
      </div>
    </nav>
  )
}

function BottomNavItem({ to, onClick, icon, label, active }: {
  to?: string
  onClick?: () => void
  icon: React.ReactNode
  label: string
  active: boolean
}) {
  const content = (
    <>
      <div className={cn(
        'flex flex-col items-center justify-center gap-0.5 h-full transition-all duration-200',
        active && '-translate-y-0.5'
      )}>
        <div className={cn(
          'relative flex items-center justify-center size-9 rounded-full transition-all duration-200',
          active && 'bg-primary/15 text-primary scale-110'
        )}>
          {icon}
          {active && (
            <span className="absolute -bottom-1 size-1 rounded-full bg-primary animate-fade-in" />
          )}
        </div>
        <span className={cn('text-[10px] font-semibold', active ? 'text-primary' : 'text-muted-foreground')}>
          {label}
        </span>
      </div>
    </>
  )
  const cls = 'flex flex-col items-center justify-center h-full min-w-12 transition-colors'
  if (onClick) {
    return (
      <button onClick={onClick} className={cn(cls, 'cursor-pointer')} aria-label={label}>
        {content}
      </button>
    )
  }
  return (
    <Link to={to!} className={cls} aria-label={label}>
      {content}
    </Link>
  )
}
