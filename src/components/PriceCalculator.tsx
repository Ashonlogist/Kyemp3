import type { ReactNode } from 'react'
import { ghs, feesOn, paidFor } from '@/lib/pools'
import type { LinkedProduct } from '@/lib/api'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CURRENCIES, landed, type Costs, type Currency } from '../../shared/landed'

/** The boxes as typed. `units` lives in the pool form, since it's also the minimum order. */
export interface CostForm { currency: Currency; unit_price: string; rate: string; freight_ghs: string; other_ghs: string; duty_percent: string; margin_percent: string }
export const NO_COSTS: CostForm = { currency: 'USD', unit_price: '', rate: '', freight_ghs: '', other_ghs: '', duty_percent: '', margin_percent: '' }

export function costsFrom(f: CostForm, units: string): Costs | null {
  const n = (v: string) => v.trim() === '' ? 0 : Number(v)
  const c: Costs = {
    currency: f.currency, unit_price: n(f.unit_price), rate: f.currency === 'GHS' ? 1 : n(f.rate), units: n(units),
    freight_ghs: n(f.freight_ghs), other_ghs: n(f.other_ghs), duty_percent: n(f.duty_percent), margin_percent: n(f.margin_percent),
  }
  const ok = c.unit_price > 0 && c.rate > 0 && Number.isInteger(c.units) && c.units > 0 && Object.values(c).every(v => typeof v === 'string' || (Number.isFinite(v) && v >= 0))
  return ok ? c : null
}

export function costFormOf(c: Costs): CostForm {
  const s = (v: number) => v ? String(v) : ''
  return { currency: c.currency, unit_price: s(c.unit_price), rate: c.currency === 'GHS' ? '' : s(c.rate), freight_ghs: s(c.freight_ghs), other_ghs: s(c.other_ghs), duty_percent: s(c.duty_percent), margin_percent: s(c.margin_percent) }
}

/** What the supplier charges each for this many. */
export const tierFor = (tiers: LinkedProduct['tiers'], units: number) => tiers.filter(t => t.from <= units).pop() ?? tiers[0]

/** Every part of the price per unit, ending with what one costs. */
export function CostLines({ costs }: { costs: Costs }) {
  const p = landed(costs)
  const lines = ([['Supplier', p.goods], ['Freight', p.freight], ['Duty and taxes', p.duty], ['Other costs', p.other], ['Your margin', p.margin]] as [string, number][]).filter(([, v]) => v > 0)
  return (
    <dl className="tabular-nums">
      {lines.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-1 text-muted-foreground"><dt>{k}</dt><dd>{ghs(Math.round(v * 100) / 100)}</dd></div>)}
      <div className="mt-1.5 flex justify-between gap-4 border-t pt-2.5 text-[17px] font-medium"><dt>Price for one</dt><dd>{ghs(p.each)}</dd></div>
    </dl>
  )
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-[13px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  )
}

export default function PriceCalculator({ form, onChange, units, tiers }: {
  form: CostForm; onChange: (f: CostForm) => void; units: string; tiers: LinkedProduct['tiers']
}) {
  const costs = costsFrom(form, units)
  const each = costs && landed(costs).each
  const box = (key: Exclude<keyof CostForm, 'currency'>, required = false) => (
    <Input id={`cost-${key}`} type="number" inputMode="decimal" min="0" step="any" placeholder={required ? '0.00' : '0'} required={required} value={form[key]} onChange={e => onChange({ ...form, [key]: e.target.value })} />
  )
  const missing = [form.freight_ghs.trim() === '' && 'freight', form.duty_percent.trim() === '' && 'duty'].filter(Boolean).join(' and ')

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="cost-unit_price" label="Supplier's price for one *" hint={tiers.length > 1 ? tiers.map(t => `${t.price} from ${t.from.toLocaleString('en-US')}`).join(', ') + ' units' : undefined}>
          <div className="flex gap-2">
            <select aria-label="Currency" value={form.currency} onChange={e => onChange({ ...form, currency: e.target.value as Currency })} className="h-12 rounded-md border border-input bg-background px-2.5 text-base">
              {CURRENCIES.map(c => <option key={c}>{c}</option>)}
            </select>
            <div className="min-w-0 flex-1">{box('unit_price', true)}</div>
          </div>
        </Field>
        {form.currency !== 'GHS' && (
          <Field id="cost-rate" label={`Cedis for 1 ${form.currency} *`} hint="What you'd really pay your bank or agent, not the rate on Google.">{box('rate', true)}</Field>
        )}
        <Field id="cost-freight_ghs" label="Freight, whole order (GHS)" hint="From your freight agent, for all the units together.">{box('freight_ghs')}</Field>
        <Field id="cost-duty_percent" label="Duty and taxes (%)" hint="On goods and freight. Leave at 0 if your agent's price includes it.">{box('duty_percent')}</Field>
        <Field id="cost-other_ghs" label="Other costs, whole order (GHS)" hint="Samples, agent fees, getting it from the port.">{box('other_ghs')}</Field>
        <Field id="cost-margin_percent" label="Your margin (%)" hint="Covers your work, and changes in the exchange rate.">{box('margin_percent')}</Field>
      </div>

      <div className="rounded-[24px] bg-muted p-5" aria-live="polite">
        {costs && each ? (
          <>
            <CostLines costs={costs} />
            <p className="mt-2 text-[15px] text-muted-foreground">Buyers pay {ghs(paidFor({ amount: each, ...feesOn(each) }))} with fees. All {costs.units.toLocaleString('en-US')} units bring in {ghs(Math.round(each * costs.units * 100) / 100)}.</p>
            {missing && <p className="mt-2 text-[15px] font-medium">There's no {missing} in this price. If it isn't really free, you'd pay it yourself.</p>}
          </>
        ) : <p className="text-muted-foreground">Add the units, the supplier's price{form.currency === 'GHS' ? '' : ' and the exchange rate'} to see the price for one.</p>}
      </div>
    </div>
  )
}
