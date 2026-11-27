import { randomInt } from 'node:crypto'

// The Raja Mantri Chor Sipahi game rules. 2026-11-28 owner change: the MANTRI guesses (not the Sipahi):
// Raja reveals (8s) -> Mantri reveals (10s) -> 90s: Mantri questions the two hidden players (Sipahi, Chor) and picks the Chor (+10s grace).
// This file is pure game logic - no sockets - so it can be unit-tested directly.

export type Role = 'raja' | 'mantri' | 'chor' | 'sipahi'
export const ROLES: Role[] = ['raja', 'mantri', 'chor', 'sipahi']

export type Phase =
  | 'reveal_raja' // Raja holds a secret chit and must reveal (auto after 8s)
  | 'reveal_mantri' // Raja revealed, "calls" the Mantri, who must reveal (auto after 10s)
  | 'interrogation' // 90s: Mantri questions Sipahi + Chor, may accuse the Chor any time
  | 'accuse_grace' // 90s ran out with no accusation: short grace to pick
  | 'round_result' // scores shown, next round auto-starts
  | 'match_over'

// Scoring: Raja always 1000. Mantri 800 base, +300 for a correct judgement, -300 for a wrong one.
// Correct: Sipahi 500 / Chor 0. Wrong (Chor escaped, Sipahi blamed): Sipahi 0 / Chor 500.
export const SCORES = {
  raja: 1000,
  mantri: 800,
  sipahiCorrect: 500,
  sipahiWrong: 0,
  chorCaught: 0,
  chorEscaped: 500,
  mantriCorrectBonus: 300,
  mantriWrongPenalty: 300,
} as const

export interface RoundScore {
  scores: Record<string, number>
  correct: boolean
  /** Points added to (+) or taken from (-) the Mantri's 800 base for this judgement. */
  mantriDelta: number
}

export function scoreRound(roleOf: Record<string, Role>, accusedId: string): RoundScore {
  const idOf = (r: Role) => Object.keys(roleOf).find((id) => roleOf[id] === r)!
  const raja = idOf('raja')
  const mantri = idOf('mantri')
  const chor = idOf('chor')
  const sipahi = idOf('sipahi')
  const correct = roleOf[accusedId] === 'chor'
  return {
    correct,
    mantriDelta: correct ? SCORES.mantriCorrectBonus : -SCORES.mantriWrongPenalty,
    scores: {
      [raja]: SCORES.raja,
      [mantri]: SCORES.mantri + (correct ? SCORES.mantriCorrectBonus : -SCORES.mantriWrongPenalty),
      [sipahi]: correct ? SCORES.sipahiCorrect : SCORES.sipahiWrong,
      [chor]: correct ? SCORES.chorCaught : SCORES.chorEscaped,
    },
  }
}

export interface Durations {
  rajaRevealMs: number // auto-reveal if the Raja doesn't tap in time
  mantriRevealMs: number // same for the Mantri
  interrogationMs: number
  graceMs: number
  resultMs: number
}

export const DEFAULT_DURATIONS: Durations = {
  rajaRevealMs: 8_000, // owner rule
  mantriRevealMs: 10_000, // owner rule
  interrogationMs: 90_000, // owner rule (2026-11-28): 90s
  graceMs: 10_000, // Phase 3 decision
  resultMs: 8_000, // Phase 3 decision
}

export type RandInt = (maxExclusive: number) => number

export function shuffle<T>(items: T[], rand: RandInt = randomInt): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export interface GamePlayerView {
  id: string
  score: number
  /** null = hidden from this viewer. Anti-cheat: only the viewer's own role, or roles already revealed. */
  role: Role | null
}

export interface GameView {
  phase: Phase
  round: number
  totalRounds: number
  suddenDeath: boolean
  myRole: Role
  players: GamePlayerView[]
  /** Server epoch ms when the current timer ends; null if none or paused. */
  deadline: number | null
  /** Full length of the current timer in ms (for progress rings); null if no timer. */
  timerTotalMs: number | null
  /** Set while paused (someone disconnected). */
  paused: boolean
  remainingMs: number | null
  serverNow: number
  /** Player ids the viewer may accuse right now (only the Mantri, only during interrogation/grace). */
  canAccuse: string[]
  /** Raja / Mantri: does the viewer need to tap a reveal button right now? */
  mustReveal: boolean
  result: { accusedId: string; correct: boolean; roundScores: Record<string, number>; mantriDelta: number } | null
  winnerIds: string[] | null
  endedEarly: string | null
}

