import { db } from '@/lib/db'

type Row = { id: string; created_at: string }

/**
 * Calls `onNew` for each row added from now on, by asking every few seconds.
 * It rests while the tab is hidden and catches up when it's opened again.
 * Returns a function that stops it.
 */
export function watchNew<T extends Row>(
  { table, column, value, select = '*', everyMs = 4000 }: { table: string; column: string; value: string; select?: string; everyMs?: number },
  onNew: (row: T) => void,
): () => void {
  let stopped = false
  let busy = false
  // A little overlap, so a row saved while we were asking isn't missed.
  let since = new Date(Date.now() - 5000).toISOString()
  const seen = new Set<string>()

  async function check() {
    if (stopped || busy || document.hidden) return
    busy = true
    const { data } = await db.from(table).select(select).eq(column, value).gte('created_at', since).order('created_at').limit(100)
    busy = false
    if (stopped) return
    for (const row of (data ?? []) as T[]) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      if (row.created_at > since) since = row.created_at
      onNew(row)
    }
  }

  const timer = setInterval(() => void check(), everyMs)
  const wake = () => void check()
  document.addEventListener('visibilitychange', wake)
  return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', wake) }
}

/** Adds a row to a list unless it's already there. */
export function addOnce<T extends { id: string }>(list: T[], row: T, at: 'start' | 'end' = 'end'): T[] {
  if (list.some(r => r.id === row.id)) return list
  return at === 'start' ? [row, ...list] : [...list, row]
}
