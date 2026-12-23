import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { isPast } from 'date-fns'
import { db } from '@/lib/db'
import type { Market } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { closesLabel } from '@/lib/pools'
import { PageTitle, Photo, SearchPill } from '@/components/kit'
import AccountMenu from '@/components/AccountMenu'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

type Stats = { market_id: string; buyer_count: number; selection_count: number; total_raised: number }

export default function MarketsPage() {
  const { profile } = useAuth()
  const [markets, setMarkets] = useState<Market[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')

  useEffect(() => {
    let cancelled = false
    async function load() {
      const { data, error } = await db
        .from('markets').select('*').in('status', ['open', 'closed', 'fulfilled']).order('created_at', { ascending: false })
      if (!error && data && data.length > 0) {
        const { data: stats } = await db.from('market_stats').select('*').in('market_id', data.map((m: Market) => m.id))
        const byId = new Map(((stats ?? []) as Stats[]).map(s => [s.market_id, s]))
        if (!cancelled) setMarkets((data as Market[]).map(m => ({ ...m, buyer_count: byId.get(m.id)?.buyer_count ?? 0 })))
      } else if (!error && !cancelled) setMarkets([])
      if (!cancelled) setLoading(false)
    }
    void load()
    const interval = setInterval(() => void load(), 30000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [])

  const q = query.trim().toLowerCase()
  const open = (m: Market) => m.status === 'open' && !(m.close_at && isPast(new Date(m.close_at)))
  const shown = markets
    .filter(m => !q || m.title.toLowerCase().includes(q) || (m.description ?? '').toLowerCase().includes(q))
    .sort((a, b) => Number(open(b)) - Number(open(a)))

  return (
    <div className="mx-auto max-w-[1920px] px-4 pt-[18px] lg:px-7 lg:pt-8">
      <div className="mb-[18px] flex items-center justify-between pl-1">
        <PageTitle>Markets</PageTitle>
        <div className="lg:hidden"><AccountMenu /></div>
        {profile && <Button asChild className="hidden lg:inline-flex"><Link to="/markets/new">Open a market</Link></Button>}
      </div>
      <SearchPill label="Search markets" placeholder="What's being shipped?" value={query} onChange={setQuery} />

      {!loading && shown.length === 0 ? (
        <div className="px-5 py-20 text-center">
          <p className="text-2xl font-medium tracking-[-0.015em]">{q ? `No markets match “${query.trim()}”` : 'No shipments yet'}</p>
          <p className="mt-2 mb-6 text-[17px] text-muted-foreground">Bringing in a list of things? Let other people add theirs.</p>
          <Button asChild size="lg"><Link to={profile ? '/markets/new' : '/auth'}>Open a market</Link></Button>
        </div>
      ) : (
        <div className="arrive mt-3.5 grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3 min-[100rem]:grid-cols-4">
          {loading
            ? [0, 1, 2].map(i => <Skeleton key={i} className="h-[320px] rounded-[32px]" />)
            : shown.map(m => (
              <Link key={m.id} to={`/markets/${m.id}`} className="group relative h-[320px] overflow-hidden rounded-[32px] bg-track transition-[scale] duration-200 active:scale-[.98] lg:h-[400px]">
                <Photo src={m.cover_image_url} kind="market" className="transition-[scale] duration-700 ease-glide group-hover:scale-[1.03]" />
                <span className="absolute inset-x-3 bottom-3 rounded-[24px] bg-white/86 p-[18px] text-ink backdrop-blur-xl">
                  <span className="line-clamp-2 text-2xl leading-[1.08] font-medium tracking-[-0.015em]">{m.title}</span>
                  <span className="mt-2 flex justify-between gap-3 text-[15px] text-[#4A4A4E]">
                    <span>{m.buyer_count} {m.buyer_count === 1 ? 'buyer' : 'buyers'} in</span>
                    <span>{!open(m) ? 'Closed' : m.close_at ? closesLabel(m.close_at) : 'No closing date'}</span>
                  </span>
                </span>
              </Link>
            ))}
        </div>
      )}
    </div>
  )
}
