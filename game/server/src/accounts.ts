import { createClient } from '@supabase/supabase-js'
import type { Game } from './game.js'
import type { Room } from './rooms.js'

// Stage B accounts (DECISIONS.md "Roadmap expansion"): sign-in lives in Supabase (Google/Facebook).
// This server only (1) checks a player's Supabase access token when they create/join a room and
// (2) saves finished matches. Guests have no token and are never saved.

export interface VerifiedUser {
  id: string
  name: string
  avatarUrl?: string
}

export interface MatchRecord {
  roomCode: string
  rounds: number
  suddenDeath: boolean
  players: { seat: number; userId: string | null; displayName: string; score: number; won: boolean }[]
}

export interface Accounts {
  /** False when Supabase isn't configured: everyone plays as a guest. */
  enabled: boolean
  /** Returns the signed-in user for a Supabase access token, or null if invalid/expired. */
  verify(accessToken: string): Promise<VerifiedUser | null>
  recordMatch(record: MatchRecord): Promise<void>
}

export function createNoAccounts(): Accounts {
  return {
    enabled: false,
    verify: async () => null,
    recordMatch: async () => {},
  }
}

export function createSupabaseAccounts(url: string, serviceRoleKey: string): Accounts {
  // The service-role key can do anything in the database: it only ever lives in Render's env vars.
  const db = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })

  return {
    enabled: true,

    async verify(accessToken) {
      const { data, error } = await db.auth.getUser(accessToken)
      if (error || !data.user) return null
      const { data: profile } = await db.from('profiles').select('display_name, avatar_url').eq('id', data.user.id).maybeSingle()
      const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>
      const name = String(profile?.display_name || meta.full_name || meta.name || 'Player')
        .trim()
        .slice(0, 20)
      const avatar = (profile?.avatar_url ?? meta.avatar_url ?? meta.picture) as string | undefined
      return { id: data.user.id, name: name || 'Player', avatarUrl: avatar }
    },

    async recordMatch(m) {
      const { data, error } = await db
        .from('matches')
        .insert({ room_code: m.roomCode, rounds: m.rounds, sudden_death: m.suddenDeath })
        .select('id')
        .single()
      if (error) throw error
      const rows = m.players.map((p) => ({
        match_id: data.id,
        seat: p.seat,
        user_id: p.userId,
        display_name: p.displayName,
        score: p.score,
        won: p.won,
      }))
      const res = await db.from('match_players').insert(rows)
      if (res.error) throw res.error
    },
  }
}

/** Turns a finished game into the rows we save. Pure, so it is unit-tested. */
export function buildMatchRecord(room: Pick<Room, 'code' | 'rounds' | 'players'>, game: Game): MatchRecord {
  return {
    roomCode: room.code,
    rounds: room.rounds,
    suddenDeath: game.suddenDeath,
    players: game.playerIds.map((id, seat) => {
      const p = room.players.get(id)
      return {
        seat,
        userId: p?.userId ?? null,
        displayName: p?.name ?? 'Player',
        score: game.totals[id] ?? 0,
        won: game.winnerIds?.includes(id) ?? false,
      }
    }),
  }
}
