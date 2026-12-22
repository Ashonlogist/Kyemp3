import { useEffect, useState } from 'react'
import { auth } from '@/lib/db'
import type { Profile } from '@/types'

export type ContactKind = 'phone' | 'email'
type Options = Awaited<ReturnType<typeof auth.options>>

/** What this person still has to confirm, out of what we're able to. */
export function unconfirmed(profile: Profile, options: Options): ContactKind[] {
  const left: ContactKind[] = []
  if (options.codes && profile.phone && !profile.phone_verified) left.push('phone')
  if (options.emails && profile.email && !profile.email_verified) left.push('email')
  return left
}

/** The same, or null until we know. */
export function useUnconfirmed(profile: Profile | null): ContactKind[] | null {
  const [options, setOptions] = useState<Options | null>(null)
  useEffect(() => { void auth.options().then(setOptions) }, [])
  return profile && options ? unconfirmed(profile, options) : null
}
