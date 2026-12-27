import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, matchPath, useLocation, useNavigate } from 'react-router-dom'
import { Toaster } from 'sonner'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { ThemeProvider } from '@/contexts/ThemeContext'
import Navbar, { BottomNav } from '@/components/Navbar'
import SearchBar from '@/components/SearchBar'
import { cn } from '@/lib/utils'
import { pageFor, SITE_TITLE } from '../shared/pages'
import AuthPage from '@/pages/AuthPage'
import ResetPasswordPage from '@/pages/ResetPasswordPage'
import RequestsPage from '@/pages/RequestsPage'
import ConfirmPage from '@/pages/ConfirmPage'
import TermsPage from '@/pages/TermsPage'
import PoolsPage from '@/pages/PoolsPage'
import HomePage from '@/pages/HomePage'
import PoolDetailPage from '@/pages/PoolDetailPage'
import CreatePoolPage from '@/pages/CreatePoolPage'
import JoinPoolPage from '@/pages/JoinPoolPage'
import PickupPage from '@/pages/PickupPage'
import ProfilePage from '@/pages/ProfilePage'
import MyPoolsPage from '@/pages/MyPoolsPage'
import AdminDashboard from '@/pages/AdminDashboard'
import StaffDashboard from '@/pages/StaffDashboard'
import VerificationPage from '@/pages/VerificationPage'
import DMsPage from '@/pages/DMsPage'
import PublicProfilePage from '@/pages/PublicProfilePage'
import PostDetailPage from '@/pages/PostDetailPage'
import MarketsPage from '@/pages/MarketsPage'
import MarketDetailPage from '@/pages/MarketDetailPage'
import MarketCheckoutPage from '@/pages/MarketCheckoutPage'
import MarketAllocatePage from '@/pages/MarketAllocatePage'
import CreateMarketPage from '@/pages/CreateMarketPage'
import GroupsPage from '@/pages/GroupsPage'
import GroupDetailPage from '@/pages/GroupDetailPage'
import CreateGroupPage from '@/pages/CreateGroupPage'

/** Screens that end in their own action bar, so the tab bar would sit on top of it. */
const FOCUSED = ['/pools/:id', '/pools/:id/join', '/pools/:id/pickup', '/markets/:id', '/markets/:id/checkout']
/** Screens that draw their own header on phones. */
const OWN_HEADER = ['/', '/pools', '/markets', '/staff', ...FOCUSED]

/** Keeps the tab's name right while moving around. Pools and markets set their own once loaded. */
function PageTitle() {
  const { pathname } = useLocation()
  useEffect(() => {
    const page = pageFor(pathname)
    if (page?.kind === 'public') document.title = page.title
    else if (page?.kind === 'private') document.title = SITE_TITLE
  }, [pathname])
  return null
}

/** Back to confirming a number, for people who had to sign in first. However they did it. */
function BackToConfirm() {
  const { profile } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    if (!profile || pathname === '/auth' || !sessionStorage.getItem('confirm-after-sign-in')) return
    sessionStorage.removeItem('confirm-after-sign-in')
    if (pathname !== '/confirm') navigate('/confirm', { replace: true })
  }, [profile, pathname, navigate])
  return null
}

function Layout({ children }: { children: React.ReactNode }) {
  const { profile, loading } = useAuth()
  const { pathname } = useLocation()
  const matches = (paths: string[]) => !/^\/(pools|markets)\/new$/.test(pathname) && paths.some(p => matchPath(p, pathname))
  const landing = pathname === '/' && !profile
  const admin = pathname === '/admin'
  const focused = matches(FOCUSED)

  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }) }, [pathname])

  // Wait for the session, so members never see the landing page flash by.
  if (landing && loading) return null

  return (
    <div className="min-h-dvh flex flex-col overflow-x-clip">
      {!landing && !admin && <Navbar desktopOnly={matches(OWN_HEADER)} />}
      <main className={cn('flex-1 flex flex-col *:w-full', !landing && !focused && !admin && 'pb-28 lg:pb-12')}>
        {children}
      </main>
      {!landing && !focused && !admin && <BottomNav />}
      <SearchBar mode="overlay" />
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <PageTitle />
      <ThemeProvider>
        <AuthProvider>
          <BackToConfirm />
          <Toaster
            position="top-center"
            toastOptions={{
              style: { background: 'var(--primary)', color: 'var(--primary-foreground)', border: 0, borderRadius: 22, padding: '14px 18px', fontFamily: 'inherit', fontSize: 15 },
              classNames: { error: '[&_[data-icon]]:text-brand' },
            }}
          />
          <Routes>
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/confirm" element={<ConfirmPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/verify" element={<VerificationPage />} />
            <Route path="/messages" element={<Layout><DMsPage /></Layout>} />
            <Route path="/profile/:userId" element={<Layout><PublicProfilePage /></Layout>} />
            <Route path="/posts/:id" element={<Layout><PostDetailPage /></Layout>} />
            <Route path="/" element={<Layout><HomePage /></Layout>} />
            <Route path="/pools" element={<Layout><PoolsPage /></Layout>} />
            <Route path="/requests" element={<Layout><RequestsPage /></Layout>} />
            <Route path="/pools/new" element={<Layout><CreatePoolPage /></Layout>} />
            <Route path="/pools/:id" element={<Layout><PoolDetailPage /></Layout>} />
            <Route path="/pools/:id/join" element={<Layout><JoinPoolPage /></Layout>} />
            <Route path="/pools/:id/pickup" element={<Layout><PickupPage /></Layout>} />
            <Route path="/markets" element={<Layout><MarketsPage /></Layout>} />
            <Route path="/markets/new" element={<Layout><CreateMarketPage /></Layout>} />
            <Route path="/markets/:id" element={<Layout><MarketDetailPage /></Layout>} />
            <Route path="/markets/:id/checkout" element={<Layout><MarketCheckoutPage /></Layout>} />
            <Route path="/markets/:id/allocate" element={<Layout><MarketAllocatePage /></Layout>} />
            <Route path="/groups" element={<Layout><GroupsPage /></Layout>} />
            <Route path="/groups/new" element={<Layout><CreateGroupPage /></Layout>} />
            <Route path="/groups/:id" element={<Layout><GroupDetailPage /></Layout>} />
            <Route path="/profile" element={<Layout><ProfilePage /></Layout>} />
            <Route path="/my-pools" element={<Layout><MyPoolsPage /></Layout>} />
            <Route path="/admin" element={<Layout><AdminDashboard /></Layout>} />
            <Route path="/staff" element={<Layout><StaffDashboard /></Layout>} />
            <Route path="*" element={<Navigate to="/pools" replace />} />
          </Routes>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  )
}
