import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { setPlayerName } from './playerName'
import { accountsConfigured, supabase, SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase'

export interface Profile {
  id: string
  display_name: string
  avatar_url: string | null
}

export type Provider = 'google' | 'facebook'

interface AuthApi {
  /** False until Supabase is set up AND at least one sign-in provider is switched on: the site then offers guest play only. */
  configured: boolean
  /** Which sign-in buttons to show (only providers that are actually enabled in Supabase). */
  providers: Provider[]
  loading: boolean
  session: Session | null
  profile: Profile | null
  signIn: (provider: Provider) => Promise<string | null>
  signOut: () => Promise<void>
  /** Fresh access token for the game server, or null for guests. */
  getAccessToken: () => Promise<string | null>
  updateName: (name: string) => Promise<string | null>
  deleteAccount: () => Promise<string | null>
}

const AuthContext = createContext<AuthApi | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(accountsConfigured)
  const [providers, setProviders] = useState<Provider[]>([])

  // Ask Supabase which providers are switched on, so we never show a button that can't work yet.
  useEffect(() => {
    if (!accountsConfigured) return
    let cancelled = false
    fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_ANON_KEY } })
      .then((r) => r.json())
      .then((s) => {
        if (cancelled) return
        const on = (['google', 'facebook'] as Provider[]).filter((p) => s?.external?.[p])
        setProviders(on)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const loadProfile = useCallback(async (userId: string, attempt = 0) => {
    if (!supabase) return
    const { data } = await supabase.from('profiles').select('id, display_name, avatar_url').eq('id', userId).maybeSingle()
    if (data) {
      setProfile(data)
      setPlayerName(data.display_name) // the rest of the app reads the name from here
    } else if (attempt < 3) {
      // The profile is created by a database trigger a moment after first sign-in.
      setTimeout(() => void loadProfile(userId, attempt + 1), 800)
    }
  }, [])

  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return
      setSession(data.session)
      if (data.session) void loadProfile(data.session.user.id)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      if (s) void loadProfile(s.user.id)
      else setProfile(null)
    })
    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [loadProfile])

  const api = useMemo<AuthApi>(
    () => ({
      configured: accountsConfigured && providers.length > 0,
      providers,
      loading,
      session,
      profile,
      async signIn(provider) {
        if (!supabase) return 'Sign-in isn’t switched on yet.'
        // Come back to the same page (e.g. an invite link) after signing in.
        const redirectTo = window.location.origin + window.location.pathname + window.location.search
        const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo } })
        return error ? error.message : null
      },
      async signOut() {
        await supabase?.auth.signOut()
        setProfile(null)
      },
      async getAccessToken() {
        if (!supabase) return null
        const { data } = await supabase.auth.getSession()
        return data.session?.access_token ?? null
      },
      async updateName(name) {
        const clean = name.trim()
        if (!supabase || !session) return 'Not signed in.'
        if (clean.length < 1 || clean.length > 20) return 'Name must be 1 to 20 characters.'
        const { error } = await supabase.from('profiles').update({ display_name: clean }).eq('id', session.user.id)
        if (error) return 'Could not save your name. Please try again.'
        setProfile((p) => (p ? { ...p, display_name: clean } : p))
        setPlayerName(clean)
        return null
      },
      async deleteAccount() {
        if (!supabase) return 'Not signed in.'
        const { error } = await supabase.rpc('delete_my_account')
        if (error) return 'Could not delete your account. Please try again.'
        await supabase.auth.signOut()
        setProfile(null)
        return null
      },
    }),
    [loading, session, profile, providers],
  )

  return <AuthContext.Provider value={api}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
