import React, { createContext, useContext, useEffect, useState } from 'react'
import { auth, db } from '@/lib/db'
import type { Profile } from '@/types'

interface AuthContextValue {
  profile: Profile | null
  loading: boolean
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue>({
  profile: null,
  loading: true,
  signOut: async () => {},
  refreshProfile: async () => {},
})

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  async function fetchProfile(userId: string) {
    const { data } = await db
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()
    setProfile(data)
  }

  async function refreshProfile() {
    const session = await auth.getSession()
    if (session?.user) {
      await fetchProfile(session.user.id)
    }
  }

  useEffect(() => {
    void auth.getSession().then(async session => {
      if (session) await fetchProfile(session.user.id)
      setLoading(false)
    })
    return auth.onChange(session => {
      if (session) void fetchProfile(session.user.id)
      else setProfile(null)
    })
  }, [])

  async function signOut() {
    await auth.signOut()
    setProfile(null)
  }

  return (
    <AuthContext.Provider value={{ profile, loading, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
