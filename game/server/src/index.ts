import { createNoAccounts, createSupabaseAccounts } from './accounts.js'
import { startServer } from './server.js'

// Accounts switch on only when Supabase is configured in the environment (Render env vars).
const supabaseUrl = process.env.SUPABASE_URL
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const accounts = supabaseUrl && supabaseKey ? createSupabaseAccounts(supabaseUrl, supabaseKey) : createNoAccounts()
console.log(accounts.enabled ? 'Accounts: Supabase connected' : 'Accounts: off (guests only)')

startServer({ port: process.env.PORT ? Number(process.env.PORT) : 3001, accounts })
