import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_DURATIONS, Game, ROLES, scoreRound, shuffle, type Durations, type Role } from './game.js'

const IDS = ['a', 'b', 'c', 'd']
const FAST: Durations = { rajaRevealMs: 30, mantriRevealMs: 30, interrogationMs: 30, graceMs: 30, resultMs: 30 }
const SLOW: Durations = { rajaRevealMs: 60_000, mantriRevealMs: 60_000, interrogationMs: 60_000, graceMs: 60_000, resultMs: 60_000 }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function idWith(g: Game, role: Role) {
  return IDS.find((id) => g.roleOf[id] === role)!
}

/** Gets a game to the interrogation phase (both reveals done). */
function toInterrogation(g: Game) {
  assert.equal(g.revealRaja(idWith(g, 'raja')).ok, true)
  assert.equal(g.revealMantri(idWith(g, 'mantri')).ok, true)
}

function roleMap(): Record<string, Role> {
  return { a: 'raja', b: 'mantri', c: 'chor', d: 'sipahi' }
}

describe('timer total for progress rings', () => {
  it('reports the full length of the current phase timer', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    assert.equal(g.viewFor('a').timerTotalMs, 60_000)
    g.destroy()
    const d = new Game(IDS, 5, () => {})
    assert.equal(d.viewFor('a').timerTotalMs, 8_000) // Raja auto-reveal
    d.revealRaja(IDS.find((id) => d.roleOf[id] === 'raja')!)
    assert.equal(d.viewFor('a').timerTotalMs, 10_000) // Mantri auto-reveal
    d.destroy()
  })
})

describe('owner rule timings', () => {
  it('Raja auto-reveals after 8s, Mantri after 10s, interrogation 90s + 10s grace', () => {
    assert.equal(DEFAULT_DURATIONS.rajaRevealMs, 8_000)
    assert.equal(DEFAULT_DURATIONS.mantriRevealMs, 10_000)
    assert.equal(DEFAULT_DURATIONS.interrogationMs, 90_000)
    assert.equal(DEFAULT_DURATIONS.graceMs, 10_000)
  })
})

describe('scoreRound (Mantri judges)', () => {
  it('correct judgement: Raja 1000, Mantri 800+300, Sipahi 500, Chor 0', () => {
    const r = scoreRound(roleMap(), 'c') // Mantri picked the Chor
    assert.equal(r.correct, true)
    assert.deepEqual(r.scores, { a: 1000, b: 1100, d: 500, c: 0 })
    assert.equal(r.mantriDelta, 300)
  })

  it('wrong judgement: Mantri 800-300, Sipahi 0, Chor 500 (escaped)', () => {
    const r = scoreRound(roleMap(), 'd') // Mantri blamed the Sipahi
    assert.equal(r.correct, false)
    assert.deepEqual(r.scores, { a: 1000, b: 500, d: 0, c: 500 })
    assert.equal(r.mantriDelta, -300)
  })
})

describe('dealing', () => {
  it('gives each of the 4 roles to exactly one player', () => {
    for (let i = 0; i < 50; i++) {
      const g = new Game(IDS, 5, () => {}, SLOW)
      assert.deepEqual(Object.values(g.roleOf).sort(), [...ROLES].sort())
      g.destroy()
    }
  })

  it('shuffle keeps all items and is not always the identity', () => {
    const results = new Set<string>()
    for (let i = 0; i < 200; i++) {
      const s = shuffle(ROLES)
      assert.deepEqual([...s].sort(), [...ROLES].sort())
      results.add(s.join())
    }
    assert.ok(results.size > 5)
  })

  it('every role lands on every seat over many deals (roughly fair)', () => {
    const seen: Record<string, Set<Role>> = { a: new Set(), b: new Set(), c: new Set(), d: new Set() }
    for (let i = 0; i < 300; i++) {
      const g = new Game(IDS, 5, () => {}, SLOW)
      for (const id of IDS) seen[id].add(g.roleOf[id])
      g.destroy()
    }
    for (const id of IDS) assert.equal(seen[id].size, 4)
  })
})

