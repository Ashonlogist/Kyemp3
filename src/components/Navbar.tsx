import { useState, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { LayoutGrid, User, ShieldCheck, Plus, Sparkles, MessageCircle, Mail, Search } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import NotificationBell from '@/components/NotificationBell'
import { cn } from '@/lib/utils'

export default function Navbar() {
  const { profile } = useAuth()
  const location = useLocation()
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const isActive = (path: string) => location.pathname === path || location.pathname.startsWith(path + '/')

  return (
    <header
      className={cn(
        'sticky top-0 z-40 w-full transition-all duration-300',
        scrolled
          ? 'glass shadow-lg shadow-primary/10 border-b border-white/20'
          : 'bg-transparent border-b border-transparent'
      )}
    >
      <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-3 group">
          <div className="relative size-9 rounded-xl overflow-hidden">
            <div className="absolute inset-0 hero-gradient animate-gradient-shift" />
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-xs font-black text-white tracking-tighter relative z-10">K3</span>
            </div>
            <div className="absolute inset-0 bg-gradient-to-br from-white/30 to-transparent" />
          </div>
          <div className="hidden sm:block">
            <span className="font-black text-xl tracking-tight gradient-text">Kyemp3</span>
          </div>
        </Link>

        <nav className="hidden sm:flex items-center gap-1">
          <NavLink to="/pools" active={isActive('/pools')}>Pools</NavLink>
          <NavLink to="/search" active={isActive('/search')}>
            <Search className="size-4 mr-1" />Search
          </NavLink>
          {profile && (
            <>
              <NavLink to="/messages" active={isActive('/messages')}>
                <MessageCircle className="size-4 mr-1" />Messages
              </NavLink>
              <NavLink to="/profile" active={isActive('/profile')}>My Account</NavLink>
              {profile.role === 'admin' && (
                <NavLink to="/admin" active={isActive('/admin')}>Admin</NavLink>
              )}
            </>
          )}
        </nav>

        <div className="flex items-center gap-2">
          <NotificationBell />
          {profile ? (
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
          ) : (
            <Button
              size="sm"
              asChild
              className="relative overflow-hidden bg-primary hover:bg-primary/90 shadow-lg shadow-primary/25 transition-all duration-200 hover:shadow-primary/40 hover:-translate-y-0.5"
            >
              <Link to="/auth">
                <Sparkles className="size-4" />
                Sign In
              </Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}

function NavLink({ to, active, children }: { to: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className={cn(
        'relative px-4 py-2 rounded-lg text-sm font-semibold transition-all duration-200',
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
  const { profile } = useAuth()
  const location = useLocation()
  const isActive = (path: string) => location.pathname === path || location.pathname.startsWith(path + '/')

  if (location.pathname === '/auth') return null

  return (
    <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 glass border-t border-white/20 shadow-2xl">
      <div className="flex items-center justify-around h-16 px-2">
        <BottomNavItem to="/pools" icon={<LayoutGrid className="size-5" />} label="Pools" active={isActive('/pools')} />
        <BottomNavItem to="/search" icon={<Search className="size-5" />} label="Search" active={isActive('/search')} />
        {profile ? (
          <>
            <Link
              to="/pools/new"
              className="flex flex-col items-center gap-0.5 px-3 py-1 -mt-6"
            >
              <div className="size-12 rounded-2xl hero-gradient flex items-center justify-center shadow-xl shadow-primary/40 animate-pulse-glow">
                <Plus className="size-6 text-white" />
              </div>
              <span className="text-[10px] font-semibold text-muted-foreground mt-0.5">Create</span>
            </Link>
            <BottomNavItem to="/messages" icon={<MessageCircle className="size-5" />} label="Messages" active={isActive('/messages')} />
            <BottomNavItem to="/profile" icon={<User className="size-5" />} label="Profile" active={isActive('/profile')} />
          </>
        ) : (
          <BottomNavItem to="/auth" icon={<ShieldCheck className="size-5" />} label="Sign In" active={false} />
        )}
      </div>
    </nav>
  )
}

function BottomNavItem({ to, icon, label, active }: {
  to: string; icon: React.ReactNode; label: string; active: boolean
}) {
  return (
    <Link
      to={to}
      className={cn(
        'flex flex-col items-center gap-0.5 px-4 py-2 rounded-xl transition-all duration-200',
        active ? 'text-primary' : 'text-muted-foreground'
      )}
    >
      <div className={cn(
        'transition-transform duration-200',
        active ? 'scale-110' : 'scale-100'
      )}>
        {icon}
      </div>
      <span className="text-[10px] font-semibold">{label}</span>
      {active && <span className="w-1 h-1 rounded-full bg-primary" />}
    </Link>
  )
}