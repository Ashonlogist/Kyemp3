import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { db } from '@/lib/db'
import { requestProduct } from '@/lib/api'
import type { ProductRequest } from '@/types'
import { useAuth } from '@/contexts/AuthContext'
import { PageTitle, Photo } from '@/components/kit'
import PasteLink from '@/components/PasteLink'
import { Button } from '@/components/ui/button'
import { FormProblem } from '@/components/ui/form-problem'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

type Row = ProductRequest & { votes: number; mine: boolean }
const EMPTY = { link: '', title: '', note: '', image_url: '' }

export default function RequestsPage() {
  const { profile } = useAuth()
  const userId = profile?.id
  const canPool = profile?.role === 'admin' || profile?.kyc_status === 'verified'
  const [rows, setRows] = useState<Row[] | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await db.from('product_requests').select('*').order('created_at', { ascending: false }).limit(200)
    if (error) { toast.error("Couldn't load the requests"); setRows(r => r ?? []); return }
    const list = (data ?? []) as ProductRequest[]
    const [{ data: stats }, votes] = await Promise.all([
      db.from('request_stats').select('*').in('request_id', list.map(r => r.id)),
      userId ? db.from('product_request_votes').select('request_id').eq('user_id', userId) : null,
    ])
    const counts = new Map(((stats ?? []) as { request_id: string; vote_count: number }[]).map(s => [s.request_id, s.vote_count]))
    const mine = new Set(((votes?.data ?? []) as { request_id: string }[]).map(v => v.request_id))
    setRows(list.map(r => ({ ...r, votes: counts.get(r.id) ?? 0, mine: mine.has(r.id) })).sort((a, b) => b.votes - a.votes))
  }, [userId])

  useEffect(() => { void load() }, [load])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    setProblem('')
    try {
      const saved = await requestProduct({ ...form, image_url: form.image_url || null })
      toast.success(saved.pool_id ? "There's already a pool for that. Look for it below." : saved.already ? 'Somebody already asked for that, so we added your vote.' : "Added. We'll tell you if a pool opens.")
      setForm(EMPTY)
      await load()
    } catch (err: unknown) {
      setProblem(err instanceof Error ? err.message : 'Could not add your request')
    } finally {
      setSending(false)
    }
  }

  async function vote(row: Row) {
    // Shown straight away, and put back if saving fails.
    const show = (mine: boolean) => setRows(rs => rs?.map(r => r.id === row.id ? { ...r, mine, votes: row.votes + Number(mine) - Number(row.mine) } : r) ?? null)
    show(!row.mine)
    const { error } = row.mine
      ? await db.from('product_request_votes').delete().eq('request_id', row.id).eq('user_id', userId!)
      : await db.from('product_request_votes').insert({ request_id: row.id })
    if (error) { show(row.mine); toast.error("Couldn't save your vote") }
  }

  async function remove(row: Row) {
    const { error } = await db.from('product_requests').delete().eq('id', row.id)
    if (error) toast.error('Other people want this too now, so only an admin can remove it.')
    else setRows(rs => rs?.filter(r => r.id !== row.id) ?? null)
  }

  return (
    <div className="mx-auto w-full max-w-[1920px] px-4 pt-[18px] pb-8 lg:grid lg:grid-cols-[minmax(320px,440px)_minmax(0,1fr)] lg:items-start lg:gap-12 lg:px-7 lg:pt-8">
      <div className="lg:sticky lg:top-[106px]">
      <PageTitle>Requests</PageTitle>
      <p className="mt-3 mb-6 text-[17px] text-muted-foreground">Seen something that only sells in bulk? Paste its link. The most wanted ones are the first to get a pool.</p>

      {profile ? (
        <form onSubmit={send} className="mb-8">
          <PasteLink id="request-link" value={form.link} onChange={link => setForm(f => ({ ...f, link }))} onRead={p => setForm(f => ({ ...f, link: p.link, title: p.title || f.title, image_url: p.image ?? '' }))} />
          {form.link.trim() && (
            <div className="mt-3 flex gap-3 rounded-[26px] bg-muted p-3 animate-slide-up">
              <span className="relative size-24 shrink-0 overflow-hidden rounded-[18px]"><Photo src={form.image_url || null} /></span>
              <div className="min-w-0 flex-1 space-y-2">
                <Input aria-label="What is it?" placeholder="What is it?" required maxLength={120} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} className="bg-background" />
                <Input aria-label="Colour, size or anything else" placeholder="Colour, size or anything else (optional)" maxLength={500} value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} className="bg-background" />
                <FormProblem>{problem}</FormProblem>
                <Button type="submit" disabled={sending || !form.title.trim()}>{sending ? 'Adding…' : 'Request it'}</Button>
              </div>
            </div>
          )}
        </form>
      ) : <Button asChild size="lg" className="mb-8"><Link to="/auth">Sign in to request or vote</Link></Button>}
      </div>

      <div className="min-w-0">

      {!rows ? <div className="space-y-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-24 rounded-[26px]" />)}</div>
        : rows.length === 0 ? <p className="py-12 text-center text-[17px] text-muted-foreground">Nobody has asked for anything yet.</p>
        : (
          <ul className="arrive xl:grid xl:grid-cols-2 xl:gap-x-10 min-[106rem]:grid-cols-3">
            {rows.map(r => (
              <li key={r.id} className="flex items-center gap-3.5 border-t py-3.5">
                <span className="relative size-[72px] shrink-0 overflow-hidden rounded-[18px]"><Photo src={r.image_url} /></span>
                <div className="min-w-0 flex-1">
                  <a href={r.link} target="_blank" rel="noopener noreferrer nofollow" className="line-clamp-2 text-[17px] leading-snug font-medium hover:underline">{r.title}</a>
                  <p className="truncate text-[15px] text-muted-foreground">{r.note || new URL(r.link).hostname.replace(/^www\./, '')}</p>
                  {!r.pool_id && (canPool || r.user_id === userId) && (
                    <p className="flex gap-4 text-[15px]">
                      {canPool && <Link to={`/pools/new?request=${r.id}`} className="min-h-8 content-center font-medium underline underline-offset-2">Start a pool</Link>}
                      {(profile?.role === 'admin' || (r.user_id === userId && r.votes <= 1)) && <button type="button" onClick={() => void remove(r)} className="min-h-8 text-muted-foreground underline underline-offset-2">Remove</button>}
                    </p>
                  )}
                </div>
                {r.pool_id ? <Button asChild><Link to={`/pools/${r.pool_id}`}>See the pool</Link></Button> : (
                  <button
                    type="button" aria-pressed={r.mine} aria-label={`I want this too. ${r.votes} so far`} disabled={!profile} onClick={() => void vote(r)}
                    className={cn('flex min-h-14 min-w-16 shrink-0 flex-col items-center justify-center rounded-[20px] px-3 leading-tight transition-[color,background-color,scale] duration-200 active:scale-95', r.mine ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-accent')}
                  >
                    <span className="text-[19px] font-medium tabular-nums">{r.votes}</span>
                    <span className="text-[13px]">{r.votes === 1 ? 'wants it' : 'want it'}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
