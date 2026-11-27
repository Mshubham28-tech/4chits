import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar'
import RulesModal from '../components/RulesModal'
import SignInButtons from '../components/SignInButtons'
import { useAuth } from '../lib/auth'
import { getPlayerName, setPlayerName } from '../lib/playerName'
import { SERVER_URL } from '../lib/socket'
import { useConnectionState } from '../lib/useConnectionState'

export default function HomePage() {
  const auth = useAuth()
  const [guestName, setGuestName] = useState(getPlayerName())
  const navigate = useNavigate()
  const connection = useConnectionState()
  // Budget safety gate: the server says whether it is accepting NEW rooms this month.
  const [tableOpen, setTableOpen] = useState(true)
  const [showRules, setShowRules] = useState(false)

  useEffect(() => {
    if (connection !== 'connected') return
    fetch(`${SERVER_URL}/status`)
      .then((r) => r.json())
      .then((s) => setTableOpen(s.open !== false))
      .catch(() => {})
  }, [connection])

  const signedIn = auth.profile !== null
  const name = signedIn ? auth.profile!.display_name : guestName
  const canProceed = name.trim().length > 0 && connection === 'connected'

  function goTo(path: string) {
    if (!canProceed) return
    setPlayerName(name.trim())
    navigate(path)
  }

  return (
    <div className="app-shell">
      <div className="card" style={{ maxWidth: 420, width: '100%', textAlign: 'center' }}>
        <h1 style={{ fontSize: '1.6rem' }}>4chits: Raja Mantri Chor Sipahi</h1>

        {signedIn ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'center', marginBottom: 16 }}>
            <Avatar url={auth.profile!.avatar_url} name={name} size={44} />
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontWeight: 700 }}>Hi, {name}!</div>
              <Link to="/profile" style={{ fontSize: '0.85rem' }}>
                My profile &amp; match history
              </Link>
            </div>
          </div>
        ) : (
          <>
            <SignInButtons />
            {auth.configured && <p style={{ color: '#6f6178', margin: '0 0 12px' }}>— or play as a guest —</p>}
            {!auth.configured && <p style={{ color: '#6f6178' }}>Enter a display name to create or join a room.</p>}
            <label className="sr-only" htmlFor="displayName">
              Display name
            </label>
            <input
              id="displayName"
              type="text"
              placeholder="Your name"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              maxLength={20}
              style={{ marginBottom: 16 }}
            />
          </>
        )}

        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={!canProceed || !tableOpen} onClick={() => goTo('/create')}>
            Create a room
          </button>
          <button className="btn btn-ghost" disabled={!canProceed} onClick={() => goTo('/join')}>
            Join a room
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 16 }}>
          <button className="btn btn-ghost" style={{ padding: '8px 18px' }} onClick={() => setShowRules(true)}>
            How to play
          </button>
          {auth.configured && (
            <Link to="/leaderboard" className="btn btn-ghost" style={{ padding: '8px 18px', textDecoration: 'none' }}>
              Leaderboard
            </Link>
          )}
        </div>
        {showRules && <RulesModal onClose={() => setShowRules(false)} />}

        {!tableOpen && (
          <p role="status" style={{ fontSize: '0.9rem', color: '#8a1c14', marginTop: 16, marginBottom: 0 }}>
            The table is full for now — we’ve reached this month’s free limit. You can still join a friend’s room. Please
            try creating one again soon!
          </p>
        )}

        {connection !== 'connected' && (
          <p style={{ fontSize: '0.85rem', color: '#6f6178', marginTop: 16, marginBottom: 0 }}>
            Waking up the game table... this can take up to a minute on the first visit.
          </p>
        )}
      </div>
    </div>
  )
}
