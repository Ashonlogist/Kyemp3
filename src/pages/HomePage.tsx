import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BarChart3, Clock, Package, RefreshCw, Search, Star, Stethoscope, TrendingUp, Users } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Pool, Post, VerificationLevel } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { openSearch } from '@/components/SearchBar'
import UserAvatar from '@/components/UserAvatar'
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

export default function HomePage() {
  const { profile, loading: authLoading } = useAuth()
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
      <div className="max-w-6xl mx-auto px-4 py-24 text-center space-y-4 animate-fade-in">
        <TrendingUp className="size-12 mx-auto text-primary" />
        <h2 className="text-2xl font-black">Welcome to the Kyemp3 feed</h2>
        <p className="text-muted-foreground">Sign in to see thoughts, polls and updates from the community.</p>
        <Button asChild size="lg" className="mt-2">
          <Link to="/auth">Sign in to continue</Link>
        </Button>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-6">
      <div className="grid lg:grid-cols-3 gap-6 items-start">
        {/* ── Feed column ─────────────────────────────── */}
        <div className="lg:col-span-2 space-y-4 min-w-0">
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-black flex items-center gap-2">
              Home
              {refreshing && <RefreshCw className="size-4 text-primary animate-spin" />}
            </h1>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={openSearch}
                className="text-muted-foreground gap-1.5 md:hidden"
              >
                <Search className="size-4" /> Search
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
        <div className="space-y-5 lg:sticky lg:top-20">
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
                        <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                          <span className="flex items-center gap-1 truncate">
                            <Users className="size-3" />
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
                      <Link to={`/profile/${p.id}`} className="text-sm font-semibold hover:underline block truncate">
                        {p.display_name ?? 'Unknown'}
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
