import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, BarChart3, Clock, Package, Plus, RefreshCw, Sparkles, Star,
  Stethoscope, Store, TrendingUp, Users,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Pool, Post, VerificationLevel } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import ComposePost from '@/components/ComposePost'
import PostCard from '@/components/PostCard'
import FollowButton from '@/components/FollowButton'
import { formatDistanceToNow, isPast } from 'date-fns'

const POOL_TYPE_ICONS = { product: Package, service: Stethoscope, investment: BarChart3 }
const POOL_TYPE_COLORS = {
  product: 'from-emerald-600 to-green-500',
  service: 'from-blue-600 to-cyan-500',
  investment: 'from-amber-500 to-yellow-400',
}

interface SuggestedFollow {
  id: string
  display_name: string | null
  avatar_url: string | null
  bio: string | null
  trust_score: number | null
  followers_count: number | null
  is_verified: boolean
  verification_level: VerificationLevel | null
  following: boolean
}

interface PlatformStats {
  members: number
  pools: number
  markets: number
  raised: number
}

function HeroIllustration() {
  return (
    <svg viewBox="0 0 480 320" fill="none" className="w-full h-auto" aria-hidden="true">
      <defs>
        <linearGradient id="hg-bag" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" className="text-primary" stopColor="currentColor" />
          <stop offset="100%" className="text-accent" stopColor="currentColor" />
        </linearGradient>
        <linearGradient id="hg-card" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.25" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.05" />
        </linearGradient>
      </defs>

      <rect x="40" y="36" width="400" height="248" rx="28" className="text-primary" fill="url(#hg-card)" />
      <circle cx="80" cy="72" r="3" className="fill-primary/30" />
      <circle cx="420" cy="96" r="5" className="fill-accent/30" />
      <circle cx="408" cy="250" r="4" className="fill-primary/30" />

      {/* Person left */}
      <g className="text-primary/80">
        <circle cx="130" cy="120" r="26" fill="currentColor" />
        <circle cx="130" cy="66" r="22" fill="currentColor" />
      </g>
      {/* Person right */}
      <g className="text-accent/70">
        <circle cx="350" cy="126" r="24" fill="currentColor" />
        <circle cx="350" cy="74" r="20" fill="currentColor" />
      </g>
      {/* Person back-center */}
      <g className="text-primary/40">
        <circle cx="240" cy="104" r="18" fill="currentColor" />
        <circle cx="240" cy="60" r="15" fill="currentColor" />
      </g>

      {/* Shopping bag */}
      <g className="text-primary" fill="url(#hg-bag)">
        <path d="M216 168h48l8 76h-64l8-76Z" />
        <path d="M228 180a12 12 0 0 1 24 0" stroke="currentColor" strokeWidth="5" fill="none" className="text-foreground/70" />
      </g>

      {/* Coin badges */}
      <g className="text-amber-500">
        <circle cx="298" cy="196" r="16" fill="currentColor" fillOpacity="0.9" />
        <text x="298" y="201" textAnchor="middle" fontSize="16" fontWeight="700" fill="#7c2d12">¢</text>
      </g>
      <circle cx="180" cy="212" r="12" className="fill-accent/60" />
      <circle cx="338" cy="238" r="10" className="fill-primary/40" />

      {/* Count pill */}
      <rect x="252" y="130" width="78" height="26" rx="13" fill="currentColor" className="text-foreground" fillOpacity="0.08" />
      <circle cx="268" cy="143" r="6" className="fill-emerald-500" />
      <text x="282" y="147" fontSize="11" fontWeight="600" className="fill-foreground/80">32 joined</text>

      <circle cx="380" cy="60" r="7" className="fill-emerald-500" />
      <circle cx="120" cy="240" r="6" className="fill-accent" />
    </svg>
  )
}