type ActResult = { ok: true } | { ok: false; error: string }

interface TimerState {
  total: number
  fn: () => void
  deadline: number
  remaining: number
  handle: NodeJS.Timeout | null
}

export class Game {
  readonly playerIds: string[]
  readonly totalRounds: number
  round = 0
  suddenDeath = false
  phase: Phase = 'reveal_raja'
  totals: Record<string, number>
  roleOf: Record<string, Role> = {}
  result: ({ accusedId: string } & RoundScore) | null = null
  winnerIds: string[] | null = null
  endedEarly: string | null = null
  paused = false

  private timer: TimerState | null = null
  private ended = false

  constructor(
    playerIds: string[],
    totalRounds: number,
    private onChange: () => void,
    private durations: Durations = DEFAULT_DURATIONS,
    private rand: RandInt = randomInt,
  ) {
    if (playerIds.length !== 4) throw new Error('Game needs exactly 4 players')
    this.playerIds = [...playerIds]
    this.totalRounds = totalRounds
    this.totals = Object.fromEntries(playerIds.map((id) => [id, 0]))
    this.startRound()
  }

  // ---- timers (pausable so a disconnect freezes the clock) ----

  private schedule(ms: number, fn: () => void) {
    this.clearTimer()
    const t: TimerState = { total: ms, fn, deadline: Date.now() + ms, remaining: ms, handle: null }
    this.timer = t
    if (!this.paused) t.handle = setTimeout(() => this.fire(t), ms)
  }

  private fire(t: TimerState) {
    if (this.timer !== t) return
    this.timer = null
    t.fn()
    this.onChange()
  }

  private clearTimer() {
    if (this.timer?.handle) clearTimeout(this.timer.handle)
    this.timer = null
  }

  pause() {
    if (this.paused || this.ended) return
    this.paused = true
    if (this.timer) {
      if (this.timer.handle) clearTimeout(this.timer.handle)
      this.timer.handle = null
      this.timer.remaining = Math.max(0, this.timer.deadline - Date.now())
    }
    this.onChange()
  }

  resume() {
    if (!this.paused || this.ended) return
    this.paused = false
    const t = this.timer
    if (t) {
      t.deadline = Date.now() + t.remaining
      t.handle = setTimeout(() => this.fire(t), t.remaining)
    }
    this.onChange()
  }

  destroy() {
    this.ended = true
    this.clearTimer()
  }

  // ---- round flow ----

  private startRound() {
    this.round += 1
    const roles = shuffle(ROLES, this.rand)
    this.roleOf = Object.fromEntries(this.playerIds.map((id, i) => [id, roles[i]]))
    this.result = null
    this.phase = 'reveal_raja'
    this.schedule(this.durations.rajaRevealMs, () => this.doRevealRaja())
  }

  private idWithRole(role: Role): string {
    return this.playerIds.find((id) => this.roleOf[id] === role)!
  }

  private doRevealRaja() {
    this.phase = 'reveal_mantri'
    this.schedule(this.durations.mantriRevealMs, () => this.doRevealMantri())
  }

  private doRevealMantri() {
    this.phase = 'interrogation'
    this.schedule(this.durations.interrogationMs, () => {
      this.phase = 'accuse_grace'
      this.schedule(this.durations.graceMs, () => {
        // Grace ran out too: pick for them so the game can never stall.
        const suspects = this.playerIds.filter((id) => this.roleOf[id] === 'sipahi' || this.roleOf[id] === 'chor')
        this.finishRound(suspects[this.rand(suspects.length)])
      })
    })
  }

  private finishRound(accusedId: string) {
    const r = scoreRound(this.roleOf, accusedId)
    for (const [id, pts] of Object.entries(r.scores)) this.totals[id] += pts
    this.result = { accusedId, ...r }
    this.phase = 'round_result'
    this.schedule(this.durations.resultMs, () => this.afterResult())
  }

  private afterResult() {
    if (this.round >= this.totalRounds) {
      const top = Math.max(...Object.values(this.totals))
      const leaders = this.playerIds.filter((id) => this.totals[id] === top)
      if (leaders.length > 1) {
        // Phase 0 decision: tie after the last round -> sudden-death extra round.
        this.suddenDeath = true
        this.startRound()
        return
      }
      this.phase = 'match_over'
      this.winnerIds = leaders
      return
    }
    this.startRound()
  }

