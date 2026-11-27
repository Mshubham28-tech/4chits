import { existsSync, readFileSync, writeFileSync } from 'node:fs'

// Phase 5 budget safety gate (DECISIONS.md Phase 0 Round 6 + Phase 5 kickoff).
// LiveKit's free tier is 5,000 participant-minutes/month; the next tier is $50/month.
// This meter ESTIMATES minutes by timing each player's video session. It can drift from
// LiveKit's own dashboard (and Render's free tier can restart and forget it), so the admin
// page lets the owner set "minutes used" to match the LiveKit dashboard.

export interface UsageSettings {
  month: string // "YYYY-MM"
  usedMinutes: number
  allowanceMinutes: number // free-tier allowance
  pausePercent: number // stop NEW rooms at this % of the allowance (decided: 80)
  manualPause: boolean
}

export interface UsageStatus extends UsageSettings {
  pausePointMinutes: number
  open: boolean // may new rooms be created?
  videoAllowed: boolean // may new video sessions start?
  activeVideoSessions: number
}

export interface MeterOptions {
  now?: () => Date
  file?: string | null
  allowanceMinutes?: number
  pausePercent?: number
}

export function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export class UsageMeter {
  private s: UsageSettings
  private sessions = new Map<string, number>() // sessionKey -> last accrued timestamp (ms)
  private now: () => Date
  private file: string | null

  constructor(opts: MeterOptions = {}) {
    this.now = opts.now ?? (() => new Date())
    this.file = opts.file === undefined ? null : opts.file
    this.s = {
      month: monthKey(this.now()),
      usedMinutes: 0,
      allowanceMinutes: opts.allowanceMinutes ?? 5000,
      pausePercent: opts.pausePercent ?? 80,
      manualPause: false,
    }
    this.load()
  }

  private load() {
    if (!this.file || !existsSync(this.file)) return
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<UsageSettings>
      if (saved.month === this.s.month) {
        this.s.usedMinutes = Number(saved.usedMinutes) || 0
      }
      // Owner-chosen settings survive month changes.
      if (Number(saved.allowanceMinutes) > 0) this.s.allowanceMinutes = Number(saved.allowanceMinutes)
      if (Number(saved.pausePercent) > 0 && Number(saved.pausePercent) <= 100) this.s.pausePercent = Number(saved.pausePercent)
      this.s.manualPause = !!saved.manualPause
    } catch {
      // Corrupt file: start from the defaults rather than crash the game server.
    }
  }

  private save() {
    if (!this.file) return
    try {
      writeFileSync(this.file, JSON.stringify(this.s))
    } catch {
      // Read-only disk etc.: the meter still works in memory.
    }
  }

  /** Adds the time every running video session has used since it was last counted. Call often. */
  accrue() {
    const nowMs = this.now().getTime()
    const m = monthKey(this.now())
    if (m !== this.s.month) {
      this.s.month = m
      this.s.usedMinutes = 0 // new month = fresh allowance
    }
    for (const [key, last] of this.sessions) {
      this.s.usedMinutes += Math.max(0, nowMs - last) / 60_000
      this.sessions.set(key, nowMs)
    }
    this.save()
  }

  startVideo(key: string) {
    this.accrue()
    if (!this.sessions.has(key)) this.sessions.set(key, this.now().getTime())
  }

  endVideo(key: string) {
    this.accrue()
    this.sessions.delete(key)
    this.save()
  }

  status(): UsageStatus {
    this.accrue()
    const pausePointMinutes = (this.s.allowanceMinutes * this.s.pausePercent) / 100
    return {
      ...this.s,
      usedMinutes: Math.round(this.s.usedMinutes * 10) / 10,
      pausePointMinutes,
      open: !this.s.manualPause && this.s.usedMinutes < pausePointMinutes,
      videoAllowed: this.s.usedMinutes < this.s.allowanceMinutes,
      activeVideoSessions: this.sessions.size,
    }
  }

  // ---- owner controls (admin page) ----
  setUsedMinutes(n: number) {
    this.accrue()
    this.s.usedMinutes = Math.max(0, n)
    this.save()
  }
  setAllowance(n: number) {
    if (n > 0) this.s.allowanceMinutes = n
    this.save()
  }
  setPausePercent(n: number) {
    if (n > 0 && n <= 100) this.s.pausePercent = n
    this.save()
  }
  setManualPause(p: boolean) {
    this.s.manualPause = p
    this.save()
  }
}
