import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'sonner'
import { AuthProvider } from '@/contexts/AuthContext'
import Navbar, { BottomNav } from '@/components/Navbar'
import AuthPage from '@/pages/AuthPage'
import PoolsPage from '@/pages/PoolsPage'
import PoolDetailPage from '@/pages/PoolDetailPage'
import CreatePoolPage from '@/pages/CreatePoolPage'
import JoinPoolPage from '@/pages/JoinPoolPage'
import ProfilePage from '@/pages/ProfilePage'
import AdminDashboard from '@/pages/AdminDashboard'
import VerificationPage from '@/pages/VerificationPage'
import DMsPage from '@/pages/DMsPage'
import SearchPage from '@/pages/SearchPage'
import PublicProfilePage from '@/pages/PublicProfilePage'

function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="flex-1 pb-20 sm:pb-0">
        {children}
      </main>
      <BottomNav />
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Toaster position="top-center" richColors />
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/verify" element={<VerificationPage />} />
          <Route path="/messages" element={<Layout><DMsPage /></Layout>} />
          <Route path="/search" element={<Layout><SearchPage /></Layout>} />
          <Route path="/profile/:userId" element={<Layout><PublicProfilePage /></Layout>} />
          <Route path="/" element={<Layout><Navigate to="/pools" replace /></Layout>} />
          <Route path="/pools" element={<Layout><PoolsPage /></Layout>} />
          <Route path="/pools/new" element={<Layout><CreatePoolPage /></Layout>} />
          <Route path="/pools/:id" element={<Layout><PoolDetailPage /></Layout>} />
          <Route path="/pools/:id/join" element={<Layout><JoinPoolPage /></Layout>} />
          <Route path="/profile" element={<Layout><ProfilePage /></Layout>} />
          <Route path="/admin" element={<Layout><AdminDashboard /></Layout>} />
          <Route path="*" element={<Navigate to="/pools" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
