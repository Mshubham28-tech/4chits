import { useEffect, useMemo, useRef, useState } from 'react'
import type { Phase, Role } from '../lib/socket'
import './motion.css'

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** A chit that flips from "?" to the role when it becomes visible. */
export function ChitCard({ role, label, sub }: { role: Role | null; label: string; sub: string }) {
  return (
    <div className={`flip${role ? ' is-shown' : ''}`}>
      <div className="flip-inner">
        <div className="flip-face chit hidden">?</div>
        <div className={`flip-face flip-back chit shown ${role ?? 'mantri'}`}>
          {label}
          <span className="pts">{sub}</span>
        </div>
      </div>
    </div>
  )
}

/** Counts smoothly from the old number to the new one, with a little bump. */
export function AnimatedNumber({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const [bump, setBump] = useState(0)
  const from = useRef(value)

  useEffect(() => {
    if (from.current === value) return
    if (prefersReducedMotion()) {
      from.current = value
      setShown(value)
      return
    }
    const start = from.current
    const t0 = performance.now()
    let raf = 0
    setBump((b) => b + 1)
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / 900)
      const eased = 1 - Math.pow(1 - p, 3)
      setShown(Math.round(start + (value - start) * eased))
      if (p < 1) raf = requestAnimationFrame(step)
      else from.current = value
    }
    raf = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(raf)
      from.current = value
    }
  }, [value])

  return (
    <span key={bump} className={bump ? 'score-bump' : undefined}>
      {shown}
    </span>
  )
}

/** Round progress ring with the seconds in the middle; pulses in the last 10 seconds. */
export function TimerRing({ seconds, fraction }: { seconds: number; fraction: number }) {
  const r = 26
  const c = 2 * Math.PI * r
  const f = Math.max(0, Math.min(1, fraction))
  return (
    <div className={`timer-ring${seconds <= 10 ? ' urgent' : ''}`} aria-label={`${seconds} seconds left`}>
      <svg viewBox="0 0 64 64">
        <circle className="track" cx="32" cy="32" r={r} fill="none" strokeWidth="6" />
        <circle className="bar" cx="32" cy="32" r={r} fill="none" strokeWidth="6" strokeDasharray={c} strokeDashoffset={c * (1 - f)} />
      </svg>
      <div className="num">{seconds}</div>
    </div>
  )
}

const COLORS = ['#e8b64f', '#6b3fa0', '#8b5fc0', '#f1e9fb', '#b3261e', '#1b7a3a']

/** Falling confetti, shown once each time it is mounted. */
export function Confetti({ pieces = 44, ms = 3500 }: { pieces?: number; ms?: number }) {
  const [done, setDone] = useState(false)
  const items = useMemo(
    () =>
      Array.from({ length: pieces }, () => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.9,
        dur: 2 + Math.random() * 1.8,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        skew: Math.random() * 40 - 20,
      })),
    [pieces],
  )
  useEffect(() => {
    const t = setTimeout(() => setDone(true), ms)
    return () => clearTimeout(t)
  }, [ms])
  if (done) return null
  return (
    <div className="confetti" aria-hidden="true">
      {items.map((p, i) => (
        <i
          key={i}
          style={{ left: `${p.left}%`, background: p.color, animationDuration: `${p.dur}s`, animationDelay: `${p.delay}s`, transform: `skew(${p.skew}deg)` }}
        />
      ))}
    </div>
  )
}

function bannerText(phase: Phase, round: number, suddenDeath: boolean, correct?: boolean): { big: string; small?: string } | null {
  switch (phase) {
    case 'reveal_raja':
      return { big: suddenDeath ? 'Sudden death!' : `Round ${round}`, small: 'The chits are dealt!' }
    case 'reveal_mantri':
      return { big: 'The Raja is revealed', small: 'Mantri, you’re up!' }
    case 'interrogation':
      return { big: 'Interrogation!', small: 'Mantri, find the Chor' }
    case 'accuse_grace':
      return { big: 'Time’s up!', small: 'Mantri must choose now' }
    case 'round_result':
      return correct ? { big: 'Chor caught!', small: 'Mantri judged well' } : { big: 'The Chor escaped!', small: 'Wrong judgement' }
    case 'match_over':
      return { big: 'Match over!' }
  }
}

/** Big announcement that pops in whenever the game moves to a new step. */
export function PhaseBanner({ phase, round, suddenDeath, correct }: { phase: Phase; round: number; suddenDeath: boolean; correct?: boolean }) {
  const key = `${round}-${phase}`
  const [visibleKey, setVisibleKey] = useState<string | null>(key)
  useEffect(() => {
    setVisibleKey(key)
    const t = setTimeout(() => setVisibleKey(null), 1800)
    return () => clearTimeout(t)
  }, [key])
  const text = bannerText(phase, round, suddenDeath, correct)
  if (visibleKey !== key || !text) return null
  return (
    <div className="phase-banner" aria-live="polite">
      <div key={key}>
        <div className="big">{text.big}</div>
        {text.small && <div className="small">{text.small}</div>}
      </div>
    </div>
  )
}
