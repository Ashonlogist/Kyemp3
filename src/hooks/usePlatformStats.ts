import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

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
