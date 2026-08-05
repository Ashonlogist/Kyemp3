import { useState, useEffect } from 'react'
import { Search, User, Package, SlidersHorizontal, X, Star, ShieldCheck, Users } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/contexts/AuthContext'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Link } from 'react-router-dom'
import FollowButton from '@/components/FollowButton'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'

type SearchTab = 'users' | 'pools'

export default function SearchPage() {
  const { profile } = useAuth()
  const [tab, setTab] = useState<SearchTab>('users')
  const [query, setQuery] = useState('')
  const [users, setUsers] = useState<{ id: string; display_name: string | null; avatar_url: string | null; trust_score: number; followers_count: number; is_verified: boolean; bio: string | null }[]>([])
  const [pools, setPools] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [userFilter, setUserFilter] = useState<'all' | 'verified'>('all')
  const [poolFilter, setPoolFilter] = useState<'all' | 'product' | 'service' | 'investment'>('all')
  const [poolSort, setPoolSort] = useState<'deadline' | 'newest' | 'popular'>('deadline')
  const [debouncedQuery, setDebouncedQuery] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 300)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (debouncedQuery) {
      searchUsers()
      searchPools()
    } else {
      setUsers([])
      setPools([])
    }
  }, [debouncedQuery, userFilter, poolFilter, poolSort])

  async function searchUsers() {
    setLoading(true)
    try {
      let q = supabase
        .from('profiles')
        .select('id, display_name, avatar_url, trust_score, followers_count, is_verified, bio')
        .or(`display_name.ilike.%${debouncedQuery}%,bio.ilike.%${debouncedQuery}%`)
        .limit(20)

      if (userFilter === 'verified') {
        q = q.eq('is_verified', true)
      }

      const { data } = await q
      setUsers((data ?? []) as typeof users)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Search failed'
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  async function searchPools() {
    setLoading(true)
    try {
      let q = supabase
        .from('pools')
        .select('*, organizer:profiles!organizer_id(id, display_name, trust_score, avatar_url)')
        .in('status', ['open', 'confirmed_purchasing', 'purchased', 'fulfilled'])
        .or(`title.ilike.%${debouncedQuery}%,description.ilike.%${debouncedQuery}%`)

      if (poolFilter !== 'all') {
        q = q.eq('pool_type', poolFilter)
      }

      if (poolSort === 'deadline') {
        q = q.order('deadline', { ascending: true })
      } else if (poolSort === 'newest') {
        q = q.order('created_at', { ascending: false })
      } else if (poolSort === 'popular') {
        q = q.order('created_at', { ascending: false })
      }

      const { data } = await q.limit(20)
      setPools(data ?? [])
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Search failed'
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Search</h1>
        <p className="text-muted-foreground text-sm mt-1">Find people and pools to connect with</p>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-muted-foreground" />
        <Input
          placeholder="Search people or pools…"
          value={query}
          onChange={e => setQuery(e.target.value)}
          className="pl-10 h-12 text-base bg-card border-border/60 focus:border-primary/50 focus:ring-2 focus:ring-primary/15"
        />
        {query && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-2 top-1/2 -translate-y-1/2"
            onClick={() => setQuery('')}
          >
            <X className="size-4" />
          </Button>
        )}
      </div>

      <div className="flex gap-2">
        <Button
          variant={tab === 'users' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('users')}
          className="gap-1.5"
        >
          <User className="size-4" /> People
        </Button>
        <Button
          variant={tab === 'pools' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('pools')}
          className="gap-1.5"
        >
          <Package className="size-4" /> Pools
        </Button>
      </div>

      {tab === 'users' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Filter:</span>
            <Select value={userFilter} onValueChange={v => setUserFilter(v as typeof userFilter)}>
              <SelectTrigger className="w-36 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Users</SelectItem>
                <SelectItem value="verified">Verified Only</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-16 shimmer-bg rounded-xl" />
              ))}
            </div>
          ) : users.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <User className="size-10 mx-auto mb-2 opacity-30" />
              <p>No users found</p>
            </div>
          ) : (
            <div className="space-y-3">
              {users.map(user => (
                <Card key={user.id} className="overflow-hidden">
                  <CardContent className="p-4 flex items-center gap-4">
                    <Link to={`/profile/${user.id}`} className="shrink-0">
                      <Avatar className="size-12">
                        <AvatarFallback className="bg-primary text-primary-foreground font-bold text-lg">
                          {(user.display_name ?? '?').charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                    </Link>
                    <div className="flex-1 min-w-0">
                      <Link to={`/profile/${user.id}`} className="font-semibold text-sm hover:underline flex items-center gap-1.5">
                        {user.display_name ?? 'Unknown'}
                        {user.is_verified && <ShieldCheck className="size-4 text-success" />}
                      </Link>
                      {user.bio && (
                        <p className="text-xs text-muted-foreground truncate mt-0.5">{user.bio}</p>
                      )}
                      <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                        <span className="flex items-center gap-0.5">
                          <Star className="size-3 fill-amber-500 text-amber-500" />
                          {user.trust_score?.toFixed(1) ?? '—'}
                        </span>
                        <span>{user.followers_count ?? 0} followers</span>
                      </div>
                    </div>
                    {profile && profile.id !== user.id && (
                      <FollowButton userId={user.id} followersCount={user.followers_count} />
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'pools' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={poolFilter} onValueChange={v => setPoolFilter(v as typeof poolFilter)}>
              <SelectTrigger className="w-36 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="product">Products</SelectItem>
                <SelectItem value="service">Services</SelectItem>
                <SelectItem value="investment">Investments</SelectItem>
              </SelectContent>
            </Select>
            <Select value={poolSort} onValueChange={v => setPoolSort(v as typeof poolSort)}>
              <SelectTrigger className="w-36 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="deadline">Closing Soon</SelectItem>
                <SelectItem value="newest">Newest</SelectItem>
                <SelectItem value="popular">Most Popular</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {loading ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-48 shimmer-bg rounded-2xl" />
              ))}
            </div>
          ) : pools.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Package className="size-10 mx-auto mb-2 opacity-30" />
              <p>No pools found</p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {pools.map(pool => (
                <Link
                  key={pool.id}
                  to={`/pools/${pool.id}`}
                  className="group animate-slide-up card-hover rounded-2xl border border-border/60 bg-card overflow-hidden shadow-sm hover:border-primary/30"
                >
                  <div className="relative h-36 overflow-hidden">
                    {pool.image_url ? (
                      <img src={pool.image_url} alt={pool.title} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center">
                        <Package className="size-10 text-primary/30" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                    <div className="absolute top-3 right-3">
                      <Badge variant="success" className="text-xs font-bold">{pool.status}</Badge>
                    </div>
                  </div>
                  <div className="p-4 space-y-2">
                    <h3 className="font-bold text-sm leading-tight line-clamp-2 group-hover:text-primary transition-colors">{pool.title}</h3>
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Users className="size-3" />
                      <span>{pool.organizer?.display_name?.split(' ')[0] ?? 'Unknown'}</span>
                    </div>
                    <div className="text-xs font-bold text-primary">
                      {pool.pool_type === 'product' && pool.price_per_participant && `GHS ${pool.price_per_participant.toLocaleString()}/unit`}
                      {pool.pool_type === 'service' && pool.discounted_price && `GHS ${pool.discounted_price.toLocaleString()}`}
                      {pool.pool_type === 'investment' && pool.price_per_unit && `GHS ${pool.price_per_unit.toLocaleString()}/unit`}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}