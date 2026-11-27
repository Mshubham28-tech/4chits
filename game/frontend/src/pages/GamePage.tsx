import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import PlayerVideo from '../components/PlayerVideo'
import { AnimatedNumber, ChitCard, Confetti, PhaseBanner, TimerRing } from '../components/motion'
import RulesModal from '../components/RulesModal'
import VideoBar from '../components/VideoBar'
import { useVideoSession, VideoProvider } from '../lib/video'
import { clearRoomIdentity, getRoomIdentity } from '../lib/roomSession'
import { isMuted, playCaught, playFlip, playGasp, playTick, playWin, playWrong, setMuted } from '../lib/sfx'
import {
  playAgain,
  rejoinRoom,
  sendGameAction,
  socket,
  type GameAction,
  type GameView,
  type Role,
  type RoomSnapshot,
} from '../lib/socket'
import './game.css'

const ROLE_LABEL: Record<Role, string> = { raja: 'Raja', mantri: 'Mantri', chor: 'Chor', sipahi: 'Sipahi' }
const ROLE_POINTS: Record<Role, string> = { raja: '1000', mantri: '800 ± 300', sipahi: '500 / 0', chor: '0 / 500' }

function useCountdown(view: GameView | null, offset: number) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(t)
  }, [])
  if (!view) return null
  if (view.paused) return view.remainingMs === null ? null : Math.ceil(view.remainingMs / 1000)
  if (view.deadline === null) return null
  return Math.max(0, Math.ceil((view.deadline - (Date.now() + offset)) / 1000))
}

