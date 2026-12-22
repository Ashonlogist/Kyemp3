import type { TermSection } from './types'
import { PART1 } from './part1'
import { PART2 } from './part2'
import { PART3 } from './part3'

export type { TermSection }

export const TERMS_SECTIONS: TermSection[] = [...PART1, ...PART2, ...PART3]

export const TERMS_META = {
  title: 'Kyemp3 Terms and Conditions',
  version: '1.1',
  lastUpdated: 'December 2026',
  operator: 'Kyemp3 Ltd, [Registered Office Address], Accra, Ghana',
  effectiveDate: 'Effective Date as defined in the Terms',
} as const
