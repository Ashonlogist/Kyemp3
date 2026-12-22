import { useEffect, useState } from 'react'
import { db } from '@/lib/db'

export interface PlatformStats {
  members: number
  pools: number
  markets: number
  raised: number
}

export function usePlatformStats() {
  const [stats, setStats] = useState<PlatformStats>({ members: 0, pools: 0, markets: 0, raised: 0 })

  useEffect(() => {
    let mounted = true
    void (async () => {
      try {
        const [{ count: members }, { count: pools }, { count: markets }, { data: statsRows }] = await Promise.all([
          db.from('profiles').select('id', { count: 'exact', head: true }),
          db.from('pools').select('id', { count: 'exact', head: true }).eq('pool_type', 'product').eq('status', 'open'),
          db.from('markets').select('id', { count: 'exact', head: true }).eq('status', 'open'),
          db.from('pool_stats').select('total_raised'),
        ])
        if (!mounted) return
        const raised = (statsRows ?? []).reduce((sum: number, r: { total_raised: number | null }) => sum + (r.total_raised ?? 0), 0)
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
