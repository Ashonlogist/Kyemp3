import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { Clock, ShieldCheck, Star, User, LogOut, Heart, MessageCircle, Users, Edit3, Mail } from 'lucide-react'
import { db } from '@/lib/db'
import type { Profile, Pool, VerificationLevel } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PoolTile } from '@/components/kit'
import { withPoolStats } from '@/lib/pools'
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
    const { data } = await db
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()
    setTargetProfile(data as Profile | null)
    setLoading(false)
  }

  async function fetchPools() {
    const { data } = await db
      .from('pools')
      .select('*, organizer:profiles!organizer_id(id, display_name, trust_score, avatar_url)')
      .eq('organizer_id', userId)
      .in('status', ['open', 'confirmed_purchasing', 'purchased', 'fulfilled'])
      .order('created_at', { ascending: false })
      .limit(10)
    setPools(await withPoolStats((data ?? []) as unknown as Pool[]))
  }

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1920px] px-4 py-16 lg:px-7 space-y-4">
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
      <div className="mx-auto w-full max-w-[1920px] px-4 pt-4 lg:px-7">
        <div className="rounded-[36px] bg-ink p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              <UserAvatar
                avatar_url={targetProfile.avatar_url}
                display_name={targetProfile.display_name}
                verification_level={targetProfile.verification_level}
                is_verified={targetProfile.is_verified}
                className="size-20 rounded-full "
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-[clamp(26px,7vw,32px)] leading-[1.1] font-medium text-white">
                <DisplayName
                  wrap
                  name={targetProfile.display_name}
                  level={targetProfile.verification_level}
                  isVerified={targetProfile.is_verified}
                  badgeClassName="size-[1em]"
                />
              </h1>
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                {targetProfile.role === 'admin' && <Badge variant="accent" className="text-xs">Admin</Badge>}
                {targetProfile.is_verified && (
                  <Badge variant={VERIFIED_BADGE[targetProfile.verification_level ?? 'none'].variant} className="text-xs flex items-center gap-0.5">
                    <ShieldCheck className="size-3" />
                    {VERIFIED_BADGE[targetProfile.verification_level ?? 'none'].label}
                  </Badge>
                )}
                <div className="flex items-center gap-1 bg-white/15 rounded-full px-2 py-0.5">
                  <Star className="size-3 fill-current text-white" />
                  <span className="text-xs font-medium text-white">{targetProfile.trust_score?.toFixed(1) ?? '—'}</span>
                </div>
              </div>
            </div>
          </div>
          {profile && profile.id !== targetProfile.id && (
            <div className="flex gap-2 flex-wrap">
              <FollowButton userId={targetProfile.id} />
              <Button variant="outline" size="sm" className="bg-white/14 text-white hover:bg-white/24" asChild>
                <Link to={`/messages?user=${targetProfile.id}`}>
                  <Mail className="size-4 mr-1" />Message
                </Link>
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1920px] px-4 pt-3.5 pb-8 space-y-3.5 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start lg:gap-7 lg:space-y-0 lg:px-7">
        <div className="space-y-3.5">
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
        </div>

        <section className="pt-3 lg:pt-1">
          <h2 className="mb-3.5 text-xl font-medium">Active pools</h2>
          {pools.length === 0 ? <p className="text-[17px] text-muted-foreground">No active pools yet</p> : (
            <div className="grid grid-cols-2 gap-2.5 lg:gap-3.5 xl:grid-cols-3 min-[100rem]:grid-cols-4">
              {pools.map(p => <PoolTile key={p.id} pool={p} layout="grid" className="h-[270px] lg:h-[320px]" />)}
            </div>
          )}
        </section>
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