import { RoundButton } from '@/components/kit'
import { Button } from '@/components/ui/button'
import type { Option, Pick } from '../../shared/options'

/** `choice` starts empty so nobody gets a colour they didn't choose. */
export const blankPick = (options: Option[]): Pick => ({ choice: options.map(() => ''), units: 1 })
export const isPicked = (p: Pick) => p.choice.every(Boolean)

/** Which colour and size, and how many of each. */
export default function PickUnits({ options, picks, onChange, max }: { options: Option[]; picks: Pick[]; onChange: (p: Pick[]) => void; max: number }) {
  const total = picks.reduce((sum, p) => sum + p.units, 0)
  const set = (i: number, patch: Partial<Pick>) => onChange(picks.map((p, j) => j === i ? { ...p, ...patch } : p))
  return (
    <div className="mb-5 space-y-2.5">
      {picks.map((p, i) => (
        <div key={i} className="rounded-[26px] bg-muted p-3">
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
            {options.map((o, c) => (
              <select
                key={o.name} aria-label={o.name} value={p.choice[c]} onChange={e => set(i, { choice: p.choice.map((v, j) => j === c ? e.target.value : v) })}
                className="min-h-11 min-w-0 rounded-full bg-background px-3.5 text-base font-medium"
              >
                <option value="" disabled>{o.name}</option>
                {o.values.map(v => <option key={v}>{v}</option>)}
              </select>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            {picks.length > 1 ? <button type="button" onClick={() => onChange(picks.filter((_, j) => j !== i))} className="min-h-11 px-3.5 text-[15px] underline underline-offset-2">Remove</button> : <span />}
            <span className="flex items-center gap-1.5">
              <RoundButton icon="minus" label="One fewer" tone="card" disabled={p.units <= 1} onClick={() => set(i, { units: p.units - 1 })} />
              <span aria-live="polite" className="min-w-[76px] text-center font-medium">{p.units} {p.units === 1 ? 'unit' : 'units'}</span>
              <RoundButton icon="plus" label="One more" tone="card" disabled={total >= max} onClick={() => set(i, { units: p.units + 1 })} />
            </span>
          </div>
        </div>
      ))}
      <Button type="button" variant="secondary" className="w-full" disabled={total >= max || !picks.every(isPicked)} onClick={() => onChange([...picks, blankPick(options)])}>
        Add a different {options.map(o => o.name.toLowerCase()).join(' or ')}
      </Button>
    </div>
  )
}
