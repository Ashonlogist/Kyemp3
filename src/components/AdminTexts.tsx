import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { siteUrl, textMembers, type SmsHistory, type SmsReach, type SmsSend } from '@/lib/api'
import { cn } from '@/lib/utils'
import { SearchPill } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel,
} from '@/components/ui/alert-dialog'
import type { Pool, Profile } from '@/types'
import { MAX_SEND, sendText, smsParts, type Audience, type SendKind } from '../../shared/sms'

const KINDS: { id: SendKind; label: string; hint: string }[] = [
  { id: 'news', label: 'News', hint: 'Something people need to know, like a delay or a change. Goes to confirmed numbers.' },
  { id: 'promo', label: 'Promotion', hint: 'Offers and new pools. Leaves out anyone who opted out, and tells people how to.' },
  { id: 'confirm', label: 'Confirm reminder', hint: 'Asks people to confirm their number. The words are fixed, because a mistyped number may belong to a stranger.' },
]
const AUDIENCES: Record<Audience, string> = { everyone: 'Everyone', organizers: 'Organizers', pool: 'Members of a pool', people: 'People I pick' }

const LEFT_OUT: [keyof SmsReach['left_out'], (n: number) => string][] = [
  ['unconfirmed', n => `${n} with an unconfirmed number`],
  ['no_number', n => `${n} without a number`],
  ['opted_out', n => `${n} who opted out`],
  ['confirmed', n => `${n} already confirmed`],
  ['reminded', n => `${n} reminded in the last day`],
]
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
const credits = (n: number) => `${n} ${n === 1 ? 'credit' : 'credits'}`
const CARD = 'min-w-0 rounded-[32px] bg-card p-5 lg:p-[26px]'

function outcome(s: SmsSend) {
  const parts = [
    s.waiting && `${s.waiting} waiting`, s.sent && `${s.sent} sent`, s.unsure && `${s.unsure} probably sent`,
    s.failed && `${s.failed} refused`, s.skipped && `${s.skipped} skipped`,
  ].filter(Boolean)
  return parts.join(', ') || 'Nobody left on it'
}

