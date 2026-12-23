import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '@/lib/db'
import type { Pool, Post, Profile, VerificationLevel } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { closesLabel, ghs, isJoinable, poolFill, withPoolStats } from '@/lib/pools'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { Icon, Photo, PoolTile, Ring, RoundButton } from '@/components/kit'
import { Wordmark } from '@/components/Logo'
import NotificationBell from '@/components/NotificationBell'
import AccountMenu from '@/components/AccountMenu'
import { openSearch } from '@/components/SearchBar'
import UserAvatar from '@/components/UserAvatar'
import { DisplayName } from '@/components/VerifiedBadge'
import ComposePost from '@/components/ComposePost'
import PostCard from '@/components/PostCard'
import FollowButton from '@/components/FollowButton'
import ShareSheet from '@/components/ShareSheet'
import LandingPage from '@/pages/LandingPage'

interface SuggestedFollow {
  id: string
  display_name: string | null
  avatar_url: string | null
  trust_score: number | null
  followers_count: number | null
  is_verified: boolean
  verification_level: VerificationLevel | null
}

export default function HomePage() {
  const { profile } = useAuth()
  return profile ? <MemberHome profile={profile} /> : <LandingPage />
}

function MemberHome({ profile }: { profile: Profile }) {
  const [posts, setPosts] = useState<Post[]>([])
  const [pools, setPools] = useState<Pool[]>([])
  const [mine, setMine] = useState<Pool | null>(null)
  const [people, setPeople] = useState<SuggestedFollow[]>([])
  const [loading, setLoading] = useState(true)
  const userId = profile.id

  const loadFeed = useCallback(async () => {
    const [{ data: postData }, { data: poolData }, { data: joined }, { data: follows }, { data: peopleData }] = await Promise.all([
      db.from('posts').select('*, user:profiles(*)').order('created_at', { ascending: false }).limit(30),
      db.from('pools').select('*').eq('pool_type', 'product').eq('status', 'open').gt('deadline', new Date().toISOString()).order('deadline').limit(12),
      db.from('pool_contributions').select('pool:pools(*)').eq('user_id', userId).eq('status', 'confirmed'),
      db.from('follows').select('following_id').eq('follower_id', userId),
      db
        .from('profiles')
        .select('id, display_name, avatar_url, trust_score, followers_count, is_verified, verification_level')
        .neq('id', userId)
        .order('followers_count', { ascending: false })
        .limit(20),
    ])

    setPosts(((postData ?? []) as unknown as Post[]).filter(p => p.user))

    const joinedPools = ((joined ?? []) as unknown as { pool: Pool | null }[])
      .map(c => c.pool).filter((p): p is Pool => !!p && isJoinable(p))
      .sort((a, b) => a.deadline.localeCompare(b.deadline))
    const [open, withMine] = await Promise.all([withPoolStats((poolData ?? []) as Pool[]), withPoolStats(joinedPools)])
    setPools(open)
    setMine(withMine.find(p => poolFill(p).left > 0) ?? withMine[0] ?? null)

    const following = new Set((follows ?? []).map((f: { following_id: string }) => f.following_id))
    setPeople(((peopleData ?? []) as SuggestedFollow[]).filter(p => !following.has(p.id)).slice(0, 5))
    setLoading(false)
  }, [userId])

  useEffect(() => { void loadFeed() }, [loadFeed])

  // Without a pool of your own, the lead story is whichever one is nearest to filling.
  const nearest = [...pools].filter(p => poolFill(p).left > 0).sort((a, b) => poolFill(b).pct - poolFill(a).pct)[0]
  const lead = mine ?? nearest ?? null
  const closing = pools.filter(p => p.id !== lead?.id).slice(0, 6)
  const sideBySide = loading || closing.length > 0

  return (
    <div className="mx-auto max-w-[1920px] lg:px-7">
      <div className={cn(sideBySide && 'xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,42%)] xl:gap-3.5')}>
        <Lead pool={lead} joined={!!mine} loading={loading} />
        {sideBySide && (
          <section className="flex min-w-0 flex-col pt-7 xl:pt-0">
            <div className="flex items-center justify-between px-5 lg:px-0 xl:pb-1.5 xl:pl-1.5">
              <h2 className="text-2xl font-medium">Closing soon</h2>
              <Link to="/pools" className="py-2.5 text-muted-foreground hover:text-foreground">See all</Link>
            </div>
            <div className="no-scrollbar arrive flex gap-2.5 overflow-x-auto px-5 pt-2.5 lg:px-0 xl:grid xl:flex-1 xl:auto-rows-fr xl:grid-cols-3 xl:overflow-visible xl:pt-0">
              {loading
                ? [0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-[232px] w-[172px] shrink-0 rounded-[26px] xl:h-auto xl:w-auto" />)
                : closing.map(p => <PoolTile key={p.id} pool={p} className="h-[232px] w-[172px] shrink-0 xl:h-auto xl:w-auto" />)}
            </div>
          </section>
        )}
      </div>

      <div className="grid gap-x-12 pt-7 lg:grid-cols-[minmax(0,760px)_minmax(320px,400px)] lg:justify-center min-[100rem]:grid-cols-[minmax(0,1fr)_400px] lg:pt-10">
        <div className="min-w-0">
          <section aria-label="Posts" className="px-5 pt-1 lg:px-0">
            <ComposePost profile={profile} onPosted={() => void loadFeed()} />
            {loading ? (
              <div className="space-y-4 pt-8"><Skeleton className="h-12" /><Skeleton className="h-64" /></div>
            ) : posts.length === 0 ? (
              <p className="py-14 text-center text-[17px] text-muted-foreground">No posts yet. Share what you're looking to buy and see who wants in.</p>
            ) : (
              <div className="min-[100rem]:grid min-[100rem]:grid-cols-2 min-[100rem]:items-start min-[100rem]:gap-x-10">
                {posts.map(post => (
              <PostCard
                key={post.id} post={post} currentUserId={profile.id} currentProfile={profile} showFollow
                onDeleted={id => setPosts(prev => prev.filter(p => p.id !== id))}
              />
                ))}
              </div>
            )}
          </section>
        </div>

        {people.length > 0 && (
          <aside className="px-5 pt-10 lg:px-0 lg:pt-0">
            <section className="rounded-[30px] bg-muted p-5 lg:sticky lg:top-24">
              <h2 className="mb-4 text-xl font-medium">People to follow</h2>
              <ul className="space-y-4">
                {people.map(p => (
                  <li key={p.id} className="flex items-center gap-3">
                    <Link to={`/profile/${p.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                      <UserAvatar avatar_url={p.avatar_url} display_name={p.display_name} className="size-11" />
                      <span className="min-w-0">
                        <DisplayName name={p.display_name} level={p.verification_level} isVerified={p.is_verified} className="font-semibold" />
                        <span className="block truncate text-[15px] text-muted-foreground">
                          {p.trust_score ? `${p.trust_score.toFixed(1)} trust score` : `${p.followers_count ?? 0} followers`}
                        </span>
                      </span>
                    </Link>
                    <FollowButton userId={p.id} />
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        )}
      </div>
    </div>
  )
}

function Lead({ pool, joined, loading }: { pool: Pool | null; joined: boolean; loading: boolean }) {
  const [shareOpen, setShareOpen] = useState(false)
  const fill = pool && poolFill(pool)
  const n = (v: number) => v.toLocaleString('en-US')

  let eyebrow = 'Nothing open right now'
  let title = <>Start the<br />next one</>
  if (pool && fill) {
    eyebrow = joined ? "You're in this one" : pool.title
    title = fill.left === 0 ? <>It's full.<br />The order goes in next</>
      : <>{fill.left} more {fill.left === 1 ? 'spot' : 'spots'}<br />and it ships</>
  }

  return (
    <section className="relative h-[560px] rounded-b-[38px] bg-ink text-white lg:rounded-[36px]">
      {/* Only the photo is clipped, so the header menus can open past the edge. */}
      <div className="absolute inset-0 overflow-hidden rounded-[inherit]">
        {!loading && <Photo src={pool ? pool.image_url : '/img/hero-chairs.jpg'} kind={pool?.pool_type} className="object-[center_40%]" />}
        <span className="scrim" />
        <span className="absolute inset-x-0 top-0 h-32 bg-linear-to-b from-black/50 to-transparent lg:hidden" />
      </div>
      <header className="absolute inset-x-[18px] top-[18px] z-20 flex items-center justify-between lg:hidden">
        <Wordmark className="h-[22px]" />
        <span className="flex gap-2">
          <RoundButton icon="search" label="Search" tone="glass" onClick={openSearch} />
          <NotificationBell tone="glass" />
          <AccountMenu />
        </span>
      </header>
      {!loading && (
        <div className="animate-slide-up absolute inset-x-5 bottom-5 lg:inset-x-10 lg:bottom-10">
          <p className="truncate text-white/88">{eyebrow}</p>
          <h1 className="mt-1 mb-[18px] text-[40px] leading-none font-medium tracking-[-0.021em] lg:mb-7 lg:text-[clamp(56px,6vw,88px)] lg:leading-[.94]">{title}</h1>
          {pool && fill ? (
            <div className="glass-photo flex items-center gap-3 rounded-full p-[7px] pl-4 font-medium lg:max-w-[440px]">
              <Link to={`/pools/${pool.id}`} className="flex min-w-0 flex-1 items-center gap-3 py-2">
                <Ring pct={fill.pct} className="size-6" />
                <span className="truncate">
                  {n(fill.filled)} of {n(fill.total)}, {closesLabel(pool.deadline).replace('Closes', 'closes')}
                </span>
              </Link>
              <button type="button" aria-label="Share this pool" onClick={() => setShareOpen(true)} className="flex size-[46px] shrink-0 items-center justify-center rounded-full bg-white text-ink hover:bg-white/90">
                <Icon name="share" />
              </button>
              <ShareSheet open={shareOpen} onOpenChange={setShareOpen} poolId={pool.id} />
            </div>
          ) : (
            <Button asChild size="lg" variant="white"><Link to="/pools/new">Start a pool</Link></Button>
          )}
        </div>
      )}
    </section>
  )
}
