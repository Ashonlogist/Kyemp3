// What an imported item really costs by the time it's in Ghana. The form shows
// this sum and the server repeats it, so the saved price always matches.

import { DbError } from './query.ts'

export const CURRENCIES = ['USD', 'CNY', 'GHS'] as const
export type Currency = typeof CURRENCIES[number]

export interface Costs {
  currency: Currency
  /** The supplier's price for one. */
  unit_price: number
  /** Cedis for one unit of `currency`. */
  rate: number
  units: number
  /** These two are for the whole order. */
  freight_ghs: number
  other_ghs: number
  /** On goods and freight together, which is what customs charges on. */
  duty_percent: number
  margin_percent: number
}

export interface Landed { goods: number; freight: number; duty: number; other: number; margin: number; each: number }

/** Every part per unit in GHS. `each` is what one costs the buyer, rounded up to 10 pesewas. */
export function landed(c: Costs): Landed {
  const goods = c.unit_price * (c.currency === 'GHS' ? 1 : c.rate)
  const freight = c.freight_ghs / c.units
  const other = c.other_ghs / c.units
  const duty = (goods + freight) * c.duty_percent / 100
  const margin = (goods + freight + duty + other) * c.margin_percent / 100
  // The tiny subtraction stops 12.30 becoming 12.40 over a rounding crumb.
  const each = Math.ceil((goods + freight + duty + other + margin) * 10 - 1e-6) / 10
  return { goods, freight, duty, other, margin, each }
}

export function tidyCosts(raw: unknown): Costs {
  const c = (raw ?? {}) as Record<string, unknown>
  const n = (key: string, what: string, min: number, max: number) => {
    const v = c[key]
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new DbError(`Check the ${what}`)
    return v
  }
  if (!CURRENCIES.includes(c.currency as Currency)) throw new DbError('Choose the currency of the supplier price')
  const units = n('units', 'number of units', 1, 1_000_000)
  if (!Number.isInteger(units)) throw new DbError('Check the number of units')
  return {
    currency: c.currency as Currency,
    unit_price: n('unit_price', 'supplier price', 0.0001, 10_000_000),
    rate: c.currency === 'GHS' ? 1 : n('rate', 'exchange rate', 0.0001, 100_000),
    units,
    freight_ghs: n('freight_ghs', 'freight', 0, 100_000_000),
    other_ghs: n('other_ghs', 'other costs', 0, 100_000_000),
    duty_percent: n('duty_percent', 'duty', 0, 500),
    margin_percent: n('margin_percent', 'margin', 0, 500),
  }
}
