import { useCallback, useEffect, useRef, useState } from 'react'
import {
  cancelPendingBells,
  ringInterval,
  ringLow,
  scheduleBells,
  setIntervalVolume,
  unlockAudio,
} from './bells'

const STORAGE_KEY = 'meditation-timer'
const DEFAULTS = { durationMin: 15, intervalMin: 3, intervalVolume: 50 }

type Settings = typeof DEFAULTS
type Status = 'idle' | 'running' | 'paused' | 'done'

function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    const durationMin = Number(saved.durationMin)
    const intervalMin = Number(saved.intervalMin)
    const intervalVolume = Number(saved.intervalVolume)
    return {
      durationMin: durationMin >= 1 ? durationMin : DEFAULTS.durationMin,
      intervalMin: intervalMin >= 0 && saved.intervalMin != null ? intervalMin : DEFAULTS.intervalMin,
      intervalVolume:
        intervalVolume >= 0 && intervalVolume <= 100 && saved.intervalVolume != null
          ? intervalVolume
          : DEFAULTS.intervalVolume,
    }
  } catch {
    return DEFAULTS
  }
}

function formatTime(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

export default function App() {
  const [settings, setSettings] = useState(loadSettings)
  const [status, setStatus] = useState<Status>('idle')
  const [remainingMs, setRemainingMs] = useState(settings.durationMin * 60_000)
  const endAtRef = useRef(0)
  const wakeLockRef = useRef<WakeLockSentinel | null>(null)

  const durationMs = settings.durationMin * 60_000
  const intervalMs = settings.intervalMin * 60_000

  useEffect(() => setIntervalVolume(settings.intervalVolume / 100), [settings.intervalVolume])

  const holdScreenAwake = useCallback(async () => {
    try {
      wakeLockRef.current = (await navigator.wakeLock?.request('screen')) ?? null
    } catch {
      // The browser declined (low battery, unsupported); the timer runs regardless.
    }
  }, [])

  const releaseScreen = useCallback(() => {
    void wakeLockRef.current?.release().catch(() => {})
    wakeLockRef.current = null
  }, [])

  // While running: tick the readout from the wall clock and finish at zero.
  useEffect(() => {
    if (status !== 'running') return
    const tick = () => {
      const left = endAtRef.current - Date.now()
      if (left > 0) {
        setRemainingMs(left)
        return
      }
      setRemainingMs(0)
      setStatus('done')
      releaseScreen()
      // The closing bell is normally already ringing from the audio schedule.
      // If the page was asleep and missed it, ring it on waking.
      if (cancelPendingBells() > 0) ringLow()
    }
    const id = setInterval(tick, 200)

    // Returning to the tab: the audio clock may have stalled while hidden, so
    // rebuild the bell schedule from the wall clock and retake the wake lock.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      unlockAudio()
      void holdScreenAwake()
      const left = endAtRef.current - Date.now()
      if (left > 0) {
        cancelPendingBells()
        scheduleBells(durationMs, intervalMs, left)
      }
      tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [status, durationMs, intervalMs, holdScreenAwake, releaseScreen])

  const begin = (fromMs: number, openingBell: boolean) => {
    unlockAudio()
    cancelPendingBells()
    if (openingBell) ringLow()
    scheduleBells(durationMs, intervalMs, fromMs)
    endAtRef.current = Date.now() + fromMs
    setRemainingMs(fromMs)
    setStatus('running')
    void holdScreenAwake()
  }

  const pause = () => {
    cancelPendingBells()
    setRemainingMs(Math.max(0, endAtRef.current - Date.now()))
    setStatus('paused')
    releaseScreen()
  }

  const reset = () => {
    cancelPendingBells()
    setRemainingMs(durationMs)
    setStatus('idle')
    releaseScreen()
  }

  const save = (next: Settings) => {
    setSettings(next)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }

  const updateSetting = (key: 'durationMin' | 'intervalMin', value: number) => {
    const next = { ...settings, [key]: value }
    save(next)
    setRemainingMs(next.durationMin * 60_000)
    setStatus('idle')
  }

  // Sound the chime when the slider is let go, so the new level can be heard.
  const previewInterval = () => {
    unlockAudio()
    ringInterval()
  }

  const primary =
    status === 'running'
      ? { label: 'Pause', action: pause }
      : status === 'paused'
        ? { label: 'Resume', action: () => begin(remainingMs, false) }
        : { label: 'Start', action: () => begin(durationMs, true) }

  const inSession = status === 'running' || status === 'paused'

  return (
    <main className={`app ${status}`}>
      <div className="readout" role="timer" aria-live="off">
        {formatTime(remainingMs)}
      </div>

      <div className="controls">
        <button className="primary" onClick={primary.action}>
          {primary.label}
        </button>
        <button className="secondary" onClick={reset} disabled={status === 'idle'}>
          Reset
        </button>
      </div>

      <div className="settings">
        <MinutesField
          label="Length"
          value={settings.durationMin}
          min={1}
          disabled={inSession}
          onChange={(v) => updateSetting('durationMin', v)}
        />
        <MinutesField
          label="Interval"
          value={settings.intervalMin}
          min={0}
          disabled={inSession}
          onChange={(v) => updateSetting('intervalMin', v)}
        />
        <label className="field volume">
          <span className="field-label">Interval volume</span>
          <input
            type="range"
            min={0}
            max={100}
            value={settings.intervalVolume}
            onChange={(e) => save({ ...settings, intervalVolume: Number(e.target.value) })}
            onPointerUp={previewInterval}
            onKeyUp={(e) => {
              if (/^(Arrow|Home|End|Page)/.test(e.key)) previewInterval()
            }}
          />
        </label>
      </div>
    </main>
  )
}

const MAX_MINUTES = 600

function MinutesField(props: {
  label: string
  value: number
  min: number
  disabled: boolean
  onChange: (value: number) => void
}) {
  const { label, value, min, disabled, onChange } = props
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])

  const commit = (next: number) => {
    if (Number.isFinite(next)) onChange(Math.min(MAX_MINUTES, Math.max(min, Math.round(next))))
  }

  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="stepper">
        <button
          type="button"
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={disabled || value <= min}
          onClick={() => commit(value - 1)}
        >
          −
        </button>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={draft}
          disabled={disabled}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const text = e.target.value.replace(/\D/g, '')
            setDraft(text)
            if (text !== '' && Number(text) >= min) commit(Number(text))
          }}
          onBlur={() => setDraft(String(value))}
        />
        <button
          type="button"
          aria-label={`Increase ${label.toLowerCase()}`}
          disabled={disabled || value >= MAX_MINUTES}
          onClick={() => commit(value + 1)}
        >
          +
        </button>
      </span>
      <span className="field-unit">{value === 0 && min === 0 ? 'off' : 'min'}</span>
    </label>
  )
}
