// Synthesized singing-bowl bells on the Web Audio clock.
//
// Bells are scheduled ahead on the AudioContext timeline, so they ring on time
// even when the browser throttles JavaScript timers.

type Voice = { when: number; master: GainNode; oscillators: OscillatorNode[] }

type BellShape = { frequency: number; seconds: number; level: number }

const LOW: BellShape = { frequency: 220, seconds: 14, level: 0.5 }
// The interval chime's level is its peak, reached with the volume at 1.
const HIGH: BellShape = { frequency: 660, seconds: 8, level: 0.48 }

// Frequency ratio, relative loudness, and relative ring time of each partial.
// A struck bowl's overtones are inharmonic, and the upper ones die away first.
const PARTIALS = [
  { ratio: 1, level: 1, ring: 1 },
  { ratio: 2.76, level: 0.45, ring: 0.6 },
  { ratio: 5.4, level: 0.2, ring: 0.35 },
  { ratio: 8.93, level: 0.08, ring: 0.2 },
]

let ctx: AudioContext | null = null
let voices: Voice[] = []

// Every interval chime plays through this bus, so a volume change reaches
// chimes that are already scheduled or ringing.
let intervalBus: GainNode | null = null
let intervalVolume = 0.5

/** Set the interval chime volume, from 0 (silent) to 1 (loudest). */
export function setIntervalVolume(volume: number): void {
  intervalVolume = Math.min(1, Math.max(0, volume))
  // Squared, so equal steps of the slider sound like equal steps of loudness.
  if (intervalBus) intervalBus.gain.value = intervalVolume ** 2
}

/** Create or wake the audio context. Call from a tap handler. */
export function unlockAudio(): void {
  if (!ctx) {
    // Lets the bells sound on iOS with the ringer switch set to silent.
    const session = (navigator as { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'playback'
    ctx = new AudioContext()
    intervalBus = ctx.createGain()
    intervalBus.connect(ctx.destination)
    setIntervalVolume(intervalVolume)
  }
  if (ctx.state !== 'running') void ctx.resume().catch(() => {})
}

function strike(shape: BellShape, delaySeconds: number): void {
  if (!ctx || !intervalBus) return
  const when = ctx.currentTime + Math.max(0, delaySeconds)
  const master = ctx.createGain()
  master.gain.value = shape.level
  master.connect(shape === HIGH ? intervalBus : ctx.destination)

  const oscillators: OscillatorNode[] = []
  for (const partial of PARTIALS) {
    const frequency = shape.frequency * partial.ratio
    const end = when + shape.seconds * partial.ring
    const envelope = ctx.createGain()
    envelope.gain.setValueAtTime(0.0001, when)
    envelope.gain.exponentialRampToValueAtTime(partial.level / 2, when + 0.012)
    envelope.gain.exponentialRampToValueAtTime(0.0001, end)
    envelope.connect(master)
    // Two slightly detuned oscillators per partial give the bowl its slow shimmer.
    for (const detune of [0, 0.7 + partial.ratio * 0.15]) {
      const osc = ctx.createOscillator()
      osc.frequency.value = frequency + detune
      osc.connect(envelope)
      osc.start(when)
      osc.stop(end + 0.05)
      oscillators.push(osc)
    }
  }

  const voice: Voice = { when, master, oscillators }
  voices.push(voice)
  oscillators[0].onended = () => {
    master.disconnect()
    voices = voices.filter((v) => v !== voice)
  }
}

/** Ring the low bowl now. */
export function ringLow(): void {
  strike(LOW, 0)
}

/** Ring the interval chime now. */
export function ringInterval(): void {
  strike(HIGH, 0)
}

/**
 * Schedule every bell still ahead in a session: a high chime at each interval
 * mark and the low bowl at the end.
 */
export function scheduleBells(durationMs: number, intervalMs: number, remainingMs: number): void {
  const elapsedMs = durationMs - remainingMs
  if (intervalMs > 0) {
    for (let mark = intervalMs; mark < durationMs; mark += intervalMs) {
      if (mark > elapsedMs) strike(HIGH, (mark - elapsedMs) / 1000)
    }
  }
  strike(LOW, remainingMs / 1000)
}

/**
 * Cancel bells that have not started ringing; a bell already sounding rings out.
 * Returns how many were cancelled.
 */
export function cancelPendingBells(): number {
  if (!ctx) return 0
  const now = ctx.currentTime
  const pending = voices.filter((v) => v.when > now)
  for (const voice of pending) {
    voice.master.disconnect()
    for (const osc of voice.oscillators) {
      osc.onended = null
      try {
        osc.stop()
      } catch {
        // Already stopped.
      }
    }
  }
  voices = voices.filter((v) => v.when <= now)
  return pending.length
}
