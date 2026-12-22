import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '@/lib/db'
import type { Pool, PoolType } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { VISIBLE_POOL_STATUSES, isJoinable, withPoolStats } from '@/lib/pools'
import { PageTitle, PoolTile, SearchPill, Segmented } from '@/components/kit'
import AccountMenu from '@/components/AccountMenu'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

type Sort = 'deadline' | 'newest' | 'joined'
type Kind = 'all' | PoolType

/** Neighbouring cards differ in height, which gives the grid its staggered look. */
function Column({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('arrive flex min-w-0 flex-1 flex-col gap-2.5 lg:gap-3.5', className)}>{children}</div>
}

function useColumns() {
  const count = () => window.innerWidth >= 1280 ? 4 : window.innerWidth >= 768 ? 3 : 2
  const [n, setN] = useState(count)
  useEffect(() => {
    const on = () => setN(count())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return n
}

export default function PoolsPage() {
  const { profile } = useAuth()
  const [pools, setPools] = useState<Pool[]>([])
  const [loading, setLoading] = useState(true)
  const [kind, setKind] = useState<Kind>('all')
  const [sort, setSort] = useState<Sort>('deadline')
  const [query, setQuery] = useState('')
  const columns = useColumns()

  useEffect(() => {
    let cancelled = false
    async function load() {
      const { data, error } = await db.from('pools').select('*').in('status', VISIBLE_POOL_STATUSES)
      if (error || !data) { if (!cancelled) setLoading(false); return }
      const next = await withPoolStats(data as Pool[])
      if (cancelled) return
      setPools(next)
      setLoading(false)
    }
    void load()
    const interval = setInterval(() => void load(), 30000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return pools
      .filter(p => (kind === 'all' || p.pool_type === kind) && (!q || p.title.toLowerCase().includes(q) || (p.description ?? '').toLowerCase().includes(q)))
      .sort((a, b) =>
        Number(isJoinable(b)) - Number(isJoinable(a))
        || (sort === 'newest' ? b.created_at.localeCompare(a.created_at)
          : sort === 'joined' ? (b.participant_count ?? 0) - (a.participant_count ?? 0)
          : a.deadline.localeCompare(b.deadline)))
  }, [pools, kind, sort, query])

  const cols = Array.from({ length: columns }, (_, c) => shown.filter((_, i) => i % columns === c))

  return (
    <div className="mx-auto max-w-[1440px] px-4 pt-[18px] lg:px-7 lg:pt-8">
      <div className="mb-[18px] flex items-center justify-between pl-1">
        <PageTitle>Pools</PageTitle>
        <div className="lg:hidden"><AccountMenu /></div>
        <div className="hidden gap-2 lg:flex">
          <Button asChild variant="secondary"><Link to="/requests">Request a product</Link></Button>
          {profile && <Button asChild><Link to="/pools/new">Start a pool</Link></Button>}
        </div>
      </div>

      <div className="grid gap-2 lg:grid-cols-[1fr_auto_auto]">
        <SearchPill label="Search pools" placeholder="What do you want to buy?" value={query} onChange={setQuery} />
        <Segmented<Sort>
          label="Sort pools" value={sort} onChange={setSort}
          options={[{ value: 'deadline', label: 'Closing soon' }, { value: 'newest', label: 'New' }, { value: 'joined', label: 'Most joined' }]}
        />
        <Segmented<Kind>
          label="Kind of pool" value={kind} onChange={setKind} className="no-scrollbar overflow-x-auto"
          options={[{ value: 'all', label: 'All' }, { value: 'product', label: 'Products' }, { value: 'service', label: 'Services' }, { value: 'investment', label: 'Invest' }]}
        />
      </div>

      {!loading && shown.length === 0 ? (
        <div className="px-5 py-20 text-center">
          <p className="text-2xl font-medium tracking-[-0.015em]">{query.trim() ? `No pools match “${query.trim()}”` : 'No pools here yet'}</p>
          <p className="mt-2 mb-6 text-[17px] text-muted-foreground">{query.trim() ? 'Try a shorter word, or start one yourself.' : 'Found a supplier with a minimum order? Start one.'}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild size="lg"><Link to={profile ? '/pools/new' : '/auth'}>Start a pool</Link></Button>
            <Button asChild size="lg" variant="secondary"><Link to="/requests">Request a product</Link></Button>
          </div>
        </div>
      ) : (
        <div className="mt-3.5 flex gap-2.5 lg:gap-3.5">
          {cols.map((col, c) => (
            <Column key={c}>
              {loading
                ? [0, 1, 2].map(i => <Skeleton key={i} className={cn('rounded-[26px]', (i + c) % 2 ? 'h-[226px] lg:h-[300px]' : 'h-[270px] lg:h-[380px]')} />)
                : col.map((p, i) => <PoolTile key={p.id} pool={p} layout="grid" className={(i + c) % 2 ? 'h-[226px] lg:h-[300px]' : 'h-[270px] lg:h-[380px]'} />)}
            </Column>
          ))}
        </div>
      )}
      {!loading && shown.length > 0 && (
        <p className="pt-8 text-center text-[17px] text-muted-foreground">Can't find it? <Link to="/requests" className="font-medium text-foreground underline underline-offset-4">Request a product</Link></p>
      )}
    </div>
  )
}
