import { createClient } from '@supabase/supabase-js'

export const supabaseUrl =
  (import.meta.env.VITE_SUPABASE_URL as string) || 'https://edehthykkcqcfxgqjjxk.supabase.co'
export const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string) ||
  'sb_publishable_8tDqEigsUvwC_NK8TH0R4w_WL4-t-mc'

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
