import cors from 'cors'
import express from 'express'
import { createServer } from 'node:http'
import { AccessToken } from 'livekit-server-sdk'
import { Server } from 'socket.io'
import { mountAdmin } from './admin.js'
import { DEFAULT_DURATIONS, Game } from './game.js'
import { buildMatchRecord, type Accounts } from './accounts.js'
import { RoomManager, type Room } from './rooms.js'
import { UsageMeter } from './usage.js'

// Allowed origins for the live site. Both the apex and www are listed since
// either can end up being what a browser actually sends as Origin depending
// on DNS/redirect behavior - see game/DECISIONS.md for the 4chits.com/play
// hosting setup.
// EXTRA_ORIGIN is only set on a developer machine for local browser testing (never on Render).
const ALLOWED_ORIGINS = ['https://4chits.com', 'https://www.4chits.com', ...(process.env.EXTRA_ORIGIN ? [process.env.EXTRA_ORIGIN] : [])]

export interface ServerOptions {
  port: number
  accounts: Accounts
}

export function startServer(opts: ServerOptions) {
  const timers: NodeJS.Timeout[] = []

  const app = express()
  app.use(cors({ origin: ALLOWED_ORIGINS }))

  // Render (and anyone else) can hit this to check the server is awake - also
  // useful for the frontend's "waking up the game table" cold-start screen.
  app.get('/health', (_req, res) => {
    res.json({ ok: true })
  })

  // Phase 5 budget safety gate: counts video minutes; pauses NEW rooms at 80% of the free allowance
  // and stops handing out video tokens at 100% (so we never drift into LiveKit's $50/month tier unasked).
  const meter = new UsageMeter({
    file: process.env.USAGE_FILE ?? 'usage-state.json',
    allowanceMinutes: Number(process.env.LIVEKIT_ALLOWANCE_MIN) || undefined,
  })
  timers.push(setInterval(() => meter.accrue(), 30_000))
  mountAdmin(app, meter)

  // Public, harmless: lets the website show "table is full" before anyone tries to create a room.
  app.get('/status', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ open: meter.status().open })
  })

  const httpServer = createServer(app)
  const io = new Server(httpServer, {
    cors: { origin: ALLOWED_ORIGINS },
  })

  const rooms = new RoomManager()

  // Sweep for abandoned rooms every minute (Phase 2 kickoff: 5-minute empty-room cleanup).
  timers.push(setInterval(() => rooms.sweepEmptyRooms(), 60_000))

  // Overridable via env only for integration testing (test-game.mjs); production uses the real values.
  const DURATIONS = {
    rajaRevealMs: Number(process.env.REVEAL_MS_OVERRIDE) || DEFAULT_DURATIONS.rajaRevealMs,
    mantriRevealMs: Number(process.env.REVEAL_MS_OVERRIDE) || DEFAULT_DURATIONS.mantriRevealMs,
    interrogationMs: Number(process.env.INTERROGATION_MS_OVERRIDE) || DEFAULT_DURATIONS.interrogationMs,
    graceMs: Number(process.env.GRACE_MS_OVERRIDE) || DEFAULT_DURATIONS.graceMs,
    resultMs: Number(process.env.RESULT_MS_OVERRIDE) || DEFAULT_DURATIONS.resultMs,
  }

  // Saves each finished match once, for the signed-in players in it. Guests are never saved, and
  // matches that ended early because someone left don't count.
  const recorded = new WeakSet<Game>()
  function maybeRecord(room: Room) {
    const game = room.game
    if (!game || game.phase !== 'match_over' || game.endedEarly || recorded.has(game)) return
    recorded.add(game)
    const record = buildMatchRecord(room, game)
    if (!record.players.some((p) => p.userId)) return
    opts.accounts.recordMatch(record).catch((e) => console.error('Could not save match', e))
  }

  /** Sends each connected player their OWN private view of the game (hidden roles stay hidden). */
  function broadcastGame(room: Room) {
    const game = room.game
    if (!game) return
    maybeRecord(room)
    for (const p of room.players.values()) {
      if (p.connected && p.socketId) io.to(p.socketId).emit('game_state', game.viewFor(p.id))
    }
  }

  interface JoinedInfo {
    code: string
    playerId: string
  }

  io.on('connection', (socket) => {
    // Tracks which room/player this socket is currently seated as, so
    // disconnect handling knows who to act on without trusting client input.
    let joined: JoinedInfo | null = null

    socket.on('create_room', async (payload: { name?: string; rounds?: number; accessToken?: string }, ack: (res: unknown) => void) => {
      if (!meter.status().open) {
        return ack({ ok: false, busy: true, error: 'The table is full for now — we’ve reached this month’s free limit. Please try again soon!' })
      }
      let name = String(payload?.name ?? '').trim().slice(0, 20)
      const rounds = [5, 10, 20].includes(payload?.rounds as number) ? (payload!.rounds as number) : 10
      let userId: string | undefined
      if (payload?.accessToken) {
        const user = await opts.accounts.verify(String(payload.accessToken))
        if (!user) return ack({ ok: false, error: 'Your sign-in expired. Please sign in again, or play as a guest.' })
        name = user.name // signed-in players always use their profile name
        userId = user.id
      }
      if (!name) return ack({ ok: false, error: 'Enter a display name first.' })

      const { room, player, snapshot } = rooms.createRoom(name, rounds)
      player.userId = userId
      socket.join(room.code)
      player.socketId = socket.id
      joined = { code: room.code, playerId: player.id }
      ack({ ok: true, snapshot, playerId: player.id, token: player.token })
    })

    socket.on('join_room', async (payload: { code?: string; name?: string; accessToken?: string }, ack: (res: unknown) => void) => {
      const code = String(payload?.code ?? '').trim().toUpperCase()
      let name = String(payload?.name ?? '').trim().slice(0, 20)
      let userId: string | undefined
      if (payload?.accessToken) {
        const user = await opts.accounts.verify(String(payload.accessToken))
        if (!user) return ack({ ok: false, error: 'Your sign-in expired. Please sign in again, or play as a guest.' })
        name = user.name
        userId = user.id
      }
      if (!name) return ack({ ok: false, error: 'Enter a display name first.' })
      if (!code) return ack({ ok: false, error: 'Enter a room code.' })
      // One account can't hold two seats in a room (stops farming points against yourself).
      if (userId && [...(rooms.getRoom(code)?.players.values() ?? [])].some((p) => p.userId === userId)) {
        return ack({ ok: false, error: 'You’re already in this room on another device or tab.' })
      }

      const result = rooms.joinRoom(code, name)
      if (!result.ok) return ack(result)
      result.player.userId = userId

      socket.join(result.room.code)
      result.player.socketId = socket.id
      joined = { code: result.room.code, playerId: result.player.id }
      socket.to(result.room.code).emit('room_update', result.snapshot)
      ack({ ok: true, snapshot: result.snapshot, playerId: result.player.id, token: result.player.token })
    })

    socket.on(
      'rejoin_room',
      (payload: { code?: string; playerId?: string; token?: string }, ack: (res: unknown) => void) => {
        const code = String(payload?.code ?? '').trim().toUpperCase()
        const playerId = String(payload?.playerId ?? '')
        const token = String(payload?.token ?? '')
        const result = rooms.rejoinRoom(code, playerId, token)
        if (!result.ok) return ack(result)

        socket.join(result.room.code)
        result.player.socketId = socket.id
        joined = { code: result.room.code, playerId: result.player.id }
        io.to(result.room.code).emit('room_update', result.snapshot)
        ack({ ok: true, snapshot: result.snapshot, playerId: result.player.id, token: result.player.token })
        const game = result.room.game
        if (game) {
          // Everyone back? Unfreeze the clock. Then give this player their private view.
          if ([...result.room.players.values()].every((p) => p.connected)) game.resume()
          socket.emit('game_state', game.viewFor(result.player.id))
        }
      },
    )

    socket.on('start_game', (payload: { code?: string }, ack: (res: unknown) => void) => {
      if (!joined) return ack({ ok: false, error: 'You’re not in a room.' })
      const code = String(payload?.code ?? '').trim().toUpperCase()
      if (code !== joined.code) return ack({ ok: false, error: 'Room mismatch.' })

      const result = rooms.startGame(code, joined.playerId)
      if (!result.ok) return ack(result)

      const room = rooms.getRoom(code)!
      room.game = new Game([...room.players.keys()], room.rounds, () => broadcastGame(room), DURATIONS)

      io.to(code).emit('room_update', result.snapshot)
      io.to(code).emit('game_started')
      broadcastGame(room)
      ack({ ok: true })
    })

    // Phase 3 video: hands a seated player a short-lived LiveKit token for THEIR room only.
    // The API secret stays on the server (Render env vars) - it is never sent to a browser.
    socket.on('get_video_token', async (_payload: unknown, ack: (res: unknown) => void) => {
      if (!joined) return ack({ ok: false, error: 'You’re not in a room.' })
      const url = process.env.LIVEKIT_URL
      const apiKey = process.env.LIVEKIT_API_KEY
      const apiSecret = process.env.LIVEKIT_API_SECRET
      if (!url || !apiKey || !apiSecret) return ack({ ok: false, error: 'video-not-configured' })
      if (!meter.status().videoAllowed) return ack({ ok: false, error: 'video-limit' })
      const room = rooms.getRoom(joined.code)
      const player = room?.players.get(joined.playerId)
      if (!room || !player) return ack({ ok: false, error: 'You’re not in a room.' })
      try {
        const at = new AccessToken(apiKey, apiSecret, { identity: player.id, name: player.name, ttl: '2h' })
        at.addGrant({ roomJoin: true, room: `4chits-${room.code}`, canPublish: true, canSubscribe: true })
        const token = await at.toJwt()
        meter.startVideo(socket.id)
        ack({ ok: true, url, token })
      } catch {
        ack({ ok: false, error: 'Could not start video.' })
      }
    })

    socket.on('video_left', () => meter.endVideo(socket.id))

    // After a finished match the host can start a fresh one with the same 4 players (same rounds setting).
    socket.on('play_again', (_payload: unknown, ack: (res: unknown) => void) => {
      if (!joined) return ack({ ok: false, error: 'You’re not in a room.' })
      const room = rooms.getRoom(joined.code)
      const me = room?.players.get(joined.playerId)
      if (!room || !me?.isHost) return ack({ ok: false, error: 'Only the host can start another match.' })
      const old = room.game
      if (!old || old.phase !== 'match_over' || old.endedEarly) return ack({ ok: false, error: 'Can’t start another match right now.' })
      if (![...room.players.values()].every((p) => p.connected)) return ack({ ok: false, error: 'Waiting for everyone to be connected.' })
      old.destroy()
      room.game = new Game([...room.players.keys()], room.rounds, () => broadcastGame(room), DURATIONS)
      broadcastGame(room)
      ack({ ok: true })
    })

    // Phase 3: the three things a player can do in a round.
    socket.on(
      'game_action',
      (payload: { type?: string; targetId?: string }, ack: (res: unknown) => void) => {
        if (!joined) return ack({ ok: false, error: 'You’re not in a room.' })
        const game = rooms.getRoom(joined.code)?.game
        if (!game) return ack({ ok: false, error: 'No game is running.' })
        const pid = joined.playerId
        if (payload?.type === 'reveal_raja') return ack(game.revealRaja(pid))
        if (payload?.type === 'reveal_mantri') return ack(game.revealMantri(pid))
        if (payload?.type === 'accuse') return ack(game.accuse(pid, String(payload.targetId ?? '')))
        ack({ ok: false, error: 'Unknown action.' })
      },
    )

    socket.on('leave_room', () => {
      if (!joined) return
      const { code, playerId } = joined
      const result = rooms.removePlayer(code, playerId)
      if (result.snapshot?.status === 'playing') broadcastGame(rooms.getRoom(code)!)
      socket.leave(code)
      joined = null
      if (result.roomClosed) {
        socket.to(code).emit('room_closed')
      } else if (result.snapshot) {
        io.to(code).emit('room_update', result.snapshot)
      }
    })

    socket.on('disconnect', () => {
      meter.endVideo(socket.id)
      if (!joined) return
      const { code, playerId } = joined
      // Freeze the game clock while anyone is missing; their 60s grace period still applies.
      rooms.getRoom(code)?.game?.pause()
      rooms.handleDisconnect(code, playerId, (result) => {
        if (result.roomClosed) {
          io.to(code).emit('room_closed')
        } else if (result.snapshot) {
          io.to(code).emit('room_update', result.snapshot)
        }
      })
      // Let everyone else know this player is (maybe temporarily) disconnected,
      // without waiting for the grace period to resolve.
      const snapshot = rooms.snapshotOf(code)
      if (snapshot) socket.to(code).emit('room_update', snapshot)
    })
  })

  httpServer.listen(opts.port, () => {
    console.log(`4chits game server listening on port ${opts.port}`)
  })

  return {
    httpServer,
    io,
    close() {
      timers.forEach(clearInterval)
      void io.close()
    },
  }
}
