import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Game, ROLES, scoreRound, shuffle, type Durations, type Role } from './game.js'

const IDS = ['a', 'b', 'c', 'd']
const FAST: Durations = { revealMs: 30, interrogationMs: 30, graceMs: 30, resultMs: 30 }
const SLOW: Durations = { revealMs: 60_000, interrogationMs: 60_000, graceMs: 60_000, resultMs: 60_000 }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function idWith(g: Game, role: Role) {
  return IDS.find((id) => g.roleOf[id] === role)!
}

function roleMap(): Record<string, Role> {
  return { a: 'raja', b: 'mantri', c: 'chor', d: 'sipahi' }
}

describe('scoreRound', () => {
  it('correct guess: Raja 1000, Mantri 800, Sipahi 500, Chor 0', () => {
    const r = scoreRound(roleMap(), 'c')
    assert.equal(r.correct, true)
    assert.deepEqual(r.scores, { a: 1000, b: 800, d: 500, c: 0 })
    assert.equal(r.bonusToId, null)
  })

  it('wrong guess: Sipahi 0, Chor 500, wrongly-accused Mantri gets +300', () => {
    const r = scoreRound(roleMap(), 'b')
    assert.equal(r.correct, false)
    assert.deepEqual(r.scores, { a: 1000, b: 1100, d: 0, c: 500 })
    assert.equal(r.bonusToId, 'b')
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

  it('serialized view for the Chor never contains the other roles before the result', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    const chor = idWith(g, 'chor')
    g.revealRaja(idWith(g, 'raja'))
    g.revealSipahi(idWith(g, 'sipahi'))
    const v = g.viewFor(chor)
    const visible = v.players.filter((p) => p.role !== null).map((p) => p.role)
    // Chor sees: own (chor), raja, sipahi - but NEVER mantri.
    assert.deepEqual([...visible].sort(), ['chor', 'raja', 'sipahi'])
    assert.equal(v.players.find((p) => p.id === idWith(g, 'mantri'))!.role, null)
    g.destroy()
  })

  it('Raja revealed only after the Raja reveals; Sipahi only after Sipahi reveals', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    const raja = idWith(g, 'raja')
    const sipahi = idWith(g, 'sipahi')
    const mantri = idWith(g, 'mantri')
    assert.equal(g.viewFor(mantri).players.find((p) => p.id === raja)!.role, null)
    g.revealRaja(raja)
    assert.equal(g.viewFor(mantri).players.find((p) => p.id === raja)!.role, 'raja')
    assert.equal(g.viewFor(mantri).players.find((p) => p.id === sipahi)!.role, null)
    g.revealSipahi(sipahi)
    assert.equal(g.viewFor(mantri).players.find((p) => p.id === sipahi)!.role, 'sipahi')
    g.destroy()
  })

  it('everything is revealed in the result', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    g.revealRaja(idWith(g, 'raja'))
    g.revealSipahi(idWith(g, 'sipahi'))
    g.accuse(idWith(g, 'sipahi'), idWith(g, 'chor'))
    const v = g.viewFor(idWith(g, 'mantri'))
    assert.equal(v.phase, 'round_result')
    assert.ok(v.players.every((p) => p.role !== null))
    g.destroy()
  })

  it('only the Sipahi gets accuse targets, and only the two hidden players', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    g.revealRaja(idWith(g, 'raja'))
    g.revealSipahi(idWith(g, 'sipahi'))
    for (const id of IDS) {
      const v = g.viewFor(id)
      if (g.roleOf[id] === 'sipahi') {
        assert.deepEqual([...v.canAccuse].sort(), [idWith(g, 'chor'), idWith(g, 'mantri')].sort())
      } else {
        assert.deepEqual(v.canAccuse, [])
      }
    }
    g.destroy()
  })
})

describe('player actions are validated', () => {
  it('only the Raja can reveal the Raja chit, only the Sipahi the Sipahi chit', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    const notRaja = IDS.find((id) => g.roleOf[id] !== 'raja')!
    assert.equal(g.revealRaja(notRaja).ok, false)
    assert.equal(g.revealRaja(idWith(g, 'raja')).ok, true)
    const notSipahi = IDS.find((id) => g.roleOf[id] !== 'sipahi')!
    assert.equal(g.revealSipahi(notSipahi).ok, false)
    assert.equal(g.revealSipahi(idWith(g, 'sipahi')).ok, true)
    g.destroy()
  })

  it('only the Sipahi can accuse, and only Mantri/Chor', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    g.revealRaja(idWith(g, 'raja'))
    g.revealSipahi(idWith(g, 'sipahi'))
    assert.equal(g.accuse(idWith(g, 'mantri'), idWith(g, 'chor')).ok, false)
    assert.equal(g.accuse(idWith(g, 'sipahi'), idWith(g, 'raja')).ok, false)
    assert.equal(g.accuse(idWith(g, 'sipahi'), idWith(g, 'sipahi')).ok, false)
    assert.equal(g.accuse(idWith(g, 'sipahi'), 'nobody').ok, false)
    assert.equal(g.accuse(idWith(g, 'sipahi'), idWith(g, 'chor')).ok, true)
    g.destroy()
  })

  it('cannot accuse before the interrogation starts or after the round ended', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    const sipahi = idWith(g, 'sipahi')
    assert.equal(g.accuse(sipahi, idWith(g, 'chor')).ok, false)
    g.revealRaja(idWith(g, 'raja'))
    g.revealSipahi(sipahi)
    assert.equal(g.accuse(sipahi, idWith(g, 'chor')).ok, true)
    assert.equal(g.accuse(sipahi, idWith(g, 'mantri')).ok, false) // already scored
    g.destroy()
  })

  it('accusation updates running totals', () => {
    const g = new Game(IDS, 5, () => {}, SLOW)
    g.revealRaja(idWith(g, 'raja'))
    g.revealSipahi(idWith(g, 'sipahi'))
    g.accuse(idWith(g, 'sipahi'), idWith(g, 'mantri')) // wrong
    assert.equal(g.totals[idWith(g, 'raja')], 1000)
    assert.equal(g.totals[idWith(g, 'mantri')], 1100)
    assert.equal(g.totals[idWith(g, 'sipahi')], 0)
    assert.equal(g.totals[idWith(g, 'chor')], 500)
    g.destroy()
  })
})

