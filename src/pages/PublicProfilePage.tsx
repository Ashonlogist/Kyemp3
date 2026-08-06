import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { Clock, ShieldCheck, Star, User, LogOut, Heart, MessageCircle, Users, Edit3, Mail } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Profile, Pool, VerificationLevel } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import FollowButton from '@/components/FollowButton'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import FollowListDialog from '@/components/FollowListDialog'
import { format } from 'date-fns'
import { toast } from 'sonner'

const VERIFIED_BADGE: Record<VerificationLevel, { label: string; variant: 'default' | 'success' | 'warning' | 'destructive' | 'secondary' | 'outline' | 'accent' }> = {
  none: { label: 'Verified', variant: 'success' },
  gray: { label: 'Top Verified', variant: 'destructive' },
  green: { label: 'Verified', variant: 'success' },
  blue: { label: 'Verified', variant: 'default' },
}

export default function PublicProfilePage() {
  const { userId } = useParams<{ userId: string }>()
  const { profile } = useAuth()
  const [targetProfile, setTargetProfile] = useState<Profile | null>(null)
  const [pools, setPools] = useState<Pool[]>([])
  const [loading, setLoading] = useState(true)
  const [followOpen, setFollowOpen] = useState(false)
  const [followTab, setFollowTab] = useState<'followers' | 'following'>('followers')

  useEffect(() => {
    if (!userId) return
    fetchProfile()
    fetchPools()
  }, [userId])

  async function fetchProfile() {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()
    setTargetProfile(data as Profile | null)
    setLoading(false)
  }

  async function fetchPools() {
    const { data } = await supabase
      .from('pools')
      .select('*, organizer:profiles!organizer_id(id, display_name, trust_score, avatar_url)')
      .eq('organizer_id', userId)
      .in('status', ['open', 'confirmed_purchasing', 'purchased', 'fulfilled'])
      .order('created_at', { ascending: false })
      .limit(10)
    setPools((data ?? []) as unknown as Pool[])
  }

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 space-y-4">
        <div className="h-24 shimmer-bg rounded-2xl" />
        <div className="h-4 shimmer-bg rounded-full w-48 mx-auto" />
      </div>
    )
  }

  if (!targetProfile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold">User not found</h2>
        <Button asChild><Link to="/pools">Back to Pools</Link></Button>
      </div>
    )
  }

  return (
    <div className="min-h-screen">
      <div className="relative hero-gradient overflow-hidden">
        <div className="absolute size-64 rounded-full bg-white/10 blur-3xl -top-16 -right-16 animate-float-slow" />
        <div className="absolute size-48 rounded-full bg-yellow-400/10 blur-3xl bottom-0 -left-12 animate-float" />
        <div className="max-w-2xl mx-auto px-4 py-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              <UserAvatar
                avatar_url={targetProfile.avatar_url}
                display_name={targetProfile.display_name}
                verification_level={targetProfile.verification_level}
                is_verified={targetProfile.is_verified}
                className="size-20 rounded-full ring-4 ring-white/20 shadow-xl"
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl font-black text-white">
                <DisplayName
                  name={targetProfile.display_name}
                  level={targetProfile.verification_level}
                  isVerified={targetProfile.is_verified}
                  badgeClassName="size-[1.3em]"
                />
              </h1>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                {targetProfile.role === 'admin' && <Badge variant="destructive" className="text-xs">Admin</Badge>}
                {targetProfile.is_verified && (
                  <Badge variant={VERIFIED_BADGE[targetProfile.verification_level ?? 'none'].variant} className="text-xs flex items-center gap-0.5">
                    <ShieldCheck className="size-3" />
                    {VERIFIED_BADGE[targetProfile.verification_level ?? 'none'].label}
                  </Badge>
                )}
                <div className="flex items-center gap-1 bg-white/15 rounded-full px-2 py-0.5">
                  <Star className="size-3 fill-gold text-gold" />
                  <span className="text-xs font-bold text-white">{targetProfile.trust_score?.toFixed(1) ?? '—'}</span>
                </div>
              </div>
            </div>
          </div>
          {profile && profile.id !== targetProfile.id && (
            <div className="flex gap-2 flex-wrap">
              <FollowButton userId={targetProfile.id} followersCount={targetProfile.followers_count} />
              <Button variant="outline" size="sm" className="border-white/30 text-white bg-white/10 hover:bg-white/20 backdrop-blur-sm" asChild>
                <Link to="/messages">
                  <Mail className="size-4 mr-1" />Message
                </Link>
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 pt-4 pb-8 space-y-5">
        <Card>
          <CardContent className="pt-5 space-y-4">
            {targetProfile.bio ? (
              <p className="text-sm text-muted-foreground leading-relaxed">{targetProfile.bio}</p>
            ) : (
              <p className="text-sm text-muted-foreground italic">No bio yet.</p>
            )}
            <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
              {targetProfile.location && <span>{targetProfile.location}</span>}
              {targetProfile.website && (
                <a href={targetProfile.website} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                  {targetProfile.website}
                </a>
              )}
            </div>
            <div className="flex items-center gap-4">
              <button
                onClick={() => { setFollowTab('followers'); setFollowOpen(true) }}
                className="text-center hover:opacity-75 transition-opacity cursor-pointer"
              >
                <div className="text-lg font-extrabold text-primary">{targetProfile.followers_count}</div>
                <div className="text-[10px] text-muted-foreground">Followers</div>
              </button>
              <button
                onClick={() => { setFollowTab('following'); setFollowOpen(true) }}
                className="text-center hover:opacity-75 transition-opacity cursor-pointer"
              >
                <div className="text-lg font-extrabold text-primary">{targetProfile.following_count}</div>
                <div className="text-[10px] text-muted-foreground">Following</div>
              </button>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-3 gap-3">
          <div className="bg-card rounded-2xl border border-border/60 shadow-sm p-4 text-center">
            <div className="text-lg font-extrabold text-primary">{pools.length}</div>
            <div className="text-xs text-muted-foreground mt-0.5">Active Pools</div>
          </div>
          <div className="bg-card rounded-2xl border border-border/60 shadow-sm p-4 text-center">
            <div className="text-lg font-extrabold text-primary">{targetProfile.trust_score?.toFixed(1) ?? '—'}</div>
            <div className="text-xs text-muted-foreground mt-0.5">Trust Score</div>
          </div>
          <div className="bg-card rounded-2xl border border-border/60 shadow-sm p-4 text-center">
            <div className="text-lg font-extrabold text-primary">{targetProfile.is_verified ? '✓' : '—'}</div>
            <div className="text-xs text-muted-foreground mt-0.5">Verified</div>
          </div>
        </div>

        {pools.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Active Pools</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {pools.map(pool => (
                <Link key={pool.id} to={`/pools/${pool.id}`} className="block hover:bg-muted/40 rounded-lg p-3 transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm">{pool.title}</span>
                    <Badge variant="success" className="text-[10px]">{pool.status.replace(/_/g, ' ')}</Badge>
                  </div>
                </Link>
              ))}
            </CardContent>
          </Card>
        )}

        {pools.length === 0 && (
          <div className="text-center py-8 text-muted-foreground text-sm">
            No active pools yet
          </div>
        )}
      </div>

      <FollowListDialog
        userId={targetProfile.id}
        userName={targetProfile.display_name}
        open={followOpen}
        onOpenChange={setFollowOpen}
        initialTab={followTab}
      />
    </div>
  )
}