// Integration test (Stage B): sign-in checks + match saving, with a FAKE account service (no Supabase needed).
// Run: npm run build && node test-accounts.mjs
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'

// Short timers; must be set BEFORE the server module is loaded.
Object.assign(process.env, {
  REVEAL_MS_OVERRIDE: '120',
  INTERROGATION_MS_OVERRIDE: '150',
  GRACE_MS_OVERRIDE: '80',
  RESULT_MS_OVERRIDE: '80',
  USAGE_FILE: '',
})
const { startServer } = await import('./dist/server.js')

const saved = []
const fake = {
  enabled: true,
  // tokens look like "ok:<userId>:<profileName>"; anything else is invalid/expired
  async verify(token) {
    const m = /^ok:([^:]+):(.+)$/.exec(token)
    return m ? { id: m[1], name: m[2] } : null
  },
  async recordMatch(r) {
    saved.push(r)
  },
}

const PORT = 3996
const server = startServer({ port: PORT, accounts: fake })
const url = `http://localhost:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ack = (s, ev, p) => new Promise((r) => s.emit(ev, p, r))
const client = () => {
  const s = io(url, { transports: ['websocket'], forceNew: true })
  const c = { s, view: null }
  s.on('game_state', (v) => (c.view = v))
  return c
}
const clients = []
const mk = () => (clients.push(client()), clients.at(-1))

let failed = false
try {
  await sleep(500)

  // --- bad / expired token is refused (not silently treated as a guest) ---
  const bad = mk()
  const r0 = await ack(bad.s, 'create_room', { name: 'X', rounds: 5, accessToken: 'garbage' })
  assert.equal(r0.ok, false)
  assert.match(r0.error, /sign-in expired/i)
  console.log('OK: invalid token refused')

  // --- a match with 2 signed-in players + 2 guests ---
  const [a, b, c, d] = [mk(), mk(), mk(), mk()]
  const created = await ack(a.s, 'create_room', { name: 'ignored-name', rounds: 5, accessToken: 'ok:user-a:Alice' })
  assert.ok(created.ok)
  const code = created.snapshot.code
  assert.equal(created.snapshot.players[0].name, 'Alice', 'signed-in players use their profile name, not the typed one')

  // the same account cannot take a second seat
  const dup = mk()
  const rd = await ack(dup.s, 'join_room', { code, name: 'Alice2', accessToken: 'ok:user-a:Alice' })
  assert.equal(rd.ok, false)
  assert.match(rd.error, /already in this room/i)

  assert.ok((await ack(b.s, 'join_room', { code, name: 'Bob', accessToken: 'ok:user-b:Bobby' })).ok)
  assert.ok((await ack(c.s, 'join_room', { code, name: 'Guest1' })).ok)
  assert.ok((await ack(d.s, 'join_room', { code, name: 'Guest2' })).ok)
  console.log('OK: sign-in names applied, duplicate seat blocked')

  assert.ok((await ack(a.s, 'start_game', { code })).ok)
  for (let i = 0; i < 80 && saved.length === 0; i++) await sleep(250)
  await sleep(200)
  assert.equal(saved.length, 1, 'match saved exactly once')
  const rec = saved[0]
  assert.equal(rec.roomCode, code)
  assert.equal(rec.rounds, 5)
  assert.equal(rec.players.length, 4)
  const byName = Object.fromEntries(rec.players.map((p) => [p.displayName, p]))
  assert.equal(byName.Alice.userId, 'user-a')
  assert.equal(byName.Bobby.userId, 'user-b')
  assert.equal(byName.Guest1.userId, null)
  assert.equal(byName.Guest2.userId, null)
  assert.ok(rec.players.every((p) => Number.isInteger(p.score) && p.score >= 0))
  const top = Math.max(...rec.players.map((p) => p.score))
  const winners = rec.players.filter((p) => p.won)
  assert.ok(winners.length >= 1 && winners.every((p) => p.score === top), 'winners have the top score')
  assert.deepEqual([...rec.players.map((p) => p.seat)].sort(), [0, 1, 2, 3])
  console.log('OK: finished match saved with signed-in ids, guests as null:', rec.players.map((p) => `${p.displayName}=${p.score}${p.won ? '*' : ''}`).join(' '))

  // not saved twice later on
  await sleep(600)
  assert.equal(saved.length, 1)

  // --- a match that ends early (someone leaves) is NOT saved ---
  saved.length = 0
  const [e, f, g, h] = [mk(), mk(), mk(), mk()]
  const room2 = await ack(e.s, 'create_room', { name: 'E', rounds: 5, accessToken: 'ok:user-e:Eve' })
  for (const [x, n] of [[f, 'F'], [g, 'G'], [h, 'H']]) await ack(x.s, 'join_room', { code: room2.snapshot.code, name: n })
  await ack(e.s, 'start_game', { code: room2.snapshot.code })
  h.s.emit('leave_room')
  await sleep(1200)
  assert.equal(saved.length, 0, 'early-ended match not saved')
  console.log('OK: early-ended match not saved')

  // --- an all-guest match is not saved (nothing to attach it to) ---
  const [i1, i2, i3, i4] = [mk(), mk(), mk(), mk()]
  const room3 = await ack(i1.s, 'create_room', { name: 'G1', rounds: 5 })
  for (const [x, n] of [[i2, 'G2'], [i3, 'G3'], [i4, 'G4']]) await ack(x.s, 'join_room', { code: room3.snapshot.code, name: n })
  await ack(i1.s, 'start_game', { code: room3.snapshot.code })
  for (let i = 0; i < 40 && !i1.view?.phase?.startsWith('match_over'); i++) await sleep(250)
  await sleep(300)
  assert.equal(i1.view.phase, 'match_over')
  assert.equal(saved.length, 0, 'all-guest match not saved')
  console.log('OK: all-guest match not saved')

  console.log('ALL ACCOUNT TESTS PASSED')
} catch (err) {
  failed = true
  console.error('FAILED:', err)
} finally {
  for (const c of clients) c.s.disconnect()
  server.close()
  setTimeout(() => process.exit(failed ? 1 : 0), 300)
}
