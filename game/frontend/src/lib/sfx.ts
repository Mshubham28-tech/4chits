// Phase 5 sound effects (DECISIONS.md Phase 0 Round 5: SFX only, no music).
// Generated in the browser with Web Audio - no audio files to license or download.

const KEY = '4chits:muted'
let ctx: AudioContext | null = null
let muted = (() => {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
})()

export function isMuted() {
  return muted
}

export function setMuted(m: boolean) {
  muted = m
  try {
    localStorage.setItem(KEY, m ? '1' : '0')
  } catch {
    // ignore
  }
}

function audio(): AudioContext | null {
  if (muted) return null
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.15, endFreq?: number) {
  const c = audio()
  if (!c) return
  const t0 = c.currentTime + start
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur)
  gain.gain.setValueAtTime(0.0001, t0)
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(gain).connect(c.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

function noise(start: number, dur: number, vol = 0.12) {
  const c = audio()
  if (!c) return
  const t0 = c.currentTime + start
  const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length)
  const src = c.createBufferSource()
  const filter = c.createBiquadFilter()
  const gain = c.createGain()
  filter.type = 'bandpass'
  filter.frequency.value = 2500
  gain.gain.value = vol
  src.buffer = buf
  src.connect(filter).connect(gain).connect(c.destination)
  src.start(t0)
}

/** A chit being flipped over. */
export function playFlip() {
  noise(0, 0.12)
  tone(520, 0.02, 0.08, 'triangle', 0.06, 300)
}

/** Round result: the Chor was caught. */
export function playCaught() {
  tone(523, 0, 0.18, 'sine', 0.16)
  tone(659, 0.12, 0.18, 'sine', 0.16)
  tone(784, 0.24, 0.35, 'sine', 0.16)
}

/** Round result: wrong guess. */
export function playWrong() {
  tone(220, 0, 0.35, 'sawtooth', 0.08, 110)
}

/** Timer tick for the last seconds of the interrogation. */
export function playTick() {
  tone(1000, 0, 0.04, 'square', 0.04)
}

/** The Sipahi must choose now. */
export function playGasp() {
  tone(700, 0, 0.25, 'triangle', 0.12, 250)
}

/** Match finished. */
export function playWin() {
  ;[523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.14, 0.3, 'triangle', 0.15))
}
