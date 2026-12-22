// Colours, sizes and the like. A pool lists what there is, and each order says
// which ones it wants.

import { DbError } from './query.ts'

export interface Option { name: string; values: string[] }
/** `choice` has one value per option, in the pool's order. */
export interface Pick { choice: string[]; units: number }

const text = (v: unknown, max: number) => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : ''
const repeats = (list: string[]) => new Set(list.map(v => v.toLowerCase())).size !== list.length

export function tidyOptions(raw: unknown): Option[] | null {
  if (raw == null) return null
  if (!Array.isArray(raw)) throw new DbError('Check the choices')
  if (raw.length > 3) throw new DbError('A pool can have up to 3 kinds of choice')
  const options = raw.map(o => {
    const name = text(o?.name, 30)
    const values = (Array.isArray(o?.values) ? o.values as unknown[] : []).map(v => text(v, 40)).filter(Boolean)
    if (!name) throw new DbError('Give each choice a name, like Colour')
    if (values.length < 2) throw new DbError(`Give at least two choices for ${name}`)
    if (values.length > 30) throw new DbError(`That's too many choices for ${name}`)
    if (repeats(values)) throw new DbError(`${name} has the same choice twice`)
    return { name, values }
  })
  if (repeats(options.map(o => o.name))) throw new DbError('Two choices have the same name')
  return options.length ? options : null
}

/** Checks what a buyer picked against the pool, and that it adds up to `units`. */
export function tidyPicks(options: Option[] | null | undefined, raw: unknown, units: number): Pick[] | null {
  if (!options?.length) return null
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 100) throw new DbError(`Choose a ${options.map(o => o.name.toLowerCase()).join(' and ')}`)
  const merged = new Map<string, Pick>()
  for (const p of raw) {
    const choice = options.map((o, i) => {
      const value = p?.choice?.[i]
      if (!o.values.includes(value)) throw new DbError(`Choose a ${o.name.toLowerCase()}`)
      return value as string
    })
    if (!Number.isInteger(p.units) || p.units < 1) throw new DbError('Choose a whole number of units')
    const key = JSON.stringify(choice)
    merged.set(key, { choice, units: (merged.get(key)?.units ?? 0) + p.units })
  }
  const picks = [...merged.values()]
  if (picks.reduce((sum, p) => sum + p.units, 0) !== units) throw new DbError("Your choices don't add up to the number of units")
  return picks
}

export const pickLabel = (p: Pick) => p.choice.join(' / ')
export const picksText = (picks: Pick[] | null | undefined) => (picks ?? []).map(p => `${p.units} × ${pickLabel(p)}`).join(', ')