export default function GamePage() {
  const { roomCode = '' } = useParams<{ roomCode: string }>()
  const navigate = useNavigate()
  const [view, setView] = useState<GameView | null>(null)
  const [room, setRoom] = useState<RoomSnapshot | null>(null)
  const [myId, setMyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const offset = useRef(0) // server clock minus our clock, so countdowns match on every device

  useEffect(() => {
    let cancelled = false
    function onState(v: GameView) {
      offset.current = v.serverNow - Date.now()
      setView(v)
    }
    function onRoom(s: RoomSnapshot) {
      if (s.code === roomCode) setRoom(s)
    }
    function onClosed() {
      clearRoomIdentity(roomCode)
      navigate('/')
    }
    socket.on('game_state', onState)
    socket.on('room_update', onRoom)
    socket.on('room_closed', onClosed)

    let offConnect: (() => void) | null = null
    const identity = getRoomIdentity(roomCode)
    if (!identity) {
      setError('No saved seat for this room in this browser.')
    } else {
      const join = () =>
        rejoinRoom(roomCode, identity.playerId, identity.token).then((r) => {
          if (cancelled) return
          if (!r.ok) return setError(r.error)
          setRoom(r.snapshot)
          setMyId(r.playerId)
        })
      join()
      // After a network drop the socket reconnects as a brand-new connection: take the seat back.
      socket.on('connect', join)
      offConnect = () => socket.off('connect', join)
    }

    return () => {
      cancelled = true
      socket.off('game_state', onState)
      socket.off('room_update', onRoom)
      socket.off('room_closed', onClosed)
      offConnect?.()
    }
  }, [roomCode, navigate])

  const seconds = useCountdown(view, offset.current)
  const video = useVideoSession(myId !== null)
  const [muted, setMutedState] = useState(isMuted())
  const [showRules, setShowRules] = useState(false)
  const [picked, setPicked] = useState<{ round: number; id: string } | null>(null)

  // Sound effects: react to what changed in the game, never to every re-render.
  const phase = view?.phase
  const round = view?.round
  const correct = view?.result?.correct
  useEffect(() => {
    if (!phase) return
    if (phase === 'reveal_mantri' || phase === 'interrogation') playFlip()
    else if (phase === 'accuse_grace') playGasp()
    else if (phase === 'round_result') (correct ? playCaught : playWrong)()
    else if (phase === 'match_over') playWin()
  }, [phase, round, correct])

  const paused = view?.paused
  useEffect(() => {
    if (phase === 'interrogation' && seconds !== null && seconds > 0 && seconds <= 10 && !paused) playTick()
  }, [seconds, phase, paused])

  // Once the match is over, say goodbye to video so we stop using the free-tier minutes.
  const { leave: leaveVideo } = video
  useEffect(() => {
    if (phase !== 'match_over') return
    const t = setTimeout(leaveVideo, 60_000) // long enough to chat and press Play again
    return () => clearTimeout(t)
  }, [phase, leaveVideo])

  async function act(action: GameAction) {
    setBusy(true)
    setError(null)
    const r = await sendGameAction(action)
    setBusy(false)
    if (!r.ok) setError(r.error)
  }

  if (error && !view) {
    return (
      <div className="app-shell">
        <div className="card" style={{ maxWidth: 420, textAlign: 'center' }}>
          <h2>Couldn't open the game</h2>
          <p style={{ color: '#6f6178' }}>{error}</p>
          <button className="btn btn-primary" onClick={() => navigate('/')}>
            Back to home
          </button>
        </div>
      </div>
    )
  }
  if (!view || !room || !myId) {
    return (
      <div className="app-shell">
        <div className="card" style={{ maxWidth: 420, textAlign: 'center' }}>
          <p style={{ color: '#6f6178', margin: 0 }}>Setting up the table…</p>
        </div>
      </div>
    )
  }

  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.name ?? 'Player'
  const connectedOf = (id: string) => room.players.find((p) => p.id === id)?.connected ?? true
  const missing = room.players.filter((p) => !p.connected).map((p) => p.name)
  const me = view.myRole
  const mantriId = view.players.find((p) => p.role === 'mantri')?.id
  const iAmHost = room.players.find((p) => p.id === myId)?.isHost ?? false
  const isResult = phase === 'round_result' || phase === 'match_over'

  let prompt = ''
  if (phase === 'reveal_raja') prompt = me === 'raja' ? 'You are the Raja! Reveal your chit.' : 'Waiting for the Raja to reveal…'
  else if (phase === 'reveal_mantri')
    prompt = me === 'mantri' ? 'The Raja calls you, Mantri! Reveal your chit.' : 'The Raja calls the Mantri…'
  else if (phase === 'interrogation')
    prompt =
      me === 'mantri'
        ? 'Question the two hidden players, then pick the Chor.'
        : me === 'raja'
          ? 'The Mantri is questioning the Sipahi and the Chor.'
          : me === 'sipahi'
            ? 'Prove to the Mantri that you are the Sipahi, not the Chor!'
            : 'Convince the Mantri you are the Sipahi, not the Chor!'
  else if (phase === 'accuse_grace') prompt = me === 'mantri' ? 'Time’s up! Choose now!' : 'Time’s up! The Mantri must choose…'

  return (
    <VideoProvider value={video}>
    <div className="game-wrap">
      <div className="game-top">
        <div className="game-round">
          Round {view.round}
          {view.suddenDeath ? <span className="badge">Sudden death</span> : ` of ${view.totalRounds}`}
        </div>
        <button className="btn btn-ghost" style={{ padding: '6px 14px', fontSize: '0.85rem' }} onClick={() => setShowRules(true)}>
          Rules
        </button>
        <button
          className="btn btn-ghost"
          style={{ padding: '6px 14px', fontSize: '0.85rem' }}
          onClick={() => {
            setMuted(!muted)
            setMutedState(!muted)
          }}
        >
          {muted ? 'Sounds off' : 'Sounds on'}
        </button>
        {seconds !== null && !isResult && (
          <TimerRing
            seconds={seconds}
            fraction={
              view.timerTotalMs
                ? (view.paused ? (view.remainingMs ?? 0) : (view.deadline ?? 0) - (Date.now() + offset.current)) / view.timerTotalMs
                : 0
            }
          />
        )}
      </div>

      <PhaseBanner phase={view.phase} round={view.round} suddenDeath={view.suddenDeath} correct={view.result?.correct} />
      {((phase === 'round_result' && view.result?.correct) || (phase === 'match_over' && !view.endedEarly)) && (
        <Confetti key={`${view.round}-${phase}`} />
      )}

      <VideoBar />
      {showRules && <RulesModal onClose={() => setShowRules(false)} />}

      {view.paused && (
        <div className="banner warn slide-down">
          Game paused — waiting for {missing.join(', ') || 'a player'} to reconnect (up to 60s).
        </div>
      )}

      <div className={`tiles${phase === 'round_result' && view.result && !view.result.correct ? ' shake' : ''}`}>
        {view.players.map((p, idx) => {
          const accused = view.result?.accusedId === p.id && isResult
          const gain = view.result?.roundScores[p.id]
          return (
            <div
              key={p.id}
              className={`tile${p.id === myId ? ' me' : ''}${accused ? ' accused' : ''}${
                picked?.round === view.round && picked.id === p.id && (phase === 'interrogation' || phase === 'accuse_grace') ? ' picked' : ''
              }`}
            >
              {phase === 'round_result' && gain !== undefined && (
                <span key={view.round} className={`float-gain${gain < 0 ? ' neg' : ''}`}>
                  +{gain}
                </span>
              )}
              <div className="tile-video">
                <PlayerVideo playerId={p.id} name={nameOf(p.id)} isMe={p.id === myId} />
              </div>
              <div className="tile-info">
                <div className="tile-name">
                  <span>
                    {nameOf(p.id)}
                    {p.id === myId ? ' (you)' : ''}
                  </span>
                  <span className="tile-score">
                    <AnimatedNumber value={p.score} />
                  </span>
                </div>
                {!connectedOf(p.id) && <div className="tile-off">reconnecting…</div>}
                <div key={view.round} className="deal-in" style={{ animationDelay: `${idx * 110}ms` }}>
                  <ChitCard
                    role={p.role}
                    label={p.role ? ROLE_LABEL[p.role] : ''}
                    sub={p.role ? (isResult && gain !== undefined ? `+${gain}` : `${ROLE_POINTS[p.role]} pts`) : ''}
                  />
                </div>
                {view.canAccuse.includes(p.id) && (
                  <button
                    className="btn btn-primary"
                    style={{ padding: '10px 14px' }}
                    disabled={busy || view.paused}
                    onClick={() => {
                      setPicked({ round: view.round, id: p.id })
                      void act({ type: 'accuse', targetId: p.id })
                    }}
                  >
                    Pick {nameOf(p.id)} as the Chor
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="card panel">
        {!isResult && (
          <>
            <p className="myrole">
              You are the <strong>{ROLE_LABEL[me]}</strong>
            </p>
            <p key={prompt} className="fade-up" style={{ fontWeight: 600 }}>
              {prompt}
            </p>
            {phase === 'reveal_raja' && me === 'raja' && (
              <button className="btn btn-primary btn-attn" disabled={busy || view.paused} onClick={() => act({ type: 'reveal_raja' })}>
                Reveal Raja
              </button>
            )}
            {phase === 'reveal_mantri' && me === 'mantri' && (
              <button className="btn btn-primary btn-attn" disabled={busy || view.paused} onClick={() => act({ type: 'reveal_mantri' })}>
                Reveal Mantri
              </button>
            )}
          </>
        )}

        {phase === 'round_result' && view.result && (
          <>
            <h2>{view.result.correct ? 'Chor caught!' : 'Wrong judgement!'}</h2>
            <p>
              {nameOf(mantriId ?? '')} picked {nameOf(view.result.accusedId)} — they were the{' '}
              <strong>{ROLE_LABEL[view.players.find((p) => p.id === view.result!.accusedId)!.role!]}</strong>.
              {view.result.mantriDelta > 0
                ? ` ${nameOf(mantriId ?? '')} earns a +${view.result.mantriDelta} bonus for judging correctly.`
                : ` ${nameOf(mantriId ?? '')} loses ${-view.result.mantriDelta} points for judging wrongly.`}
            </p>
            <p style={{ color: '#6f6178', margin: 0 }}>
              {seconds !== null ? `Next round in ${seconds}s…` : 'Next round starting…'}
            </p>
          </>
        )}

        {phase === 'match_over' && (
          <>
            <h2>{view.endedEarly ? 'Match ended' : 'Match over!'}</h2>
            {view.endedEarly ? (
              <p>{view.endedEarly}</p>
            ) : (
              <p>
                Winner{(view.winnerIds?.length ?? 0) > 1 ? 's' : ''}:{' '}
                <strong>{view.winnerIds?.map(nameOf).join(', ')}</strong>
              </p>
            )}
            <table className="scoreboard">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Score</th>
                </tr>
              </thead>
              <tbody>
                {[...view.players]
                  .sort((a, b) => b.score - a.score)
                  .map((p) => (
                    <tr key={p.id} className={view.winnerIds?.includes(p.id) ? 'winner' : ''}>
                      <td>{nameOf(p.id)}</td>
                      <td>{p.score}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {!view.endedEarly &&
              (iAmHost ? (
                <button
                  className="btn btn-primary"
                  style={{ marginBottom: 12 }}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    setError(null)
                    const r = await playAgain()
                    setBusy(false)
                    if (!r.ok) setError(r.error)
                  }}
                >
                  Play again
                </button>
              ) : (
                <p style={{ color: '#6f6178' }}>Waiting for the host to start another match…</p>
              ))}
            <div>
              <button
                className="btn btn-ghost"
                onClick={() => {
                  clearRoomIdentity(roomCode)
                  navigate('/')
                }}
              >
                Back to home
              </button>
            </div>
          </>
        )}

        {error && (
          <p role="alert" style={{ color: '#b3261e', fontSize: '0.85rem', marginTop: 12, marginBottom: 0 }}>
            {error}
          </p>
        )}
      </div>
    </div>
    </VideoProvider>
  )
}
