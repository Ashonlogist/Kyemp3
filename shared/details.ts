// What buyers want to know about a product: size, material, power and so on,
// and pictures besides the main one.

import { DbError } from './query.ts'

export interface Detail { name: string; value: string }
export const MAX_DETAILS = 25
export const MAX_IMAGES = 8

const text = (v: unknown, max: number) => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : ''
export const isPicture = (v: unknown): v is string => typeof v === 'string' && v.length <= 500 && /^(https:\/\/[^\s"'<>]+|\/api\/files\/[^\s"'<>]+)$/.test(v)

export function tidyDetails(raw: unknown): Detail[] | null {
  if (raw == null) return null
  if (!Array.isArray(raw)) throw new DbError('Check the product details')
  if (raw.length > MAX_DETAILS) throw new DbError(`List up to ${MAX_DETAILS} product details`)
  const details = raw.map(d => ({ name: text(d?.name, 60), value: text(d?.value, 300) }))
  if (details.some(d => !d.name || !d.value)) throw new DbError('Write each product detail like "Material: Steel"')
  return details.length ? details : null
}

export function tidyImages(raw: unknown): string[] | null {
  if (raw == null) return null
  if (!Array.isArray(raw) || !raw.every(isPicture)) throw new DbError("One of the photos can't be used")
  const images = [...new Set(raw)]
  if (images.length > MAX_IMAGES) throw new DbError(`Add up to ${MAX_IMAGES} more photos`)
  return images.length ? images : null
}

/** One detail a line, as "Material: Steel". */
export const detailsText = (details: Detail[] | null | undefined) => (details ?? []).map(d => `${d.name}: ${d.value}`).join('\n')
export const detailsFrom = (typed: string): Detail[] => typed.split('\n').filter(l => l.trim()).map(line => {
  const at = line.indexOf(':')
  return at < 0 ? { name: line, value: '' } : { name: line.slice(0, at), value: line.slice(at + 1) }
})
