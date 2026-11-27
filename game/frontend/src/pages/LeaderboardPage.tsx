import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Avatar from '../components/Avatar'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import './account.css'

interface Row {
  user_id: string
  display_name: string
  avatar_url: string | null
  total_points: number
  matches: number
  wins: number
  rank: number
}

const COLS = 'user_id, display_name, avatar_url, total_points, matches, wins, rank'

// Public page: everyone can see names, ranks and points (never emails). Ranked by total points, all time.
export default function LeaderboardPage() {
  const auth = useAuth()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [mine, setMine] = useState<Row | null>(null)
  const [error, setError] = useState<string | null>(null)
  const myId = auth.session?.user.id

  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    supabase
      .from('leaderboard')
      .select(COLS)
      .order('rank', { ascending: true })
      .limit(100)
      .then(({ data, error: err }) => {
        if (cancelled) return
        if (err) setError('Could not load the leaderboard. Please try again.')
        else setRows((data ?? []) as Row[])
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Your own row, if you're signed in but not in the top 100.
  useEffect(() => {
    if (!supabase || !myId || !rows || rows.some((r) => r.user_id === myId)) return
    let cancelled = false
    supabase
      .from('leaderboard')
      .select(COLS)
      .eq('user_id', myId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && data) setMine(data as Row)
      })
    return () => {
      cancelled = true
    }
  }, [myId, rows])

  return (
    <div className="page-wrap">
      <div className="card">
        <h2>Leaderboard</h2>
        <p style={{ color: '#6f6178', marginTop: 0 }}>All-time total points from finished matches, signed-in players only.</p>

        {!auth.configured && <p>The leaderboard isn’t switched on yet.</p>}
        {error && <p role="alert" style={{ color: '#b3261e' }}>{error}</p>}
        {auth.configured && !rows && !error && <p>Loading…</p>}

        {rows && rows.length === 0 && (
          <p>
            No ranked players yet. <Link to="/">Sign in and play a match</Link> to be the first!
          </p>
        )}

        {rows && rows.length > 0 && (
          <table className="lb-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Player</th>
                <th>Matches</th>
                <th>Wins</th>
                <th>Points</th>
              </tr>
            </thead>
            <tbody>
              {[...rows, ...(mine ? [mine] : [])].map((r, i) => (
                <tr key={r.user_id} className={r.user_id === myId ? 'me' : ''} style={mine && i === rows.length ? { borderTop: '2px dashed #8b5fc0' } : undefined}>
                  <td className="rank">{r.rank}</td>
                  <td>
                    <span className="lb-player">
                      <Avatar url={r.avatar_url} name={r.display_name} size={28} />
                      {r.display_name}
                      {r.user_id === myId ? ' (you)' : ''}
                    </span>
                  </td>
                  <td>{r.matches}</td>
                  <td>{r.wins}</td>
                  <td className="pts">{r.total_points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
