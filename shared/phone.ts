/** Any way of writing a Ghanaian number, as +233XXXXXXXXX. Null if it isn't one. */
export function ghanaPhone(raw: string | null | undefined): string | null {
  let digits = (raw ?? '').replace(/\D/g, '')
  if (digits.startsWith('00233')) digits = digits.slice(5)
  else if (digits.startsWith('233')) digits = digits.slice(3)
  digits = digits.replace(/^0/, '')
  return digits.length === 9 ? `+233${digits}` : null
}

/** The number and network code Paystack wants for a MoMo charge. */
export function momoFor(raw: string): { phone: string; provider: 'mtn' | 'vod' | 'atl' } {
  const full = ghanaPhone(raw)
  if (!full) throw new Error('Enter a valid Ghanaian MoMo number')
  const phone = '0' + full.slice(4)
  const prefix = phone.slice(0, 3)
  if (prefix === '020' || prefix === '050') return { phone, provider: 'vod' } // Telecel
  if (['026', '027', '056', '057'].includes(prefix)) return { phone, provider: 'atl' } // AirtelTigo
  return { phone, provider: 'mtn' }
}
