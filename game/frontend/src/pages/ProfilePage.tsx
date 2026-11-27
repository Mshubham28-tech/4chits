import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar'
import SignInButtons from '../components/SignInButtons'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import './account.css'

interface Stats {
  total_points: number
  matches: number
  wins: number
  rank: number
}

interface MatchRow {
  id: string
  finished_at: string
  rounds: number
  sudden_death: boolean
  match_players: { seat: number; user_id: string | null; display_name: string; score: number; won: boolean }[]
}

export default function ProfilePage() {
  const auth = useAuth()
  const navigate = useNavigate()
  const userId = auth.session?.user.id
  const [stats, setStats] = useState<Stats | null>(null)
  const [matches, setMatches] = useState<MatchRow[] | null>(null)
  const [name, setName] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (auth.profile) setName(auth.profile.display_name)
  }, [auth.profile])

  useEffect(() => {
    if (!supabase || !userId) return
    let cancelled = false
    supabase
      .from('leaderboard')
      .select('total_points, matches, wins, rank')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data }) => !cancelled && setStats((data as Stats | null) ?? { total_points: 0, matches: 0, wins: 0, rank: 0 }))
    supabase
      .from('matches')
      .select('id, finished_at, rounds, sudden_death, match_players(seat, user_id, display_name, score, won)')
      .order('finished_at', { ascending: false })
      .limit(50)
      .then(({ data }) => !cancelled && setMatches((data ?? []) as MatchRow[]))
    return () => {
      cancelled = true
    }
  }, [userId])

  if (!auth.configured) {
    return (
      <div className="page-wrap">
        <div className="card">
          <h2>Profile</h2>
          <p>Accounts aren’t switched on yet. You can still play as a guest.</p>
        </div>
      </div>
    )
  }
  if (auth.loading) {
    return (
      <div className="page-wrap">
        <div className="card">Loading…</div>
      </div>
    )
  }
  if (!auth.session) {
    return (
      <div className="page-wrap">
        <div className="card" style={{ textAlign: 'center' }}>
          <h2>Sign in to see your profile</h2>
          <p style={{ color: '#6f6178' }}>Your scores and past matches are saved to your account.</p>
          <SignInButtons />
        </div>
      </div>
    )
  }

  async function saveName() {
    setBusy(true)
    setMsg(null)
    const err = await auth.updateName(name)
    setBusy(false)
    setMsg(err ? { ok: false, text: err } : { ok: true, text: 'Name saved.' })
  }

  async function removeAccount() {
    const sure = window.confirm(
      'Delete your account? Your profile and sign-in are removed and you leave the leaderboard. This cannot be undone.',
    )
    if (!sure) return
    setBusy(true)
    const err = await auth.deleteAccount()
    setBusy(false)
    if (err) setMsg({ ok: false, text: err })
    else navigate('/')
  }

  const displayName = auth.profile?.display_name ?? 'Player'

  return (
    <div className="page-wrap">
      <div className="card">
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 16 }}>
          <Avatar url={auth.profile?.avatar_url} name={displayName} size={64} />
          <div>
            <h2 style={{ margin: 0 }}>{displayName}</h2>
            <span style={{ color: '#6f6178', fontSize: '0.85rem' }}>Only your name and photo are visible to others.</span>
          </div>
        </div>

        <div className="stat-grid">
          <div>
            <b>{stats?.rank ? `#${stats.rank}` : '—'}</b>
            <span>Rank</span>
          </div>
          <div>
            <b>{stats?.total_points ?? 0}</b>
            <span>Points</span>
          </div>
          <div>
            <b>{stats?.matches ?? 0}</b>
            <span>Matches</span>
          </div>
          <div>
            <b>{stats?.wins ?? 0}</b>
            <span>Wins</span>
          </div>
        </div>

        <h3>Your display name</h3>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            type="text"
            value={name}
            maxLength={20}
            onChange={(e) => setName(e.target.value)}
            aria-label="Display name"
            style={{ flex: '1 1 180px' }}
          />
          <button className="btn btn-primary" disabled={busy || name.trim() === auth.profile?.display_name} onClick={saveName}>
            Save
          </button>
        </div>
        {msg && (
          <p role="status" style={{ color: msg.ok ? '#1b7a3a' : '#b3261e', fontSize: '0.85rem' }}>
            {msg.text}
          </p>
        )}

        <h3>Past matches</h3>
        {!matches && <p>Loading…</p>}
        {matches && matches.length === 0 && (
          <p>
            No finished matches yet. <Link to="/">Play one!</Link> Your scores are saved automatically after each match.
          </p>
        )}
        {matches?.map((m) => {
          const me = m.match_players.find((p) => p.user_id === userId)
          const ranked = [...m.match_players].sort((a, b) => b.score - a.score)
          return (
            <div key={m.id} className="match-card">
              <div className="match-head">
                <span>
                  {new Date(m.finished_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · {m.rounds} rounds
                  {m.sudden_death ? ' + sudden death' : ''}
                </span>
                <b className={me?.won ? 'won' : ''}>{me?.won ? 'Won' : 'Played'} · {me?.score ?? 0} pts</b>
              </div>
              <div className="match-players">
                {ranked.map((p) => (
                  <span key={p.seat} className={p.user_id === userId ? 'me' : ''}>
                    {p.won ? '🏆 ' : ''}
                    {p.display_name} {p.score}
                  </span>
                ))}
              </div>
            </div>
          )
        })}

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 24 }}>
          <button
            className="btn btn-ghost"
            onClick={async () => {
              await auth.signOut()
              navigate('/')
            }}
          >
            Sign out
          </button>
          <button className="btn btn-ghost" style={{ borderColor: '#b3261e', color: '#b3261e' }} disabled={busy} onClick={removeAccount}>
            Delete my account
          </button>
        </div>
      </div>
    </div>
  )
}
