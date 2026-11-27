import { createClient } from '@supabase/supabase-js'

// These two values are PUBLIC by design (they ship in every website bundle; the database is protected
// by row-level-security rules in game/supabase/schema.sql). Never put a secret / service_role key here.
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? 'https://ojrnlgiybdsrqlxmlezp.supabase.co'
export const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? 'sb_publishable_szNz12kwvd1LKVippxKzKA_9buZZWxn'

export const accountsConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

export const supabase = accountsConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  : null