describe('anti-cheat: what each player can see', () => {
  it('before reveal, a player sees only their own role', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    for (const me of IDS) {
      const v = g.viewFor(me)
      assert.equal(v.myRole, g.roleOf[me])
      for (const p of v.players) {
        if (p.id === me) assert.equal(p.role, g.roleOf[me])
        else assert.equal(p.role, null)
      }
    }
    g.destroy()
  })

  it('after both reveals the Chor sees Raja, Mantri and self - but never the Sipahi', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    const chor = idWith(g, 'chor')
    toInterrogation(g)
    const v = g.viewFor(chor)
    const visible = v.players.filter((p) => p.role !== null).map((p) => p.role)
    assert.deepEqual([...visible].sort(), ['chor', 'mantri', 'raja'])
    assert.equal(v.players.find((p) => p.id === idWith(g, 'sipahi'))!.role, null)
    g.destroy()
  })

  it('the Sipahi cannot see who the Chor is, and vice versa', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    toInterrogation(g)
    const sipahi = idWith(g, 'sipahi')
    const chor = idWith(g, 'chor')
    assert.equal(g.viewFor(sipahi).players.find((p) => p.id === chor)!.role, null)
    assert.equal(g.viewFor(chor).players.find((p) => p.id === sipahi)!.role, null)
    g.destroy()
  })

  it('Raja revealed only after the Raja reveals; Mantri only after the Mantri reveals', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    const raja = idWith(g, 'raja')
    const mantri = idWith(g, 'mantri')
    const sipahi = idWith(g, 'sipahi')
    assert.equal(g.viewFor(sipahi).players.find((p) => p.id === raja)!.role, null)
    g.revealRaja(raja)
    assert.equal(g.viewFor(sipahi).players.find((p) => p.id === raja)!.role, 'raja')
    assert.equal(g.viewFor(sipahi).players.find((p) => p.id === mantri)!.role, null)
    g.revealMantri(mantri)
    assert.equal(g.viewFor(sipahi).players.find((p) => p.id === mantri)!.role, 'mantri')
    g.destroy()
  })

  it('everything is revealed in the result', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    toInterrogation(g)
    g.accuse(idWith(g, 'mantri'), idWith(g, 'chor'))
    const v = g.viewFor(idWith(g, 'sipahi'))
    assert.equal(v.phase, 'round_result')
    assert.ok(v.players.every((p) => p.role !== null))
    g.destroy()
  })

  it('only the Mantri gets judge targets, and only the Sipahi + Chor', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    toInterrogation(g)
    for (const id of IDS) {
      const v = g.viewFor(id)
      if (g.roleOf[id] === 'mantri') {
        assert.deepEqual([...v.canAccuse].sort(), [idWith(g, 'chor'), idWith(g, 'sipahi')].sort())
      } else {
        assert.deepEqual(v.canAccuse, [])
      }
    }
    g.destroy()
  })
})

describe('player actions are validated', () => {
  it('only the Raja can reveal the Raja chit, only the Mantri the Mantri chit', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    const notRaja = IDS.find((id) => g.roleOf[id] !== 'raja')!
    assert.equal(g.revealRaja(notRaja).ok, false)
    assert.equal(g.revealRaja(idWith(g, 'raja')).ok, true)
    const notMantri = IDS.find((id) => g.roleOf[id] !== 'mantri')!
    assert.equal(g.revealMantri(notMantri).ok, false)
    assert.equal(g.revealMantri(idWith(g, 'mantri')).ok, true)
    g.destroy()
  })

  it('the Mantri cannot reveal before the Raja has', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    assert.equal(g.revealMantri(idWith(g, 'mantri')).ok, false)
    g.destroy()
  })

  it('only the Mantri can judge, and only the Sipahi/Chor', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    toInterrogation(g)
    assert.equal(g.accuse(idWith(g, 'sipahi'), idWith(g, 'chor')).ok, false) // Sipahi can't judge any more
    assert.equal(g.accuse(idWith(g, 'raja'), idWith(g, 'chor')).ok, false)
    assert.equal(g.accuse(idWith(g, 'mantri'), idWith(g, 'raja')).ok, false)
    assert.equal(g.accuse(idWith(g, 'mantri'), idWith(g, 'mantri')).ok, false)
    assert.equal(g.accuse(idWith(g, 'mantri'), 'nobody').ok, false)
    assert.equal(g.accuse(idWith(g, 'mantri'), idWith(g, 'chor')).ok, true)
    g.destroy()
  })

  it('cannot judge before the interrogation starts or after the round ended', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    const mantri = idWith(g, 'mantri')
    assert.equal(g.accuse(mantri, idWith(g, 'chor')).ok, false)
    toInterrogation(g)
    assert.equal(g.accuse(mantri, idWith(g, 'chor')).ok, true)
    assert.equal(g.accuse(mantri, idWith(g, 'sipahi')).ok, false) // already scored
    g.destroy()
  })

  it('a wrong judgement deducts from the Mantri and the Chor escapes with 500', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    toInterrogation(g)
    g.accuse(idWith(g, 'mantri'), idWith(g, 'sipahi')) // wrong
    assert.equal(g.totals[idWith(g, 'raja')], 1000)
    assert.equal(g.totals[idWith(g, 'mantri')], 500)
    assert.equal(g.totals[idWith(g, 'sipahi')], 0)
    assert.equal(g.totals[idWith(g, 'chor')], 500)
    assert.equal(g.viewFor('a').result!.mantriDelta, -300)
    g.destroy()
  })

  it('a correct judgement gives the Mantri a bonus', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    toInterrogation(g)
    g.accuse(idWith(g, 'mantri'), idWith(g, 'chor'))
    assert.equal(g.totals[idWith(g, 'mantri')], 1100)
    assert.equal(g.totals[idWith(g, 'sipahi')], 500)
    assert.equal(g.totals[idWith(g, 'chor')], 0)
    assert.equal(g.viewFor('a').result!.mantriDelta, 300)
    g.destroy()
  })
})

