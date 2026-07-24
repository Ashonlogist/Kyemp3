import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  Search, SlidersHorizontal, Plus, Clock, TrendingUp, Users,
  Package, Stethoscope, BarChart3, Sparkles, ArrowRight, Star
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Pool } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatDistanceToNow, isPast } from 'date-fns'

const POOL_TYPE_ICONS = { product: Package, service: Stethoscope, investment: BarChart3 }
const POOL_TYPE_LABELS = { product: 'Product', service: 'Service', investment: 'Investment' }
const POOL_TYPE_COLORS = {
  product: 'from-emerald-600 to-green-500',
  service: 'from-blue-600 to-cyan-500',
  investment: 'from-amber-500 to-yellow-400',
}

const STATUS_BADGE: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'destructive' | 'secondary' | 'outline' | 'accent' }> = {
  open: { label: 'Open', variant: 'success' },
  confirmed_purchasing: { label: 'Purchasing', variant: 'accent' },
  purchased: { label: 'Purchased', variant: 'accent' },
  fulfilled: { label: 'Fulfilled', variant: 'secondary' },
  failed_refunded: { label: 'Refunded', variant: 'destructive' },
  pending_approval: { label: 'Pending', variant: 'warning' },
  cancelled: { label: 'Cancelled', variant: 'secondary' },
}

function poolProgress(pool: Pool): { pct: number; label: string } {
  if (pool.pool_type === 'product') {
    const filled = pool.contribution_count ?? 0
    const total = pool.moq_units ?? 1
    return { pct: Math.min(100, (filled / total) * 100), label: `${filled} of ${total} units` }
  }
  if (pool.pool_type === 'service') {
    const filled = pool.participant_count ?? 0
    const total = pool.required_participants ?? 1
    return { pct: Math.min(100, (filled / total) * 100), label: `${filled} of ${total} joined` }
  }
  const raised = pool.total_raised ?? 0
  const needed = pool.total_amount_needed ?? 1
  return { pct: Math.min(100, (raised / needed) * 100), label: `GHS ${raised.toLocaleString()} of GHS ${needed.toLocaleString()}` }
}

// Floating orb for hero background decoration
function FloatingOrb({ className }: { className?: string }) {
  return (
    <div className={`absolute rounded-full blur-3xl pointer-events-none ${className}`} />
  )
}

