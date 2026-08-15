import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'sonner'
import { AuthProvider } from '@/contexts/AuthContext'
import { ThemeProvider } from '@/contexts/ThemeContext'
import Navbar, { BottomNav } from '@/components/Navbar'
import AuthPage from '@/pages/AuthPage'
import TermsPage from '@/pages/TermsPage'
import PoolsPage from '@/pages/PoolsPage'
import HomePage from '@/pages/HomePage'
import PoolDetailPage from '@/pages/PoolDetailPage'
import CreatePoolPage from '@/pages/CreatePoolPage'
import JoinPoolPage from '@/pages/JoinPoolPage'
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

function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <Navbar />
      <main className="flex-1 pb-32 sm:pb-0">
        {children}
      </main>
      <BottomNav />
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <Toaster position="top-center" richColors />
          <Routes>
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/verify" element={<VerificationPage />} />
            <Route path="/messages" element={<Layout><DMsPage /></Layout>} />
            <Route path="/profile/:userId" element={<Layout><PublicProfilePage /></Layout>} />
            <Route path="/posts/:id" element={<Layout><PostDetailPage /></Layout>} />
            <Route path="/" element={<Layout><HomePage /></Layout>} />
            <Route path="/pools" element={<Layout><PoolsPage /></Layout>} />
            <Route path="/pools/new" element={<Layout><CreatePoolPage /></Layout>} />
            <Route path="/pools/:id" element={<Layout><PoolDetailPage /></Layout>} />
            <Route path="/pools/:id/join" element={<Layout><JoinPoolPage /></Layout>} />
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
