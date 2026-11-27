import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { UsageMeter } from './usage.js'

function clock(start = '2026-11-10T00:00:00Z') {
  let t = new Date(start).getTime()
  return { now: () => new Date(t), advanceMin: (m: number) => (t += m * 60_000), set: (iso: string) => (t = new Date(iso).getTime()) }
}

describe('UsageMeter', () => {
  it('starts open with zero usage', () => {
    const m = new UsageMeter({ now: clock().now })
    const s = m.status()
    assert.equal(s.usedMinutes, 0)
    assert.equal(s.open, true)
    assert.equal(s.videoAllowed, true)
    assert.equal(s.pausePointMinutes, 4000) // 80% of 5000
  })

  it('counts participant-minutes: 4 players for 10 minutes = 40', () => {
    const c = clock()
    const m = new UsageMeter({ now: c.now })
    for (const p of ['a', 'b', 'c', 'd']) m.startVideo(p)
    c.advanceMin(10)
    assert.equal(m.status().usedMinutes, 40)
    assert.equal(m.status().activeVideoSessions, 4)
  })

  it('stops counting a player after they leave', () => {
    const c = clock()
    const m = new UsageMeter({ now: c.now })
    m.startVideo('a')
    m.startVideo('b')
    c.advanceMin(5)
    m.endVideo('a')
    c.advanceMin(5)
    assert.equal(m.status().usedMinutes, 15) // a: 5, b: 10
  })

  it('starting the same session twice does not double count', () => {
    const c = clock()
    const m = new UsageMeter({ now: c.now })
    m.startVideo('a')
    m.startVideo('a')
    c.advanceMin(10)
    assert.equal(m.status().usedMinutes, 10)
  })

  it('pauses NEW rooms at 80% but still allows video until the full allowance', () => {
    const m = new UsageMeter({ now: clock().now })
    m.setUsedMinutes(3999)
    assert.equal(m.status().open, true)
    m.setUsedMinutes(4000)
    assert.equal(m.status().open, false)
    assert.equal(m.status().videoAllowed, true)
    m.setUsedMinutes(5000)
    assert.equal(m.status().videoAllowed, false)
  })

  it('a running game can push usage past the pause point and it is noticed', () => {
    const c = clock()
    const m = new UsageMeter({ now: c.now })
    m.setUsedMinutes(3990)
    for (const p of ['a', 'b', 'c', 'd']) m.startVideo(p)
    assert.equal(m.status().open, true)
    c.advanceMin(3) // +12
    assert.equal(m.status().open, false)
  })

  it('resets usage at the start of a new month', () => {
    const c = clock('2026-11-30T23:00:00Z')
    const m = new UsageMeter({ now: c.now })
    m.setUsedMinutes(4500)
    assert.equal(m.status().open, false)
    c.set('2026-12-01T00:01:00Z')
    assert.equal(m.status().usedMinutes, 0)
    assert.equal(m.status().open, true)
  })

  it('owner can raise the allowance, change the pause percent and manually pause', () => {
    const m = new UsageMeter({ now: clock().now })
    m.setUsedMinutes(4500)
    assert.equal(m.status().open, false)
    m.setAllowance(10000) // upgraded plan
    assert.equal(m.status().open, true)
    m.setPausePercent(40)
    assert.equal(m.status().open, false) // 4000 pause point, 4500 used
    m.setPausePercent(80)
    m.setManualPause(true)
    assert.equal(m.status().open, false)
    m.setManualPause(false)
    assert.equal(m.status().open, true)
  })

  it('ignores nonsense settings', () => {
    const m = new UsageMeter({ now: clock().now })
    m.setAllowance(-5)
    m.setPausePercent(0)
    m.setPausePercent(500)
    m.setUsedMinutes(-10)
    const s = m.status()
    assert.equal(s.allowanceMinutes, 5000)
    assert.equal(s.pausePercent, 80)
    assert.equal(s.usedMinutes, 0)
  })
})
