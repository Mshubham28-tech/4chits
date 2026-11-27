// Integration test (Phase 5): the budget safety gate + private admin page.
// Run: npm run build && node test-gate.mjs
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io } from 'socket.io-client'

const PORT = 3997
const dir = mkdtempSync(join(tmpdir(), '4c-gate-'))
const server = spawn('node', ['dist/index.js'], {
  env: { ...process.env, PORT, ADMIN_KEY: 'test-secret', USAGE_FILE: join(dir, 'u.json'), LIVEKIT_ALLOWANCE_MIN: 100 },
  stdio: 'inherit',
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const base = `http://localhost:${PORT}`
const ack = (s, ev, p) => new Promise((r) => s.emit(ev, p, r))
const adminGet = (key) => fetch(`${base}/admin/api/usage`, { headers: { 'x-admin-key': key } })
const adminSet = (key, body) =>
  fetch(`${base}/admin/api/update`, { method: 'POST', headers: { 'x-admin-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const status = async () => (await (await fetch(`${base}/status`)).json()).open

let failed = false
try {
  await sleep(1200)
  assert.equal(await status(), true, 'open at start')

  // Admin is private.
  assert.equal((await fetch(`${base}/admin`)).status, 200, 'admin page served')
  assert.equal((await adminGet('wrong')).status, 401, 'wrong key rejected')
  assert.equal((await fetch(`${base}/admin/api/usage`)).status, 401, 'no key rejected')
  assert.equal((await adminSet('wrong', { manualPause: true })).status, 401)
  assert.equal(await status(), true, 'bad key changed nothing')
  const ok = await (await adminGet('test-secret')).json()
  assert.equal(ok.pausePointMinutes, 80) // 80% of 100
  console.log('OK: admin is key-protected')

  // A room created BEFORE the pause keeps working after it.
  const host = io(base, { transports: ['websocket'], forceNew: true })
  const r1 = await ack(host, 'create_room', { name: 'Host', rounds: 5 })
  assert.ok(r1.ok)

  // Usage hits the pause point -> new rooms blocked, joining an existing room still allowed.
  await adminSet('test-secret', { usedMinutes: 80 })
  assert.equal(await status(), false, 'closed at 80%')
  const other = io(base, { transports: ['websocket'], forceNew: true })
  const blocked = await ack(other, 'create_room', { name: 'Late', rounds: 5 })
  assert.equal(blocked.ok, false)
  assert.equal(blocked.busy, true)
  const joinOk = await ack(other, 'join_room', { code: r1.snapshot.code, name: 'Friend' })
  assert.ok(joinOk.ok, 'existing room can still be joined')
  console.log('OK: new rooms pause at 80%, existing rooms unaffected')

  // Video: no keys on this test server -> 'video-not-configured'; with usage over the allowance -> 'video-limit' is only reachable with keys,
  // so just check the not-configured path stays graceful.
  const tok = await ack(other, 'get_video_token', {})
  assert.equal(tok.ok, false)

  // Owner raises the allowance -> open again. Manual pause works both ways.
  await adminSet('test-secret', { allowanceMinutes: 1000 })
  assert.equal(await status(), true, 'reopens when allowance raised')
  await adminSet('test-secret', { manualPause: true })
  assert.equal(await status(), false, 'manual pause')
  await adminSet('test-secret', { manualPause: false })
  assert.equal(await status(), true, 'manual resume')
  console.log('OK: owner can raise limit and pause/resume')
  console.log('ALL GATE TESTS PASSED')
} catch (e) {
  failed = true
  console.error('FAILED:', e)
} finally {
  server.kill()
  setTimeout(() => process.exit(failed ? 1 : 0), 200)
}