describe('timers', () => {
  it('auto-reveals if nobody does anything, then interrogation, grace, random judgement, result', async () => {
    const phases: string[] = []
    const g = new Game(IDS, 5, () => phases.push(g.phase), FAST)
    await sleep(30 * 4 + 120)
    assert.ok(phases.includes('reveal_mantri'))
    assert.ok(phases.includes('interrogation'))
    assert.ok(phases.includes('accuse_grace'))
    assert.ok(phases.includes('round_result'))
    g.destroy()
  })

  it('the random pick on timeout is always the Sipahi or the Chor (never the Raja/Mantri)', async () => {
    for (let i = 0; i < 15; i++) {
      const g = new Game(IDS, 5, () => {}, { ...FAST, rajaRevealMs: 5, mantriRevealMs: 5, interrogationMs: 5, graceMs: 5, resultMs: 5000 })
      await sleep(60)
      assert.equal(g.phase, 'round_result')
      const accused = g.roleOf[g.result!.accusedId]
      assert.ok(accused === 'sipahi' || accused === 'chor')
      g.destroy()
    }
  })

  it('pause freezes the clock and resume continues with the remaining time', async () => {
    const g = new Game(IDS, 5, () => {}, { ...FAST, rajaRevealMs: 120 })
    await sleep(50)
    g.pause()
    const v = g.viewFor('a')
    assert.equal(v.paused, true)
    assert.equal(v.deadline, null)
    assert.ok(v.remainingMs! > 0 && v.remainingMs! <= 80)
    await sleep(200)
    assert.equal(g.phase, 'reveal_raja')
    assert.equal(g.revealRaja(idWith(g, 'raja')).ok, false)
    g.resume()
    await sleep(120)
    assert.notEqual(g.phase, 'reveal_raja')
    g.destroy()
  })

  it('endMatch stops the game with no winner', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    g.endMatch('left')
    assert.equal(g.phase, 'match_over')
    assert.equal(g.viewFor('a').endedEarly, 'left')
    assert.equal(g.viewFor('a').winnerIds, null)
    g.destroy()
  })
})

describe('match progression', () => {
  it('advances rounds automatically and ends after the last round with a winner', async () => {
    const g = new Game(IDS, 2, () => {}, FAST)
    for (let i = 0; i < 60 && g.phase !== 'match_over'; i++) {
      if (g.phase === 'reveal_raja' || g.phase === 'reveal_mantri' || g.phase === 'interrogation') {
        g.revealRaja(idWith(g, 'raja'))
        g.revealMantri(idWith(g, 'mantri'))
        g.accuse(idWith(g, 'mantri'), idWith(g, 'chor'))
      }
      await sleep(35)
    }
    assert.equal(g.phase, 'match_over')
    assert.ok(g.winnerIds && g.winnerIds.length >= 1)
    const top = Math.max(...Object.values(g.totals))
    assert.equal(g.totals[g.winnerIds![0]], top)
    g.destroy()
  })

  it('a tie after the last round triggers an extra sudden-death round', async () => {
    const g = new Game(IDS, 1, () => {}, FAST)
    toInterrogation(g)
    g.accuse(idWith(g, 'mantri'), idWith(g, 'chor'))
    for (const id of IDS) g.totals[id] = 1000 // force a four-way tie before the result timer fires
    await sleep(60)
    assert.equal(g.suddenDeath, true)
    assert.equal(g.round, 2)
    assert.equal(g.viewFor('a').suddenDeath, true)
    g.destroy()
  })

  it('no sudden death when there is a single leader', async () => {
    const g = new Game(IDS, 1, () => {}, FAST)
    toInterrogation(g)
    g.accuse(idWith(g, 'mantri'), idWith(g, 'chor')) // Mantri 1100 is the unique top
    await sleep(60)
    assert.equal(g.phase, 'match_over')
    assert.deepEqual(g.winnerIds, [idWith(g, 'mantri')])
    assert.equal(g.suddenDeath, false)
    g.destroy()
  })

  it('needs exactly 4 players', () => {
    assert.throws(() => new Game(['a', 'b', 'c'], 5, () => {}, SLOW))
  })
})
