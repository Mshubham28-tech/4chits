import { randomInt } from 'node:crypto'

// Phase 3: the actual Raja Mantri Chor Sipahi game rules (DECISIONS.md Phase 0 Round 2).
// This file is pure game logic - no sockets - so it can be unit-tested directly.

export type Role = 'raja' | 'mantri' | 'chor' | 'sipahi'
export const ROLES: Role[] = ['raja', 'mantri', 'chor', 'sipahi']

export type Phase =
  | 'reveal_raja' // Raja holds a secret chit and must reveal
  | 'reveal_sipahi' // Raja revealed, "calls" Sipahi, who must reveal
  | 'interrogation' // 60s: Sipahi questions Mantri + Chor, may accuse any time
  | 'accuse_grace' // 60s ran out with no accusation: short grace to pick
  | 'round_result' // scores shown, next round auto-starts
  | 'match_over'

// Scoring (Phase 0 Round 2): Raja 1000, Mantri 800 fixed. Correct guess:
// Sipahi 500 / Chor 0. Wrong guess: Sipahi 0 / Chor 500, and the wrongly
// accused Mantri gets +300.
export const SCORES = {
  raja: 1000,
  mantri: 800,
  sipahiCorrect: 500,
  sipahiWrong: 0,
  chorCaught: 0,
  chorEscaped: 500,
  wronglyAccusedBonus: 300,
} as const

export interface RoundScore {
  scores: Record<string, number>
  correct: boolean
  /** Mantri who got the wrongly-accused bonus, if any. */
  bonusToId: string | null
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
    bonusToId: correct ? null : mantri,
    scores: {
      [raja]: SCORES.raja,
      [mantri]: SCORES.mantri + (correct ? 0 : SCORES.wronglyAccusedBonus),
      [sipahi]: correct ? SCORES.sipahiCorrect : SCORES.sipahiWrong,
      [chor]: correct ? SCORES.chorCaught : SCORES.chorEscaped,
    },
  }
}

export interface Durations {
  revealMs: number // auto-reveal if Raja/Sipahi doesn't tap in time
  interrogationMs: number
  graceMs: number
  resultMs: number
}

export const DEFAULT_DURATIONS: Durations = {
  revealMs: 20_000,
  interrogationMs: 60_000, // Phase 0 decision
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
  /** Set while paused (someone disconnected). */
  paused: boolean
  remainingMs: number | null
  serverNow: number
  /** Player ids the viewer may accuse right now (only the Sipahi, only during interrogation/grace). */
  canAccuse: string[]
  /** Raja / Sipahi: does the viewer need to tap a reveal button right now? */
  mustReveal: boolean
  result: { accusedId: string; correct: boolean; roundScores: Record<string, number>; bonusToId: string | null } | null
  winnerIds: string[] | null
  endedEarly: string | null
}

type ActResult = { ok: true } | { ok: false; error: string }

interface TimerState {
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
    const t: TimerState = { fn, deadline: Date.now() + ms, remaining: ms, handle: null }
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
    this.schedule(this.durations.revealMs, () => this.doRevealRaja())
  }

  private idWithRole(role: Role): string {
    return this.playerIds.find((id) => this.roleOf[id] === role)!
  }

  private doRevealRaja() {
    this.phase = 'reveal_sipahi'
    this.schedule(this.durations.revealMs, () => this.doRevealSipahi())
  }

  private doRevealSipahi() {
    this.phase = 'interrogation'
    this.schedule(this.durations.interrogationMs, () => {
      this.phase = 'accuse_grace'
      this.schedule(this.durations.graceMs, () => {
        // Grace ran out too: pick for them so the game can never stall.
        const suspects = this.playerIds.filter((id) => this.roleOf[id] === 'mantri' || this.roleOf[id] === 'chor')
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

  revealSipahi(playerId: string): ActResult {
    const g = this.guard(playerId)
    if (g) return g
    if (this.phase !== 'reveal_sipahi') return { ok: false, error: 'Not the time to reveal.' }
    if (this.roleOf[playerId] !== 'sipahi') return { ok: false, error: 'Only the Sipahi can do that.' }
    this.clearTimer()
    this.doRevealSipahi()
    this.onChange()
    return { ok: true }
  }

  accuse(playerId: string, targetId: string): ActResult {
    const g = this.guard(playerId)
    if (g) return g
    if (this.phase !== 'interrogation' && this.phase !== 'accuse_grace') {
      return { ok: false, error: 'You can’t accuse right now.' }
    }
    if (this.roleOf[playerId] !== 'sipahi') return { ok: false, error: 'Only the Sipahi can accuse.' }
    const targetRole = this.roleOf[targetId]
    if (targetRole !== 'mantri' && targetRole !== 'chor') return { ok: false, error: 'Pick one of the two hidden players.' }
    this.clearTimer()
    this.finishRound(targetId)
    this.onChange()
    return { ok: true }
  }

  // ---- what each player is allowed to see ----

  viewFor(viewerId: string): GameView {
    const resultPhase = this.phase === 'round_result' || this.phase === 'match_over'
    const rajaRevealed = this.phase !== 'reveal_raja'
    const sipahiRevealed = this.phase !== 'reveal_raja' && this.phase !== 'reveal_sipahi'
    const visible = (id: string) =>
      id === viewerId ||
      resultPhase ||
      (rajaRevealed && this.roleOf[id] === 'raja') ||
      (sipahiRevealed && this.roleOf[id] === 'sipahi')

    const myRole = this.roleOf[viewerId]
    const sipahiCanAccuse = myRole === 'sipahi' && (this.phase === 'interrogation' || this.phase === 'accuse_grace')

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
      deadline: this.timer && !this.paused ? this.timer.deadline : null,
      paused: this.paused,
      remainingMs: this.paused && this.timer ? this.timer.remaining : null,
      serverNow: Date.now(),
      canAccuse: sipahiCanAccuse
        ? this.playerIds.filter((id) => this.roleOf[id] === 'mantri' || this.roleOf[id] === 'chor')
        : [],
      mustReveal:
        (this.phase === 'reveal_raja' && myRole === 'raja') || (this.phase === 'reveal_sipahi' && myRole === 'sipahi'),
      result: this.result
        ? {
            accusedId: this.result.accusedId,
            correct: this.result.correct,
            roundScores: this.result.scores,
            bonusToId: this.result.bonusToId,
          }
        : null,
      winnerIds: this.winnerIds,
      endedEarly: this.endedEarly,
    }
  }
}
