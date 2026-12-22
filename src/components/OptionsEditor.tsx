import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { RoundButton } from '@/components/kit'
import type { Option } from '../../shared/options'

export interface OptionForm { name: string; values: string }

export const optionsFrom = (rows: OptionForm[]): Option[] => rows
  .filter(r => r.name.trim() || r.values.trim())
  .map(r => ({ name: r.name.trim(), values: r.values.split(',').map(v => v.trim()).filter(Boolean) }))

export default function OptionsEditor({ rows, onChange }: { rows: OptionForm[]; onChange: (rows: OptionForm[]) => void }) {
  const set = (i: number, patch: Partial<OptionForm>) => onChange(rows.map((r, j) => j === i ? { ...r, ...patch } : r))
  const next = ['Colour', 'Size'].find(n => !rows.some(r => r.name.toLowerCase() === n.toLowerCase())) ?? ''
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input aria-label="Kind of choice" placeholder="Colour" value={r.name} onChange={e => set(i, { name: e.target.value })} className="w-28 shrink-0" />
          <Input aria-label={`Choices for ${r.name || 'this'}, with commas between`} placeholder={/size/i.test(r.name) ? 'S, M, L' : 'Black, White, Red'} value={r.values} onChange={e => set(i, { values: e.target.value })} />
          <RoundButton icon="close" label={`Remove ${r.name || 'this choice'}`} onClick={() => onChange(rows.filter((_, j) => j !== i))} />
        </div>
      ))}
      {rows.length < 3 && <Button type="button" variant="secondary" onClick={() => onChange([...rows, { name: next, values: '' }])}>{next ? `Add ${next.toLowerCase()}s` : 'Add another choice'}</Button>}
      {rows.length > 0 && <p className="text-[13px] text-muted-foreground">Put commas between them. Only list what the supplier confirmed they can send.</p>}
    </div>
  )
}