  /** Ends the match immediately (e.g. a player never came back). No winner. */
  endMatch(reason: string) {
    if (this.ended || this.phase === 'match_over') return
    this.clearTimer()
    this.paused = false
    this.phase = 'match_over'
    this.endedEarly = reason
    this.onChange()
  }

  // ---- player actions ----

  private guard(playerId: string): ActResult | null {
    if (!this.playerIds.includes(playerId)) return { ok: false, error: 'You’re not in this game.' }
    if (this.paused) return { ok: false, error: 'Game is paused - waiting for a player to reconnect.' }
    return null
  }

  revealRaja(playerId: string): ActResult {
    const g = this.guard(playerId)
    if (g) return g
    if (this.phase !== 'reveal_raja') return { ok: false, error: 'Not the time to reveal.' }
    if (this.roleOf[playerId] !== 'raja') return { ok: false, error: 'Only the Raja can do that.' }
    this.clearTimer()
    this.doRevealRaja()
    this.onChange()
    return { ok: true }
  }

  revealMantri(playerId: string): ActResult {
    const g = this.guard(playerId)
    if (g) return g
    if (this.phase !== 'reveal_mantri') return { ok: false, error: 'Not the time to reveal.' }
    if (this.roleOf[playerId] !== 'mantri') return { ok: false, error: 'Only the Mantri can do that.' }
    this.clearTimer()
    this.doRevealMantri()
    this.onChange()
    return { ok: true }
  }

  accuse(playerId: string, targetId: string): ActResult {
    const g = this.guard(playerId)
    if (g) return g
    if (this.phase !== 'interrogation' && this.phase !== 'accuse_grace') {
      return { ok: false, error: 'You can’t accuse right now.' }
    }
    if (this.roleOf[playerId] !== 'mantri') return { ok: false, error: 'Only the Mantri can judge.' }
    const targetRole = this.roleOf[targetId]
    if (targetRole !== 'sipahi' && targetRole !== 'chor') return { ok: false, error: 'Pick one of the two hidden players.' }
    this.clearTimer()
    this.finishRound(targetId)
    this.onChange()
    return { ok: true }
  }

  // ---- what each player is allowed to see ----

  viewFor(viewerId: string): GameView {
    const resultPhase = this.phase === 'round_result' || this.phase === 'match_over'
    const rajaRevealed = this.phase !== 'reveal_raja'
    const mantriRevealed = this.phase !== 'reveal_raja' && this.phase !== 'reveal_mantri'
    const visible = (id: string) =>
      id === viewerId ||
      resultPhase ||
      (rajaRevealed && this.roleOf[id] === 'raja') ||
      (mantriRevealed && this.roleOf[id] === 'mantri')

    const myRole = this.roleOf[viewerId]
    const mantriCanAccuse = myRole === 'mantri' && (this.phase === 'interrogation' || this.phase === 'accuse_grace')

    return {
      phase: this.phase,
      round: this.round,
      totalRounds: this.totalRounds,
      suddenDeath: this.suddenDeath,
      myRole,
      players: this.playerIds.map((id) => ({
        id,
        score: this.totals[id],
        role: visible(id) ? this.roleOf[id] : null,
      })),
      timerTotalMs: this.timer ? this.timer.total : null,
      deadline: this.timer && !this.paused ? this.timer.deadline : null,
      paused: this.paused,
      remainingMs: this.paused && this.timer ? this.timer.remaining : null,
      serverNow: Date.now(),
      canAccuse: mantriCanAccuse
        ? this.playerIds.filter((id) => this.roleOf[id] === 'sipahi' || this.roleOf[id] === 'chor')
        : [],
      mustReveal:
        (this.phase === 'reveal_raja' && myRole === 'raja') || (this.phase === 'reveal_mantri' && myRole === 'mantri'),
      result: this.result
        ? {
            accusedId: this.result.accusedId,
            correct: this.result.correct,
            roundScores: this.result.scores,
            mantriDelta: this.result.mantriDelta,
          }
        : null,
      winnerIds: this.winnerIds,
      endedEarly: this.endedEarly,
    }
  }
}
