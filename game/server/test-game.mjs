// Integration test (Phase 3): boots the real server with short timers, plays a full
// 5-round match with 4 socket.io clients, checks anti-cheat + pause/rejoin. Run: npm run build && node test-game.mjs
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { io } from 'socket.io-client'

const PORT = 3999
const server = spawn('node', ['dist/index.js'], {
  env: { ...process.env, PORT, REVEAL_MS_OVERRIDE: 400, INTERROGATION_MS_OVERRIDE: 600, GRACE_MS_OVERRIDE: 300, RESULT_MS_OVERRIDE: 200, RECONNECT_GRACE_MS_OVERRIDE: 5000 },
  stdio: 'inherit',
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const url = `http://localhost:${PORT}`
const ack = (s, ev, p) => new Promise((r) => s.emit(ev, p, r))

function client(name) {
  const s = io(url, { transports: ['websocket'], forceNew: true })
  const c = { s, name, view: null, views: [] }
  s.on('game_state', (v) => { c.view = v; c.views.push(v) })
  return c
}

let failed = false
try {
  await sleep(1200)
  const cs = ['Ann', 'Bob', 'Cat', 'Dev'].map(client)
  await sleep(500)
  const created = await ack(cs[0].s, 'create_room', { name: 'Ann', rounds: 5 })
  assert.ok(created.ok)
  const code = created.snapshot.code
  cs[0].id = created.playerId; cs[0].token = created.token
  for (const c of cs.slice(1)) {
    const r = await ack(c.s, 'join_room', { code, name: c.name })
    assert.ok(r.ok); c.id = r.playerId; c.token = r.token
  }
  assert.equal((await ack(cs[1].s, 'start_game', { code })).ok, false, 'non-host cannot start')
  assert.ok((await ack(cs[0].s, 'start_game', { code })).ok)
  await sleep(100)

  // Anti-cheat on the wire: each client sees only its own role at the start.
  for (const c of cs) {
    assert.ok(c.view, 'got game_state')
    assert.equal(c.view.phase, 'reveal_raja')
    const known = c.view.players.filter((p) => p.role)
    assert.equal(known.length, 1)
    assert.equal(known[0].id, c.id)
  }
  const roles = cs.map((c) => c.view.myRole).sort()
  assert.deepEqual(roles, ['chor', 'mantri', 'raja', 'sipahi'])
  console.log('OK: private dealing')

  // Play 5 rounds; round 1 also tests cheating attempts and pause/rejoin.
  let rounds = 0
  const seenRounds = new Set()
  while (!cs.every((c) => c.view?.phase === 'match_over') && rounds < 400) {
    rounds++
    const by = (role) => cs.find((c) => c.view?.myRole === role)
    const v = cs[0].view
    if (v.phase === 'reveal_raja') {
      const bad = cs.find((c) => c.view.myRole !== 'raja')
      assert.equal((await ack(bad.s, 'game_action', { type: 'reveal_raja' })).ok, false)
      await ack(by('raja').s, 'game_action', { type: 'reveal_raja' })
    } else if (v.phase === 'reveal_mantri') {
      await ack(by('mantri').s, 'game_action', { type: 'reveal_mantri' })
    } else if (v.phase === 'interrogation') {
      const man = by('mantri')
      if (!seenRounds.has(v.round)) {
        seenRounds.add(v.round)
        if (v.round === 1) {
          // The Raja's and the Sipahi's judge attempts must fail; then drop Dev and check pause + rejoin.
          assert.equal((await ack(by('raja').s, 'game_action', { type: 'accuse', targetId: by('chor').id })).ok, false)
          assert.equal((await ack(by('sipahi').s, 'game_action', { type: 'accuse', targetId: by('chor').id })).ok, false)
          const victim = cs[3]
          victim.s.disconnect()
          await sleep(200)
          assert.equal(cs[0].view.paused, true, 'others see paused')
          const frozen = cs[0].view.remainingMs
          await sleep(900) // longer than the interrogation timer: must NOT advance
          assert.equal(cs[0].view.phase, 'interrogation')
          assert.ok(frozen > 0)
          victim.s = io(url, { transports: ['websocket'], forceNew: true })
          victim.s.on('game_state', (g) => { victim.view = g })
          await sleep(300)
          const r = await ack(victim.s, 'rejoin_room', { code, playerId: victim.id, token: victim.token })
          assert.ok(r.ok)
          await sleep(200)
          assert.equal(cs[0].view.paused, false, 'resumed after rejoin')
          assert.ok(victim.view, 'rejoined player got private view')
          console.log('OK: pause on disconnect, resume on rejoin')
        }
      }
      // Mantri judges the Chor correctly on odd rounds, blames the Sipahi on even rounds
      const target = by(v.round % 2 ? 'chor' : 'sipahi')
      await ack(man.s, 'game_action', { type: 'accuse', targetId: target.id })
    }
    await sleep(50)
  }
  assert.ok(cs.every((c) => c.view.phase === 'match_over'), 'match reached match_over')
  const f = cs[0].view
  assert.ok(f.round >= 5)
  assert.ok(f.winnerIds && f.winnerIds.length >= 1)
  assert.ok(f.players.every((p) => p.role), 'roles revealed at the end')
  console.log('OK: full match finished. rounds played:', f.round, 'sudden death:', f.suddenDeath, 'scores:', f.players.map((p) => p.score))

  // Play again: only the host, only after a finished match; resets scores and starts a new match.
  assert.equal((await ack(cs[1].s, 'play_again', {})).ok, false, 'non-host cannot restart')
  assert.ok((await ack(cs[0].s, 'play_again', {})).ok, 'host can play again')
  await sleep(150)
  for (const c of cs) {
    assert.equal(c.view.phase, 'reveal_raja')
    assert.equal(c.view.round, 1)
    assert.ok(c.view.players.every((p) => p.score === 0), 'scores reset')
    assert.equal(c.view.players.filter((p) => p.role).length, 1, 'roles private again')
  }
  assert.equal((await ack(cs[0].s, 'play_again', {})).ok, false, 'cannot restart a match in progress')
  console.log('OK: play again')

  // Early end: new room, start, one player leaves for real.
  const a = client('A'), b = client('B'), c = client('C'), d = client('D')
  await sleep(300)
  const cr = await ack(a.s, 'create_room', { name: 'A', rounds: 5 })
  for (const x of [b, c, d]) await ack(x.s, 'join_room', { code: cr.snapshot.code, name: x.name })
  await ack(a.s, 'start_game', { code: cr.snapshot.code })
  d.s.emit('leave_room')
  await sleep(200)
  assert.equal(a.view.phase, 'match_over')
  assert.ok(a.view.endedEarly)
  assert.equal((await ack(a.s, 'play_again', {})).ok, false, 'no rematch after an early end')
  console.log('OK: match ends when a player leaves')
  console.log('ALL GAME INTEGRATION TESTS PASSED')
} catch (e) {
  failed = true
  console.error('FAILED:', e)
} finally {
  server.kill()
  process.exit(failed ? 1 : 0)
}