export default function PoolsPage() {
  const { profile } = useAuth()
  const [pools, setPools] = useState<Pool[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [sortBy, setSortBy] = useState<string>('deadline')

  useEffect(() => {
    fetchPools()
    const interval = setInterval(fetchPools, 30000)
    return () => clearInterval(interval)
  }, [typeFilter, sortBy])

  async function fetchPools() {
    let query = supabase
      .from('pools')
      .select(`*, organizer:profiles!organizer_id(id, display_name, trust_score, avatar_url)`)
      .in('status', ['open', 'confirmed_purchasing', 'purchased', 'fulfilled'])

    if (typeFilter !== 'all') query = query.eq('pool_type', typeFilter)
    if (sortBy === 'deadline') query = query.order('deadline', { ascending: true })
    else query = query.order('created_at', { ascending: false })

    const { data, error } = await query
    if (!error && data) {
      const poolIds = data.map((p: { id: string }) => p.id)
      const { data: statsData } = poolIds.length > 0
        ? await supabase.from('pool_stats').select('*').in('pool_id', poolIds)
        : { data: [] }
      const statsMap = new Map((statsData ?? []).map((s: { pool_id: string; participant_count: number; contribution_count: number; total_raised: number }) => [s.pool_id, s]))
      setPools(data.map((p: { id: string }) => {
        const s = statsMap.get(p.id)
        return { ...p, participant_count: s?.participant_count ?? 0, contribution_count: s?.contribution_count ?? 0, total_raised: s?.total_raised ?? 0 }
      }) as unknown as Pool[])
    }
    setLoading(false)
  }

  const filtered = pools.filter(p => !search || p.title.toLowerCase().includes(search.toLowerCase()))

  return (
    <div className="min-h-screen bg-background">

      {/* ── Hero ─────────────────────────────────────────────────── */}
      <div className="relative overflow-hidden hero-gradient">
        {/* Decorative orbs */}
        <FloatingOrb className="size-96 bg-green-400/20 -top-24 -right-24 animate-float-slow" />
        <FloatingOrb className="size-64 bg-yellow-400/15 top-8 -left-16 animate-float" />
        <FloatingOrb className="size-48 bg-emerald-300/20 bottom-0 right-1/3 animate-float-delayed" />

        {/* Kente pattern overlay */}
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage: 'url(/kente-pattern.webp)',
            backgroundSize: '200px 200px',
            backgroundRepeat: 'repeat',
          }}
        />

        <div className="relative max-w-6xl mx-auto px-4 py-16 lg:py-20">
          <div className="flex flex-col lg:flex-row items-center gap-10 lg:gap-16">
            {/* Text */}
            <div className="flex-1 text-center lg:text-left space-y-6">
              <div className="inline-flex items-center gap-2 bg-white/10 backdrop-blur-sm border border-white/20 rounded-full px-4 py-1.5 text-xs font-semibold text-white/90 animate-fade-in">
                <Sparkles className="size-3.5 text-gold" />
                Ghana's Group Buying Platform
              </div>
              <h1 className="text-4xl lg:text-6xl font-black text-white tracking-tight leading-[1.05] animate-slide-up">
                Pool Together.{' '}
                <span className="block text-transparent bg-clip-text"
                  style={{ backgroundImage: 'linear-gradient(135deg, oklch(0.90 0.18 86), oklch(0.78 0.16 86))' }}>
                  Buy Smarter.
                </span>
              </h1>
              <p className="text-white/75 text-base lg:text-lg max-w-md mx-auto lg:mx-0 animate-slide-up stagger-2">
                Unlock bulk pricing, service discounts, and investment minimums
                that no individual could access alone.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center lg:justify-start animate-slide-up stagger-3">
                {profile ? (
                  <Button
                    size="lg"
                    asChild
                    className="bg-gold text-gold-foreground hover:bg-gold/90 font-bold shadow-xl shadow-gold/30 hover:-translate-y-0.5 transition-all duration-200"
                  >
                    <Link to="/pools/new">
                      <Plus className="size-5" />
                      Start a Pool
                    </Link>
                  </Button>
                ) : (
                  <Button
                    size="lg"
                    asChild
                    className="bg-gold text-gold-foreground hover:bg-gold/90 font-bold shadow-xl shadow-gold/30 hover:-translate-y-0.5 transition-all duration-200"
                  >
                    <Link to="/auth">
                      <Sparkles className="size-5" />
                      Get Started Free
                    </Link>
                  </Button>
                )}
                <Button
                  size="lg"
                  variant="outline"
                  className="border-white/30 text-white bg-white/10 hover:bg-white/20 backdrop-blur-sm font-semibold"
                  onClick={() => document.getElementById('pools-grid')?.scrollIntoView({ behavior: 'smooth' })}
                >
                  Browse Pools
                  <ArrowRight className="size-4" />
                </Button>
              </div>

              {/* Stats */}
              <div className="flex gap-6 justify-center lg:justify-start pt-2 animate-slide-up stagger-4">
                {[
                  { value: '100%', label: 'Escrow Protected' },
                  { value: 'Auto', label: 'Refunds' },
                  { value: 'GHS', label: 'Local Currency' },
                ].map(stat => (
                  <div key={stat.label} className="text-center">
                    <div className="text-xl font-black text-white">{stat.value}</div>
                    <div className="text-xs text-white/60">{stat.label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Hero image */}
            <div className="relative w-full lg:w-[440px] lg:h-[320px] flex-shrink-0 animate-scale-in stagger-2">
              <div className="relative rounded-2xl overflow-hidden shadow-2xl shadow-black/40 animate-float-slow">
                <img
                  src="/hero-pools.webp"
                  alt="People pooling money together"
                  className="w-full h-64 lg:h-80 object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent" />
                {/* Floating stat chips */}
                <div className="absolute top-4 right-4 glass rounded-xl px-3 py-2 text-xs font-bold text-foreground animate-bounce-subtle">
                  ✓ Pool filling fast!
                </div>
                <div className="absolute bottom-4 left-4 glass rounded-xl px-3 py-2 flex items-center gap-2 animate-bounce-subtle" style={{ animationDelay: '1s' }}>
                  <div className="flex -space-x-1.5">
                    {['K', 'A', 'E', '+'].map((l, i) => (
                      <div key={i} className="size-6 rounded-full bg-primary text-primary-foreground text-[9px] font-black flex items-center justify-center border-2 border-white">
                        {l}
                      </div>
                    ))}
                  </div>
                  <span className="text-xs font-semibold text-foreground">127 members saved this month</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Category tabs ───────────────────────────────────────── */}
      <div className="sticky top-16 z-30 bg-background/90 backdrop-blur-xl border-b border-border shadow-sm">
        <div className="max-w-6xl mx-auto px-4 py-3 flex gap-2 overflow-x-auto scrollbar-hide">
          {[
            { key: 'all', label: 'All Pools', Icon: Sparkles, color: 'text-primary' },
            { key: 'product', label: 'Products', Icon: Package, color: 'text-emerald-600' },
            { key: 'service', label: 'Services', Icon: Stethoscope, color: 'text-blue-600' },
            { key: 'investment', label: 'Investments', Icon: BarChart3, color: 'text-amber-600' },
          ].map(({ key, label, Icon, color }) => (
            <button
              key={key}
              onClick={() => setTypeFilter(key)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-all duration-200 cursor-pointer ${
                typeFilter === key
                  ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/80'
              }`}
            >
              <Icon className={`size-4 ${typeFilter === key ? 'text-primary-foreground' : color}`} />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Main content ─────────────────────────────────────────── */}
      <div id="pools-grid" className="max-w-6xl mx-auto px-4 py-8 space-y-8">

        {/* Filters row */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              placeholder="Search pools..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-9 bg-card border-border/60 focus:border-primary/50 focus:ring-2 focus:ring-primary/15 transition-all"
            />
          </div>
          <Select value={sortBy} onValueChange={setSortBy}>
            <SelectTrigger className="w-full sm:w-44 bg-card">
              <SlidersHorizontal className="size-4 mr-1 text-muted-foreground" />
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="deadline">Closing Soon</SelectItem>
              <SelectItem value="newest">Newest First</SelectItem>
            </SelectContent>
          </Select>
          {profile && (
            <Button
              asChild
              className="bg-primary hover:bg-primary/90 shadow-lg shadow-primary/20 hover:-translate-y-0.5 transition-all duration-200"
            >
              <Link to="/pools/new">
                <Plus className="size-4" />
                Create Pool
              </Link>
            </Button>
          )}
        </div>

        {/* Pool Grid */}
        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="rounded-2xl border bg-card overflow-hidden">
                <div className="h-40 shimmer-bg" />
                <div className="p-5 space-y-3">
                  <div className="h-4 w-2/3 shimmer-bg rounded-full" />
                  <div className="h-3 w-full shimmer-bg rounded-full" />
                  <div className="h-2 w-full shimmer-bg rounded-full" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-24 space-y-4 animate-fade-in">
            <div className="size-20 mx-auto rounded-3xl hero-gradient flex items-center justify-center shadow-2xl shadow-primary/30 animate-bounce-subtle">
              <span className="text-3xl">🫙</span>
            </div>
            <h3 className="font-bold text-xl text-foreground">No pools found</h3>
            <p className="text-muted-foreground">Be the first to create one!</p>
            {profile && (
              <Button
                asChild
                size="lg"
                className="mt-2 bg-primary shadow-lg shadow-primary/30 hover:-translate-y-0.5 transition-all duration-200"
              >
                <Link to="/pools/new"><Plus className="size-4" />Create a Pool</Link>
              </Button>
            )}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.map((pool, idx) => {
              const prog = poolProgress(pool)
              const Icon = POOL_TYPE_ICONS[pool.pool_type]
              const gradientClass = POOL_TYPE_COLORS[pool.pool_type]
              const deadlinePast = isPast(new Date(pool.deadline))
              const status = STATUS_BADGE[pool.status] ?? { label: pool.status, variant: 'secondary' as const }

              return (
                <Link
                  key={pool.id}
                  to={`/pools/${pool.id}`}
                  className="group animate-slide-up card-hover rounded-2xl border border-border/60 bg-card overflow-hidden shadow-sm hover:border-primary/30"
                  style={{ animationDelay: `${idx * 0.06}s`, opacity: 0 }}
                >
                  {/* Image area */}
                  <div className="relative h-44 overflow-hidden">
                    {pool.image_url ? (
                      <img
                        src={pool.image_url}
                        alt={pool.title}
                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                      />
                    ) : (
                      <div className={`w-full h-full bg-gradient-to-br ${gradientClass} flex items-center justify-center`}>
                        <Icon className="size-14 text-white/30" />
                        {/* Decorative circles */}
                        <div className="absolute size-32 rounded-full bg-white/10 -bottom-8 -right-8" />
                        <div className="absolute size-20 rounded-full bg-white/10 -top-6 -left-6" />
                      </div>
                    )}
                    {/* Gradient overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />

                    {/* Status badge */}
                    <div className="absolute top-3 right-3">
                      <Badge
                        variant={status.variant}
                        className="text-xs font-bold shadow-lg backdrop-blur-sm"
                      >
                        {status.label}
                      </Badge>
                    </div>

                    {/* Type chip */}
                    <div className="absolute bottom-3 left-3 flex items-center gap-1.5 bg-black/40 backdrop-blur-sm rounded-full px-2.5 py-1">
                      <Icon className="size-3 text-white/80" />
                      <span className="text-white/90 text-[10px] font-semibold">{POOL_TYPE_LABELS[pool.pool_type]}</span>
                    </div>
                  </div>

                  {/* Content */}
                  <div className="p-4 space-y-3">
                    <h3 className="font-bold text-sm leading-tight line-clamp-2 group-hover:text-primary transition-colors">
                      {pool.title}
                    </h3>

                    {/* Progress */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-muted-foreground">{prog.label}</span>
                        <span className="font-bold text-primary">{Math.round(prog.pct)}%</span>
                      </div>
                      <div className="relative h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full bg-gradient-to-r ${gradientClass} transition-all duration-1000`}
                          style={{ width: `${prog.pct}%` }}
                        />
                        {prog.pct > 0 && prog.pct < 100 && (
                          <div
                            className="absolute top-0 h-full w-8 bg-gradient-to-r from-transparent via-white/40 to-transparent animate-shimmer"
                            style={{ left: `${Math.max(0, prog.pct - 8)}%` }}
                          />
                        )}
                      </div>
                    </div>

                    {/* Footer */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <div className="size-5 rounded-full bg-primary/20 flex items-center justify-center">
                          <Users className="size-3 text-primary" />
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {pool.organizer?.display_name?.split(' ')[0] ?? 'Unknown'}
                        </span>
                        {(pool.organizer?.trust_score ?? 0) > 0 && (
                          <span className="flex items-center gap-0.5 text-xs text-amber-500 font-semibold">
                            <Star className="size-2.5 fill-amber-500" />
                            {pool.organizer?.trust_score?.toFixed(1)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-xs">
                        <Clock className={`size-3 ${deadlinePast ? 'text-destructive' : 'text-muted-foreground'}`} />
                        <span className={deadlinePast ? 'text-destructive font-semibold' : 'text-muted-foreground'}>
                          {deadlinePast
                            ? 'Closed'
                            : formatDistanceToNow(new Date(pool.deadline), { addSuffix: true })}
                        </span>
                      </div>
                    </div>

                    {/* Price */}
                    {pool.pool_type === 'product' && pool.price_per_participant && (
                      <div className="pt-2 border-t border-border/60 flex items-baseline gap-1.5">
                        <span className="text-base font-black text-primary">
                          GHS {pool.price_per_participant.toLocaleString()}
                        </span>
                        <span className="text-xs text-muted-foreground">per participant</span>
                      </div>
                    )}
                    {pool.pool_type === 'service' && pool.discounted_price && (
                      <div className="pt-2 border-t border-border/60 flex items-baseline gap-2">
                        <span className="text-base font-black text-primary">GHS {pool.discounted_price.toLocaleString()}</span>
                        {pool.normal_price && (
                          <>
                            <span className="text-xs text-muted-foreground line-through">GHS {pool.normal_price.toLocaleString()}</span>
                            <Badge variant="success" className="text-[10px] px-1.5 py-0 h-4">
                              {Math.round((1 - pool.discounted_price / pool.normal_price) * 100)}% off
                            </Badge>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </Link>
              )
            })}
          </div>
        )}

        {/* Trust section */}
        <div className="relative overflow-hidden rounded-2xl hero-gradient p-6 lg:p-8 text-white">
          <FloatingOrb className="size-64 bg-white/10 -top-16 -right-16 animate-float-slow" />
          <div className="relative grid sm:grid-cols-3 gap-6">
            {[
              { icon: '🔒', title: 'Escrow Protected', desc: 'Your money is held safely until the pool fills and purchase is confirmed.' },
              { icon: '↩️', title: 'Auto Refunds', desc: 'If a pool fails to fill by its deadline, every participant gets a full refund — automatically.' },
              { icon: '⭐', title: 'Rated Organizers', desc: 'Every organizer is rated after each pool. Trust scores visible to all.' },
            ].map(item => (
              <div key={item.title} className="flex gap-3">
                <span className="text-2xl shrink-0">{item.icon}</span>
                <div>
                  <div className="font-bold text-sm">{item.title}</div>
                  <div className="text-white/70 text-xs mt-0.5 leading-relaxed">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