describe('timers', () => {
  it('auto-reveals if Raja and Sipahi do nothing, then interrogation, grace, random accusation, result', async () => {
    const phases: string[] = []
    const g = new Game(IDS, 5, () => phases.push(g.phase), FAST)
    await sleep(30 * 4 + 120)
    assert.ok(phases.includes('reveal_sipahi'))
    assert.ok(phases.includes('interrogation'))
    assert.ok(phases.includes('accuse_grace'))
    assert.ok(phases.includes('round_result'))
    assert.ok(g.round >= 1)
    g.destroy()
  })

  it('pause freezes the clock and resume continues with the remaining time', async () => {
    const g = new Game(IDS, 5, () => {}, { ...FAST, revealMs: 120 })
    await sleep(50)
    g.pause()
    const v = g.viewFor('a')
    assert.equal(v.paused, true)
    assert.equal(v.deadline, null)
    assert.ok(v.remainingMs! > 0 && v.remainingMs! <= 80)
    await sleep(200) // would have fired if the clock were running
    assert.equal(g.phase, 'reveal_raja')
    assert.equal(g.revealRaja(idWith(g, 'raja')).ok, false) // actions blocked while paused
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
  function playRound(g: Game, accuseChor: boolean) {
    g.revealRaja(idWith(g, 'raja'))
    g.revealSipahi(idWith(g, 'sipahi'))
    g.accuse(idWith(g, 'sipahi'), idWith(g, accuseChor ? 'chor' : 'mantri'))
  }

  it('advances rounds automatically and ends after the last round with a winner', async () => {
    const g = new Game(IDS, 2, () => {}, FAST)
    // Rig so the result isn't a tie: always play quickly, check final state.
    for (let i = 0; i < 40 && g.phase !== 'match_over'; i++) {
      if (g.phase === 'reveal_raja' || g.phase === 'reveal_sipahi' || g.phase === 'interrogation') playRound(g, true)
      await sleep(35)
    }
    assert.equal(g.phase, 'match_over')
    assert.ok(g.winnerIds && g.winnerIds.length === 1)
    const top = Math.max(...Object.values(g.totals))
    assert.equal(g.totals[g.winnerIds![0]], top)
    g.destroy()
  })

  it('round counter and sudden death: a tie after the last round triggers an extra round', async () => {
    // Deterministic rand => same deal every round, so after 1 round of correct accusations
    // the Raja leads alone. To force a tie, use a game where all totals equal 0 -> we simulate
    // by calling the tie logic: totals all equal at end of round 1 is impossible naturally,
    // so verify the extra round via direct state: set totals equal, finish final round.
    const g = new Game(IDS, 1, () => {}, FAST)
    g.revealRaja(idWith(g, 'raja'))
    g.revealSipahi(idWith(g, 'sipahi'))
    g.accuse(idWith(g, 'sipahi'), idWith(g, 'chor'))
    // Force a tie among all four before the result timer fires.
    for (const id of IDS) g.totals[id] = 1000
    await sleep(60)
    assert.equal(g.suddenDeath, true)
    assert.equal(g.round, 2)
    assert.equal(g.viewFor('a').suddenDeath, true)
    g.destroy()
  })

  it('no sudden death when there is a single leader', async () => {
    const g = new Game(IDS, 1, () => {}, FAST)
    g.revealRaja(idWith(g, 'raja'))
    g.revealSipahi(idWith(g, 'sipahi'))
    g.accuse(idWith(g, 'sipahi'), idWith(g, 'chor')) // Raja 1000 is the unique top
    await sleep(60)
    assert.equal(g.phase, 'match_over')
    assert.deepEqual(g.winnerIds, [idWith(g, 'raja')])
    assert.equal(g.suddenDeath, false)
    g.destroy()
  })

  it('needs exactly 4 players', () => {
    assert.throws(() => new Game(['a', 'b', 'c'], 5, () => {}, SLOW))
  })
})