function usePlatformStats() {
  const [stats, setStats] = useState<PlatformStats>({ members: 0, pools: 0, markets: 0, raised: 0 })

  useEffect(() => {
    let mounted = true
    void (async () => {
      try {
        const [{ count: members }, { count: pools }, { count: markets }, { data: statsRows }] = await Promise.all([
          supabase.from('profiles').select('id', { count: 'exact', head: true }),
          supabase.from('pools').select('id', { count: 'exact', head: true }).eq('status', 'open'),
          supabase.from('markets').select('id', { count: 'exact', head: true }).eq('status', 'open'),
          supabase.from('pool_stats').select('total_raised'),
        ])
        if (!mounted) return
        const raised = (statsRows ?? []).reduce((sum, r) => sum + (r.total_raised ?? 0), 0)
        setStats({
          members: members ?? 0,
          pools: pools ?? 0,
          markets: markets ?? 0,
          raised,
        })
      } catch {
        if (mounted) setStats({ members: 0, pools: 0, markets: 0, raised: 0 })
      }
    })()
    return () => {
      mounted = false
    }
  }, [])

  return stats
}

export default function HomePage() {
  const { profile, loading: authLoading } = useAuth()
  const stats = usePlatformStats()
  const [posts, setPosts] = useState<Post[]>([])
  const [pools, setPools] = useState<Pool[]>([])
  const [people, setPeople] = useState<SuggestedFollow[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const loadFeed = useCallback(async () => {
    if (!profile) return
    setRefreshing(true)
    const [{ data: postData }, { data: poolData }, { data: me }] = await Promise.all([
      supabase.from('posts').select('*, user:profiles(*)').order('created_at', { ascending: false }).limit(30),
      supabase
        .from('pools')
        .select('*, organizer:profiles!organizer_id(id, display_name, trust_score, avatar_url, verification_level, is_verified)')
        .in('status', ['open', 'confirmed_purchasing', 'purchased', 'fulfilled'])
        .order('created_at', { ascending: false })
        .limit(5),
      supabase.from('follows').select('following_id').eq('follower_id', profile.id),
    ])
    const followingIds = new Set((me ?? []).map((f: { following_id: string }) => f.following_id))

    if (postData) setPosts((postData as unknown as Post[]).filter(p => p.user))

    if (poolData && poolData.length > 0) {
      const ids = (poolData as { id: string }[]).map(p => p.id)
      const { data: statsData } = await supabase.from('pool_stats').select('*').in('pool_id', ids)
      const statsMap = new Map((statsData ?? []).map((s: { pool_id: string; participant_count: number; contribution_count: number; total_raised: number }) => [s.pool_id, s]))
      setPools((poolData as unknown as Pool[]).map(p => {
        const s = statsMap.get(p.id)
        return { ...p, participant_count: s?.participant_count ?? 0, contribution_count: s?.contribution_count ?? 0, total_raised: s?.total_raised ?? 0 }
      }))
    } else {
      setPools([])
    }

    const { data: peopleData } = await supabase
      .from('profiles')
      .select('id, display_name, avatar_url, bio, trust_score, followers_count, is_verified, verification_level')
      .neq('id', profile.id)
      .order('followers_count', { ascending: false })
      .limit(6)
    if (peopleData) {
      setPeople(
        (peopleData as SuggestedFollow[])
          .filter(p => !followingIds.has(p.id))
          .slice(0, 5)
          .map(p => ({ ...p, following: false })),
      )
    }

    setLoading(false)
    setRefreshing(false)
  }, [profile])

  useEffect(() => {
    if (profile) void loadFeed()
  }, [profile, loadFeed])

  if (authLoading || (loading && profile)) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-8 grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
        <div className="space-y-4">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      </div>
    )
  }

  if (!profile) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-10">
        <div className="grid lg:grid-cols-2 gap-10 items-center animate-fade-in">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-xs font-semibold text-primary">
              <Sparkles className="size-3.5" /> Group buying for everyone
            </div>
            <h1 className="text-4xl sm:text-5xl font-black leading-tight tracking-tight">
              Pool together.
              <br />
              <span className="text-primary">Pay less.</span>
            </h1>
            <p className="text-muted-foreground leading-relaxed max-w-lg">
              Kyemp3 lets you team up with trusted neighbours to bulk-buy products, unlock group
              discounts on services, and invest together — with money held in escrow until the deal closes.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild size="lg" className="gap-2">
                <Link to="/pools">Browse Pools <ArrowRight className="size-4" /></Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="gap-2">
                <Link to="/markets"><Store className="size-4" /> Explore Markets</Link>
              </Button>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2 max-w-md">
              <StatTile value={stats.pools.toLocaleString()} label="Live pools" />
              <StatTile value={stats.members.toLocaleString()} label="Members" />
              <StatTile value={`GHS ${(stats.raised / 1000).toFixed(1)}k`} label="Pooled" />
            </div>
          </div>

          <div className="bg-card border border-border/60 rounded-3xl p-6 shadow-xl shadow-black/5">
            <HeroIllustration />
          </div>
        </div>

        {pools.length === 0 ? null : (
          <div className="mt-14">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-extrabold flex items-center gap-2">
                <TrendingUp className="size-5 text-primary" /> Trending Pools
              </h2>
              <Link to="/pools" className="text-sm font-semibold text-primary hover:underline flex items-center gap-1">
                View all <ArrowRight className="size-3.5" />
              </Link>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {pools.slice(0, 6).map(pool => {
                const Icon = POOL_TYPE_ICONS[pool.pool_type]
                return (
                  <Link
                    key={pool.id}
                    to={`/pools/${pool.id}`}
                    className="bg-card border border-border/60 rounded-2xl overflow-hidden hover:border-primary/40 hover:shadow-lg transition-all group"
                  >
                    <div className={cn('h-32 bg-gradient-to-br flex items-center justify-center', POOL_TYPE_COLORS[pool.pool_type])}>
                      {pool.image_url ? (
                        <img src={pool.image_url} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <Icon className="size-10 text-white/60" />
                      )}
                    </div>
                    <div className="p-4 space-y-1.5">
                      <p className="font-semibold text-sm leading-snug line-clamp-2 group-hover:text-primary transition-colors">{pool.title}</p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1"><Users className="size-3" />{pool.organizer?.display_name?.split(' ')[0] ?? 'Unknown'}</span>
                        <Badge variant="success" className="text-[10px]">Open</Badge>
                      </div>
                    </div>
                  </Link>
                )
              })}
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-6">
      {/* Stats strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <Link to="/pools" className="bg-card border border-border/60 rounded-2xl p-4 hover:border-primary/40 transition-colors">
          <div className="text-2xl font-black text-primary">{stats.pools}</div>
          <div className="text-xs text-muted-foreground mt-0.5">Open pools</div>
        </Link>
        <Link to="/markets" className="bg-card border border-border/60 rounded-2xl p-4 hover:border-primary/40 transition-colors">
          <div className="text-2xl font-black text-primary">{stats.markets}</div>
          <div className="text-xs text-muted-foreground mt-0.5">Open markets</div>
        </Link>
        <div className="bg-card border border-border/60 rounded-2xl p-4">
          <div className="text-2xl font-black text-primary">GHS {(stats.raised / 1000).toFixed(1)}k</div>
          <div className="text-xs text-muted-foreground mt-0.5">Pooled in escrow</div>
        </div>
        <div className="bg-card border border-border/60 rounded-2xl p-4">
          <div className="text-2xl font-black text-primary">{stats.members.toLocaleString()}</div>
          <div className="text-xs text-muted-foreground mt-0.5">Members</div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6 items-start">
        {/* ── Feed column ─────────────────────────────── */}
        <div className="lg:col-span-2 space-y-4 min-w-0">
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-black flex items-center gap-2">
              Home
              {refreshing && <RefreshCw className="size-4 text-primary animate-spin" />}
            </h1>
            <div className="flex items-center gap-1">
              <Button asChild variant="outline" size="sm" className="gap-1.5">
                <Link to="/markets/new"><Plus className="size-3.5" />Market</Link>
              </Button>
              <Button asChild size="sm" className="gap-1.5">
                <Link to="/pools/new"><Plus className="size-3.5" />Pool</Link>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void loadFeed()} className="text-muted-foreground gap-1.5">
                <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} /> Refresh
              </Button>
            </div>
          </div>

          <ComposePost profile={profile} onPosted={() => void loadFeed()} />

          {posts.length === 0 ? (
            <div className="text-center py-16 space-y-3 border border-dashed border-border/70 rounded-2xl">
              <TrendingUp className="size-10 mx-auto text-muted-foreground/40" />
              <p className="font-semibold">No posts yet</p>
              <p className="text-sm text-muted-foreground px-6">
                Be the first to share a thought, start a poll, or upload a photo for the community.
              </p>
            </div>
          ) : (
            posts.map(post => (
              <PostCard
                key={post.id}
                post={post}
                currentUserId={profile.id}
                currentProfile={profile}
                onDeleted={id => setPosts(prev => prev.filter(p => p.id !== id))}
              />
            ))
          )}
        </div>

        {/* ── Suggestions column ──────────────────────── */}
        <div className="space-y-5 lg:sticky lg:top-20 min-w-0 max-w-full">
          {/* Suggested pools */}
          <section className="bg-card border border-border/60 rounded-2xl p-4">
            <h2 className="font-bold text-sm flex items-center gap-1.5 mb-3">
              <TrendingUp className="size-4 text-primary" /> Suggested Pools
            </h2>
            {pools.length === 0 ? (
              <p className="text-xs text-muted-foreground pb-1">No active pools right now.</p>
            ) : (
              <div className="space-y-3">
                {pools.map(pool => {
                  const Icon = POOL_TYPE_ICONS[pool.pool_type]
                  const deadlinePast = isPast(new Date(pool.deadline))
                  return (
                    <Link
                      key={pool.id}
                      to={`/pools/${pool.id}`}
                      className="flex gap-3 group hover:bg-muted/40 -mx-2 px-2 py-1.5 rounded-xl transition-colors"
                    >
                      <div className={cn('size-11 rounded-xl overflow-hidden bg-gradient-to-br shrink-0', POOL_TYPE_COLORS[pool.pool_type])}>
                        {pool.image_url ? (
                          <img src={pool.image_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Icon className="size-5 text-white/50" />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate group-hover:text-primary transition-colors">{pool.title}</p>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5 min-w-0">
                          <span className="flex items-center gap-1 truncate min-w-0">
                            <Users className="size-3 shrink-0" />
                            {pool.organizer?.display_name?.split(' ')[0] ?? 'Unknown'}
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            <Clock className="size-3" />
                            {deadlinePast ? 'Closed' : formatDistanceToNow(new Date(pool.deadline), { addSuffix: true })}
                          </span>
                        </div>
                      </div>
                      <ArrowRight className="size-4 text-muted-foreground/40 shrink-0 self-center group-hover:text-primary transition-colors" />
                    </Link>
                  )
                })}
              </div>
            )}
            <Link to="/pools" className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 mt-3 pt-2 border-t border-border/50">
              Browse all pools <ArrowRight className="size-3" />
            </Link>
          </section>

          {/* Suggested follows */}
          <section className="bg-card border border-border/60 rounded-2xl p-4">
            <h2 className="font-bold text-sm flex items-center gap-1.5 mb-3">
              <Users className="size-4 text-primary" /> Suggested Follows
            </h2>
            {people.length === 0 ? (
              <p className="text-xs text-muted-foreground pb-1">You're all caught up!</p>
            ) : (
              <div className="space-y-3">
                {people.map(p => (
                  <div key={p.id} className="flex items-center gap-2.5">
                    <Link to={`/profile/${p.id}`} className="shrink-0">
                      <UserAvatar
                        avatar_url={p.avatar_url}
                        display_name={p.display_name}
                        verification_level={p.verification_level}
                        is_verified={p.is_verified}
                        className="size-10"
                      />
                    </Link>
                    <div className="flex-1 min-w-0">
                      <Link to={`/profile/${p.id}`} className="text-sm font-semibold hover:underline block">
                        <DisplayName
                          name={p.display_name}
                          level={p.verification_level}
                          isVerified={p.is_verified}
                        />
                      </Link>
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="flex items-center gap-0.5">
                          <Star className="size-3 fill-amber-500 text-amber-500" />
                          {p.trust_score?.toFixed(1) ?? '—'}
                        </span>
                        <span>{p.followers_count ?? 0} followers</span>
                      </div>
                    </div>
                    <FollowButton userId={p.id} initialFollowing={false} followersCount={p.followers_count ?? 0} />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

function StatTile({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl border border-border/60 bg-card p-3 text-center">
      <div className="text-lg font-black text-primary">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}
