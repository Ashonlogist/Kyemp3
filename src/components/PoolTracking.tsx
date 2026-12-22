import { useState } from 'react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { trackPool } from '@/lib/api'
import type { PoolTrackingStep } from '@/types'
import { Segmented } from '@/components/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { STAGES, stageIndex, type Stage } from '../../shared/tracking'

const reached = (steps: PoolTrackingStep[]) => Math.max(-1, ...steps.map(s => stageIndex(s.stage)))

/** Where the order is. Every buyer sees this on the pool. */
export function TrackingSteps({ steps }: { steps: PoolTrackingStep[] }) {
  const at = reached(steps)
  const expected = steps.find(s => stageIndex(s.stage) === at)?.expected_at
  return (
    <div>
      <h2 className="text-xl font-medium">Where your order is</h2>
      <p className="mt-1 mb-4 text-muted-foreground">{expected ? `Expected in Ghana around ${format(new Date(expected), 'd MMMM')}` : 'We’ll notify you at every step.'}</p>
      <ol>
        {STAGES.map((s, i) => {
          const step = steps.find(x => x.stage === s.key)
          const done = i <= at
          return (
            <li key={s.key} aria-current={i === at ? 'step' : undefined} className="flex gap-4">
              <span aria-hidden="true" className="flex w-[11px] shrink-0 flex-col items-center">
                <span className={cn('mt-1.5 size-[11px] rounded-full', i === at ? 'bg-brand' : done ? 'bg-primary' : 'bg-input')} />
                {i < STAGES.length - 1 && <span className={cn('mt-1.5 w-px flex-1', i < at ? 'bg-primary' : 'bg-input')} />}
              </span>
              <span className={cn('min-w-0 flex-1', i < STAGES.length - 1 && 'pb-5', !done && 'text-muted-foreground')}>
                <span className="flex justify-between gap-3 text-[17px] font-medium tracking-[-0.004em]">
                  {s.title}
                  {step && <time className="shrink-0 text-[15px] font-normal text-muted-foreground" dateTime={step.created_at}>{format(new Date(step.created_at), 'd MMM')}</time>}
                </span>
                {done && <span className="block text-muted-foreground wrap-anywhere">{step?.note || (i === at ? s.body : '')}</span>}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** For the organizer and staff: move the order on, or change the latest note. */
export function TrackingForm({ poolId, steps, onSaved }: { poolId: string; steps: PoolTrackingStep[]; onSaved: () => Promise<void> }) {
  const at = Math.max(0, reached(steps))
  const [stage, setStage] = useState<Stage>(STAGES[Math.min(at + 1, STAGES.length - 1)].key)
  const [note, setNote] = useState('')
  const [expected, setExpected] = useState('')
  const [saving, setSaving] = useState(false)
  const chosen = STAGES[Math.max(at, stageIndex(stage))]
  const same = stageIndex(chosen.key) === at

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await trackPool({ pool_id: poolId, stage: chosen.key, note: note.trim(), expected_at: expected || null })
      toast.success('Saved. Everyone in the pool was told.')
      setNote('')
      await onSaved()
      const next = STAGES[Math.min(stageIndex(chosen.key) + 1, STAGES.length - 1)]
      setStage(next.key)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not save that')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="mt-5 space-y-3 border-t pt-5">
      <h3 className="text-[17px] font-medium">Update where the order is</h3>
      <Segmented<Stage> label="Where the order is" value={chosen.key} onChange={setStage} className="no-scrollbar overflow-x-auto bg-background" options={STAGES.slice(at).map(s => ({ value: s.key, label: s.title }))} />
      <Textarea aria-label="Note for buyers" rows={2} placeholder="Anything buyers should know (optional)" value={note} onChange={e => setNote(e.target.value)} className="bg-background" />
      {chosen.key !== 'ready' && (
        <div className="flex flex-wrap items-center gap-3">
          <Label htmlFor="expected">Expected in Ghana</Label>
          <Input id="expected" type="date" value={expected} onChange={e => setExpected(e.target.value)} className="w-44 bg-background" />
        </div>
      )}
      <Button type="submit" disabled={saving || (same && !note.trim() && !expected)}>{saving ? 'Saving…' : same ? 'Send an update' : `Mark as ${chosen.title.toLowerCase()}`}</Button>
    </form>
  )
}
