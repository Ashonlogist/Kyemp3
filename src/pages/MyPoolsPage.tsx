import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { picksText } from '../../shared/options'
import { Wallet, Loader2, Clock, CheckCircle2, XCircle, ShieldCheck, ArrowRight, PackageCheck, Layers } from 'lucide-react'
import { db } from '@/lib/db'
import { paidFor, refundFor } from '@/lib/pools'
import type { PoolContribution, Pool, PoolStats } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { format } from 'date-fns'

type GroupKey = 'needs_action' | 'active' | 'completed'

const GROUP_META: Record<GroupKey, { label: string; hint: string }> = {
  needs_action: { label: 'Needs Attention', hint: 'Complete your payment to secure your spot' },
  active: { label: 'Active', hint: 'Pools you\'ve paid into that are still underway' },
  completed: { label: 'Completed', hint: 'Delivered, refunded, or cancelled pools' },
}

function statusLabel(status: string): string {
  return status.replace(/_/g, ' ')
}

export default function MyPoolsPage() {
  const { profile } = useAuth()
  const [contributions, setContributions] = useState<PoolContribution[]>([])
  const [organized, setOrganized] = useState<Pool[]>([])
  const [stats, setStats] = useState<Record<string, PoolStats>>({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!profile) return
    let cancelled = false
    const load = async () => {
      const { data } = await db
        .from('pool_contributions')
        .select('*, pool:pools(id, title, image_url, pool_type, status, organizer_id, deadline, moq_units, required_participants, total_amount_needed)')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false })
      if (cancelled) return
      const contribs = (data ?? []) as unknown as PoolContribution[]
      setContributions(contribs)

      const poolIds = Array.from(new Set(contribs.map(c => c.pool_id)))
      if (poolIds.length > 0) {
        const { data: statRows } = await db
          .from('pool_stats')
          .select('*')
          .in('pool_id', poolIds)
        const map: Record<string, PoolStats> = {}
        for (const s of statRows ?? []) map[s.pool_id] = s as PoolStats
        setStats(map)
      }

      const org = await db
        .from('pools')
        .select('*')
        .eq('organizer_id', profile.id)
        .order('created_at', { ascending: false })
      if (!cancelled) setOrganized((org.data ?? []) as Pool[])
      if (!cancelled) setLoading(false)
    }
    void load()
    return () => { cancelled = true }
  }, [profile])

  if (!profile) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold">Sign in to view your pools</h2>
        <Button asChild><Link to="/auth">Sign In</Link></Button>
      </div>
    )
  }

  const groups: Record<GroupKey, PoolContribution[]> = { needs_action: [], active: [], completed: [] }
  for (const c of contributions) {
    const pool = c.pool as unknown as Pool | undefined
    if (c.status === 'pending' || c.status === 'failed') {
      groups.needs_action.push(c)
    } else if (
      c.status === 'confirmed' &&
      pool &&
      ['open', 'confirmed_purchasing', 'purchased'].includes(pool.status) &&
      c.fulfillment_status !== 'delivered'
    ) {
      groups.active.push(c)
    } else {
      groups.completed.push(c)
    }
  }

  const groupKeys: GroupKey[] = ['needs_action', 'active', 'completed']

  function renderProgress(c: PoolContribution) {
    const pool = c.pool as unknown as Pool | undefined
    const s = pool ? stats[pool.id] : undefined
    let target = 0
    let current = 0
    if (pool?.pool_type === 'product') {
      target = pool.moq_units ?? 0
      current = s?.contribution_count ?? 0
    } else if (pool?.pool_type === 'service') {
      target = pool.required_participants ?? 0
      current = s?.participant_count ?? 0
    } else {
      target = pool?.total_amount_needed ?? 0
      current = s?.total_raised ?? 0
    }
    if (!target) return null
    const pct = Math.min(100, Math.round((current / target) * 100))
    return (
      <div>
        <div className="flex justify-between text-[11px] text-muted-foreground mb-1">
          <span>Progress</span>
          <span>{pct}%</span>
        </div>
        <div className="h-1.5 rounded-full bg-muted overflow-hidden">
          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
      </div>
    )
  }

  function PoolRow({ c }: { c: PoolContribution }) {
    const pool = c.pool as unknown as Pool | undefined
    const isRefunded = c.status === 'refunded'
    return (
      <Link
        to={`/pools/${pool?.id}`}
        className="group flex items-center gap-3 rounded-xl border border-border/60 bg-card p-3 hover:border-primary/40 hover:shadow-sm transition-all"
      >
        {pool?.image_url ? (
          <img src={pool.image_url} alt="" className="size-12 rounded-lg object-cover shrink-0" />
        ) : (
          <div className="size-12 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <ShieldCheck className="size-5 text-primary" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-sm truncate">{pool?.title ?? 'Unknown pool'}</div>
          <div className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap mt-0.5">
            <span className="capitalize">{statusLabel(pool?.status ?? '')}</span>
            {c.picks?.length ? <span>· {picksText(c.picks)}</span> : c.units > 1 && <span>· {c.units} units</span>}
            {pool?.deadline && <span>· {format(new Date(pool.deadline), 'MMM d')}</span>}
          </div>
          {c.fulfillment_status && c.fulfillment_status !== 'pending' && (
            <div className="flex items-center gap-1 text-[11px] text-primary mt-1">
              <PackageCheck className="size-3" />
              <span className="capitalize">{c.fulfillment_status.replace(/_/g, ' ')}</span>
            </div>
          )}
        </div>
        <div className="text-right shrink-0">
          <div className={`font-bold text-sm ${isRefunded ? 'text-muted-foreground' : 'text-foreground'}`}>
            {isRefunded ? '–' : ''}GHS {(isRefunded ? refundFor(c) : paidFor(c)).toLocaleString()}
          </div>
          <div className="flex items-center gap-0.5 justify-end text-primary opacity-0 group-hover:opacity-100 transition-opacity text-xs font-semibold">
            View <ArrowRight className="size-3" />
          </div>
        </div>
      </Link>
    )
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight flex items-center gap-2">
            <Wallet className="size-6 text-primary" />
            My Pools
          </h1>
          <p className="text-muted-foreground text-sm mt-1">Track every pool you've joined at a glance.</p>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : (
        <>
          {contributions.length === 0 && organized.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center space-y-3">
                <Layers className="size-10 mx-auto opacity-20" />
                <p className="text-muted-foreground text-sm">You haven't joined any pools yet.</p>
                <Button asChild size="sm"><Link to="/pools">Browse Pools</Link></Button>
              </CardContent>
            </Card>
          ) : (
            <>
              {groupKeys.map(key => {
                const items = groups[key]
                if (items.length === 0) return null
                return (
                  <section key={key} className="space-y-2">
                    <div className="flex items-center gap-2">
                      <h2 className="font-bold text-sm">{GROUP_META[key].label}</h2>
                      <Badge variant="secondary" className="text-[10px]">{items.length}</Badge>
                      <span className="text-[11px] text-muted-foreground hidden sm:inline">{GROUP_META[key].hint}</span>
                    </div>
                    <div className="space-y-2">
                      {items.map(c => (
                        <div key={c.id} className="space-y-1.5">
                          <PoolRow c={c} />
                          {renderProgress(c)}
                          {c.status === 'pending' && (
                            <div className="flex items-center gap-1.5 text-xs text-warning-foreground pl-1">
                              <Clock className="size-3" />
                              Payment pending — complete it to keep your spot.
                              <Button size="sm" variant="link" className="p-0 h-auto text-primary" asChild>
                                <Link to={`/pools/${c.pool_id}/join`}>Pay now</Link>
                              </Button>
                            </div>
                          )}
                          {c.status === 'failed' && (
                            <div className="flex items-center gap-1.5 text-xs text-destructive pl-1">
                              <XCircle className="size-3" />
                              Payment failed.
                              <Button size="sm" variant="link" className="p-0 h-auto text-primary" asChild>
                                <Link to={`/pools/${c.pool_id}/join`}>Try again</Link>
                              </Button>
                            </div>
                          )}
                          {c.fulfillment_status === 'delivered' && (
                            <div className="flex items-center gap-1.5 text-xs text-success pl-1">
                              <CheckCircle2 className="size-3" />
                              Delivered. Enjoy your items!
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )
              })}

              {organized.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center gap-2">
                    <h2 className="font-bold text-sm">Pools You Organize</h2>
                    <Badge variant="secondary" className="text-[10px]">{organized.length}</Badge>
                  </div>
                  <div className="space-y-2">
                    {organized.map(pool => (
                      <Link
                        key={pool.id}
                        to={`/pools/${pool.id}`}
                        className="group flex items-center gap-3 rounded-xl border border-border/60 bg-card p-3 hover:border-primary/40 transition-all"
                      >
                        {pool.image_url ? (
                          <img src={pool.image_url} alt="" className="size-12 rounded-lg object-cover shrink-0" />
                        ) : (
                          <div className="size-12 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                            <ShieldCheck className="size-5 text-primary" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-sm truncate">{pool.title}</div>
                          <div className="text-xs text-muted-foreground mt-0.5 capitalize">{statusLabel(pool.status)}</div>
                        </div>
                        <ArrowRight className="size-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </Link>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
