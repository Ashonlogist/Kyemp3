import { differenceInCalendarDays, isPast } from 'date-fns'
import { supabase } from '@/lib/supabase'
import type { Pool, PoolStats } from '@/types'

export const VISIBLE_POOL_STATUSES = ['open', 'confirmed_purchasing', 'purchased', 'fulfilled']

export { FEE_PERCENT, PAYSTACK_PERCENT, TRANSFER_FEE_GHS, feesOn, paidFor, refundFor, transferFee } from '../../supabase/functions/_shared/fee'

export function ghs(n: number | null | undefined): string {
  return `GHS ${(n ?? 0).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n ?? 0) ? 0 : 2, maximumFractionDigits: 2 })}`
}

/** What one spot costs, whichever kind of pool it is. */
export function poolPrice(pool: Pool): number {
  if (pool.pool_type === 'product') return pool.price_per_participant ?? pool.unit_bulk_price ?? 0
  if (pool.pool_type === 'service') return pool.discounted_price ?? 0
  return pool.price_per_unit ?? 0
}

/** The price outside the pool. Only services record one. */
export function usualPrice(pool: Pool): number | null {
  const usual = pool.pool_type === 'service' ? pool.normal_price : null
  return usual && usual > poolPrice(pool) ? usual : null
}

export interface PoolFill {
  filled: number
  total: number
  left: number
  pct: number
  /** True when progress is counted in cedis rather than spots. */
  money: boolean
}

export function poolFill(pool: Pool): PoolFill {
  const money = pool.pool_type === 'investment'
  const filled = money
    ? pool.total_raised ?? 0
    : pool.pool_type === 'product' ? pool.contribution_count ?? 0 : pool.participant_count ?? 0
  const total = (money
    ? pool.total_amount_needed
    : pool.pool_type === 'product' ? pool.moq_units : pool.required_participants) || 1
  return { filled, total, left: Math.max(0, total - filled), pct: Math.min(100, (filled / total) * 100), money }
}

export function isJoinable(pool: Pool): boolean {
  return pool.status === 'open' && !isPast(new Date(pool.deadline))
}

export function leftLabel(pool: Pool): string {
  if (!isJoinable(pool)) return pool.status === 'fulfilled' ? 'Delivered' : 'Closed'
  const { left, money } = poolFill(pool)
  if (left === 0) return 'Full'
  return money ? `${ghs(left)} left` : `${left} left`
}

export function daysLabel(date: string): string {
  if (isPast(new Date(date))) return 'Closed'
  const d = differenceInCalendarDays(new Date(date), new Date())
  return d === 0 ? 'Today' : `${d} ${d === 1 ? 'day' : 'days'}`
}

export function closesLabel(date: string): string {
  if (isPast(new Date(date))) return 'Closed'
  const d = differenceInCalendarDays(new Date(date), new Date())
  if (d === 0) return 'Closes today'
  if (d === 1) return 'Closes tomorrow'
  if (d < 7) return `Closes ${new Date(date).toLocaleDateString('en-GB', { weekday: 'long' })}`
  return `Closes in ${d} days`
}

export async function withPoolStats(pools: Pool[]): Promise<Pool[]> {
  if (pools.length === 0) return pools
  const { data } = await supabase.from('pool_stats').select('*').in('pool_id', pools.map(p => p.id))
  const stats = new Map(((data ?? []) as PoolStats[]).map(s => [s.pool_id, s]))
  return pools.map(p => {
    const s = stats.get(p.id)
    return {
      ...p,
      participant_count: s?.participant_count ?? 0,
      contribution_count: s?.contribution_count ?? 0,
      total_raised: s?.total_raised ?? 0,
    }
  })
}

export function firstName(name: string | null | undefined, fallback = 'The organizer'): string {
  return name?.trim().split(/\s+/)[0] || fallback
}
