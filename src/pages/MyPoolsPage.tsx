import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { picksText } from '../../shared/options'
import { db } from '@/lib/db'
import { ghs, paidFor, refundFor } from '@/lib/pools'
import type { PoolContribution, Pool, PoolStats } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Bar, PageTitle, Photo } from '@/components/kit'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { format } from 'date-fns'

type GroupKey = 'needs_action' | 'active' | 'completed'

const GROUP_META: Record<GroupKey, { label: string; hint: string }> = {
  needs_action: { label: 'Needs attention', hint: 'Complete your payment to secure your spot' },
  active: { label: 'Active', hint: 'Pools you\'ve paid into that are still underway' },
  completed: { label: 'Completed', hint: 'Delivered, refunded, or cancelled pools' },
}

function statusLabel(status: string): string {
  const text = status.replace(/_/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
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
        .select('*, pool:pools(id, title, image_url, pool_type, status, organizer_id, deadline, moq_units)')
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
    const target = pool?.moq_units ?? 0
    const current = s?.contribution_count ?? 0
    if (!target) return null
    const pct = Math.min(100, Math.round((current / target) * 100))
    return (
      <div className="mt-4">
        <Bar pct={pct} />
        <div className="mt-2 text-[15px] text-muted-foreground">{current} of {target} in</div>
      </div>
    )
  }

  const CARD = 'group flex min-w-0 flex-col rounded-[28px] bg-muted p-4 transition-colors hover:bg-accent'
  const GRID = 'grid gap-3 md:grid-cols-2 xl:grid-cols-3 min-[100rem]:grid-cols-4'

  function Top({ pool, line, price }: { pool?: Pool; line: string; price?: string }) {
    return (
      <div className="flex items-center gap-4">
        <span className="relative size-[84px] shrink-0 overflow-hidden rounded-[20px]"><Photo src={pool?.image_url} /></span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[17px] leading-tight font-medium">{pool?.title ?? 'Unknown pool'}</span>
          <span className="mt-1 block text-[15px] text-muted-foreground">{line}</span>
          {price && <span className="mt-1 block font-medium tabular-nums">{price}</span>}
        </span>
      </div>
    )
  }

  function PoolCard({ c }: { c: PoolContribution }) {
    const pool = c.pool as unknown as Pool | undefined
    const refunded = c.status === 'refunded'
    const unpaid = c.status === 'pending' || c.status === 'failed'
    const line = [
      refunded ? 'Refunded' : statusLabel(pool?.status ?? ''),
      picksText(c.picks) || (c.units > 1 ? `${c.units} units` : ''),
      pool?.status === 'open' && pool.deadline ? `Closes ${format(new Date(pool.deadline), 'd MMM')}` : '',
    ].filter(Boolean).join(', ')
    return (
      <div className={CARD}>
        <Link to={`/pools/${c.pool_id}`} className="block">
          <Top pool={pool} line={line} price={ghs(refunded ? refundFor(c) : paidFor(c))} />
          {renderProgress(c)}
        </Link>
        {unpaid && (
          <div className="mt-4 flex items-center justify-between gap-3 border-t pt-3">
            <span className="text-[15px] text-brand-text">{c.status === 'pending' ? 'Not paid yet' : "The payment didn't go through"}</span>
            <Button asChild size="sm"><Link to={`/pools/${c.pool_id}/join`}>{c.status === 'pending' ? 'Pay now' : 'Try again'}</Link></Button>
          </div>
        )}
        {c.fulfillment_status && c.fulfillment_status !== 'pending' && <p className="mt-3 border-t pt-3 text-[15px] font-medium">{statusLabel(c.fulfillment_status)}</p>}
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1920px] px-4 pt-[18px] lg:px-7 lg:pt-8">
      <PageTitle>My pools</PageTitle>
      {loading ? (
        <div className={cn(GRID, 'mt-6')}>{[0, 1, 2].map(i => <Skeleton key={i} className="h-[160px] rounded-[28px]" />)}</div>
      ) : contributions.length === 0 && organized.length === 0 ? (
        <div className="px-5 py-20 text-center">
          <p className="text-2xl font-medium tracking-[-0.015em]">You haven't joined any pools yet</p>
          <Button asChild size="lg" className="mt-6"><Link to="/pools">See open pools</Link></Button>
        </div>
      ) : (
        <div className="space-y-10 pt-7">
          {groupKeys.filter(key => groups[key].length > 0).map(key => (
            <section key={key}>
              <h2 className="text-xl font-medium">{GROUP_META[key].label} <span className="text-muted-foreground">{groups[key].length}</span></h2>
              <p className="mt-0.5 mb-3.5 text-[15px] text-muted-foreground">{GROUP_META[key].hint}</p>
              <div className={GRID}>{groups[key].map(c => <PoolCard key={c.id} c={c} />)}</div>
            </section>
          ))}
          {organized.length > 0 && (
            <section>
              <h2 className="mb-3.5 text-xl font-medium">Pools you organize <span className="text-muted-foreground">{organized.length}</span></h2>
              <div className={GRID}>{organized.map(pool => <Link key={pool.id} to={`/pools/${pool.id}`} className={CARD}><Top pool={pool} line={statusLabel(pool.status)} /></Link>)}</div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