/** Writing a text to members, and what became of earlier ones. */
export default function AdminTexts({ users, pools, to }: { users: Profile[]; pools: Pool[]; to: string | null }) {
  const first = users.find(u => u.id === to)
  const [kind, setKind] = useState<SendKind>(first && !first.phone_verified ? 'confirm' : 'news')
  const [audience, setAudience] = useState<Audience>(first ? 'people' : 'everyone')
  const [poolId, setPoolId] = useState('')
  const [picked, setPicked] = useState<string[]>(first ? [first.id] : [])
  const [search, setSearch] = useState('')
  const [body, setBody] = useState('')
  const [reach, setReach] = useState<SmsReach | null>(null)
  const [problem, setProblem] = useState('')
  const [asking, setAsking] = useState(false)
  const [starting, setStarting] = useState(false)
  const [history, setHistory] = useState<SmsHistory>({ sends: [], failed: [] })
  // Kept until the text goes, so pressing send again can't send it twice.
  const sendId = useRef(crypto.randomUUID())
  const working = useRef(false)

  const text = sendText(kind, body, new URL(siteUrl('/')).host)
  const parts = smsParts(text)
  const target = useMemo(() => ({ kind, audience, pool_id: poolId, user_ids: picked }), [kind, audience, poolId, picked])
  const chosen = audience === 'pool' ? !!poolId : audience === 'people' ? picked.length > 0 : true

  const count = useCallback(async () => {
    setReach(await textMembers<SmsReach>('preview', target))
  }, [target])

  useEffect(() => {
    let stale = false
    setReach(null); setProblem('')
    if (!chosen) return
    const timer = setTimeout(() => {
      textMembers<SmsReach>('preview', target).then(r => { if (!stale) setReach(r) }, err => { if (!stale) setProblem(err instanceof Error ? err.message : "Couldn't count people") })
    }, 200)
    return () => { stale = true; clearTimeout(timer) }
  }, [target, chosen])

  /** Keeps sending until nobody is waiting. If this page closes, the server finishes within 15 minutes. */
  const work = useCallback(async () => {
    if (working.current) return
    working.current = true
    try {
      for (;;) {
        const now = await textMembers<SmsHistory>('history')
        setHistory(now)
        const next = now.sends.find(s => s.waiting > 0)
        if (!next) break
        const after = await textMembers<SmsSend>('continue', { id: next.id })
        // The rest are being sent by another page or the server.
        if (after.waiting === next.waiting) await new Promise(r => setTimeout(r, 5000))
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't load the texts")
    } finally { working.current = false }
  }, [])
  useEffect(() => { void work() }, [work])

  async function start() {
    setStarting(true); setProblem('')
    try {
      await textMembers('start', { ...target, body, id: sendId.current, people: reach!.people })
      sendId.current = crypto.randomUUID()
      setBody(''); setPicked([])
      toast.success('Sending')
      void work().then(() => { if (audience !== 'people') void count().catch(() => {}) })
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "That didn't send")
      await count().catch(() => {})
    } finally { setStarting(false); setAsking(false) }
  }

  const cost = reach ? reach.people * parts : 0
  const short = reach?.balance != null && reach.balance < cost
  const left = reach ? LEFT_OUT.filter(([k]) => reach.left_out[k] > 0).map(([k, say]) => say(reach.left_out[k])) : []
  const q = search.trim().toLowerCase()
  const shown = users.filter(u => !q || [u.display_name, u.email, u.phone].some(v => (v ?? '').toLowerCase().includes(q))).slice(0, 50)

  return (
    <div className="space-y-3.5">
      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <section className={cn(CARD, 'space-y-6')}>
          <fieldset>
            <legend className="mb-2.5 text-[15px] font-medium">What kind of text</legend>
            <div className="flex flex-wrap gap-1.5">
              {KINDS.map(k => (
                <button
                  key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}
                  className={cn('min-h-11 rounded-full px-[18px] text-[15px] font-medium', kind === k.id ? 'bg-primary text-primary-foreground' : 'bg-secondary')}
                >{k.label}</button>
              ))}
            </div>
            <p className="mt-2.5 text-[15px] text-muted-foreground">{KINDS.find(k => k.id === kind)!.hint}</p>
          </fieldset>

          <div>
            <Label htmlFor="text-to" className="mb-2.5 block text-[15px]">Who gets it</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              <Select value={audience} onValueChange={v => setAudience(v as Audience)}>
                <SelectTrigger id="text-to" className="h-12"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(AUDIENCES).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent>
              </Select>
              {audience === 'pool' && (
                <Select value={poolId} onValueChange={setPoolId}>
                  <SelectTrigger aria-label="Pool" className="h-12"><SelectValue placeholder="Choose a pool" /></SelectTrigger>
                  <SelectContent>{pools.map(p => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}</SelectContent>
                </Select>
              )}
            </div>
            {audience === 'pool' && pools.length === 0 && <p className="mt-2.5 text-[15px] text-muted-foreground">No pools are running.</p>}
            {audience === 'people' && (
              <div className="mt-3">
                <SearchPill label="Find people" placeholder="Name, email or phone" value={search} onChange={setSearch} />
                <ul className="mt-2 max-h-72 overflow-y-auto">
                  {shown.map(u => (
                    <li key={u.id}>
                      <label className="flex min-h-14 cursor-pointer items-center gap-3 border-t py-2">
                        <input
                          type="checkbox" className="size-5 shrink-0 accent-primary" checked={picked.includes(u.id)}
                          onChange={e => setPicked(e.target.checked ? [...picked, u.id] : picked.filter(id => id !== u.id))}
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{u.display_name ?? 'No name'}</span>
                          <span className="block truncate text-[15px] text-muted-foreground">{u.phone ? `${u.phone}, ${u.phone_verified ? 'confirmed' : 'not confirmed'}` : 'No number'}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                  {shown.length === 0 && <li className="border-t py-6 text-center text-muted-foreground">Nobody matches that.</li>}
                </ul>
              </div>
            )}
          </div>

          {kind !== 'confirm' && (
            <div>
              <Label htmlFor="text-body" className="mb-2.5 block text-[15px]">Message</Label>
              <Textarea id="text-body" value={body} onChange={e => setBody(e.target.value)} rows={4} placeholder="Orders for this week will be a day late." aria-describedby="text-size" />
              <p id="text-size" className={cn('mt-2 text-[15px]', text.length > MAX_SEND ? 'text-destructive' : 'text-muted-foreground')}>
                {text.length > MAX_SEND ? `${text.length - MAX_SEND} characters too long.` : `${text.length} characters, ${credits(parts)} a person.`} Emoji and accents are left out to keep the cost down.
              </p>
            </div>
          )}
        </section>

        <section className={cn(CARD, 'flex flex-col')}>
          <h2 className="mb-3.5 text-xl font-medium">How it arrives</h2>
          <div className="rounded-[24px] bg-canvas p-4">
            <div className="mb-3 text-center text-[13px] text-muted-foreground">KYEMP3</div>
            <p className="w-fit max-w-[90%] rounded-[20px] rounded-bl-md bg-secondary px-4 py-3 text-[15px] wrap-anywhere">{text || 'Your message shows here.'}</p>
          </div>
          <div className="mt-5 text-[15px]" aria-live="polite">
            {reach ? <>
              <p className="text-[17px] font-medium">{people(reach.people)} for {credits(cost)}</p>
              {left.length > 0 && <p className="mt-1 text-muted-foreground">Left out: {left.join(', ')}.</p>}
              <p className={cn('mt-1', short ? 'text-destructive' : 'text-muted-foreground')}>
                {reach.balance == null ? "Kebsend didn't say how much credit is left." : `Kebsend has ${credits(reach.balance)} left.${short ? ' Top up first.' : ''}`}
              </p>
            </> : !problem && <p className="text-muted-foreground">{chosen ? 'Counting people…' : audience === 'pool' ? 'Choose a pool.' : 'Pick who to text.'}</p>}
            {problem && <p role="alert" className="mt-1 text-destructive">{problem}</p>}
          </div>
          <Button size="lg" className="mt-5 w-full lg:mt-auto" disabled={!reach?.people || !text || text.length > MAX_SEND || short || starting} onClick={() => setAsking(true)}>
            Send to {people(reach?.people ?? 0)}
          </Button>
        </section>
      </div>

      <section className={CARD}>
        <h2 className="mb-3.5 text-xl font-medium">Sent before</h2>
        {history.sends.length === 0 ? <p className="py-12 text-center text-muted-foreground">Texts you send show up here.</p> : (
          <ul>
            {history.sends.map(s => {
              const refused = history.failed.filter(f => f.send_id === s.id)
              return (
                <li key={s.id} className="border-t py-4">
                  <p className="wrap-anywhere">{s.text}</p>
                  <p className="mt-1 text-[15px] text-muted-foreground">
                    {[KINDS.find(k => k.id === s.kind)!.label, s.audience === 'pool' ? s.pool_title ?? 'A deleted pool' : s.audience === 'people' ? 'Picked people' : AUDIENCES[s.audience], format(new Date(s.created_at), 'd MMM, HH:mm'), `by ${s.sent_by_name ?? 'a deleted admin'}`].join(', ')}
                  </p>
                  <p className="mt-1 text-[15px] font-medium" aria-live="polite">{outcome(s)}</p>
                  {refused.length > 0 && (
                    <details className="mt-1 text-[15px]">
                      <summary className="flex min-h-11 cursor-pointer items-center underline underline-offset-4">Who was refused</summary>
                      <ul className="text-muted-foreground">{refused.map((f, i) => <li key={i} className="py-1">{f.name ?? 'No name'}: {f.error}</li>)}</ul>
                    </details>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <AlertDialog open={asking} onOpenChange={open => { if (!starting) setAsking(open) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Text {people(reach?.people ?? 0)} for {credits(cost)}?</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">“{text}” You can't take a text back once it's sent.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={starting}>Go back</AlertDialogCancel>
            <AlertDialogAction disabled={starting || !reach?.people} onClick={e => { e.preventDefault(); void start() }}>{starting ? 'Starting…' : 'Send'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
