import { useSyncExternalStore } from 'react'
import { platform } from './platform'

export type HapticLevel = 'off' | 'light' | 'full'

/** Player preferences for sound, touch and motion. */
export interface Settings {
  muted: boolean
  /** Sound effects volume, 0 to 100. */
  sfx: number
  /** Music and ambience volume, 0 to 100. */
  music: number
  haptics: HapticLevel
  /** Camera shake, punch-ins and slow motion. */
  motion: boolean
}

const KEY = 'craterfall-settings'

function defaults(): Settings {
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  return { muted: false, sfx: 100, music: platform.native ? 60 : 40, haptics: 'full', motion: !calm }
}

const volume = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : d)

function load(): Settings {
  const d = defaults()
  let raw: Partial<Settings> = {}
  try {
    raw = JSON.parse(platform.store.get(KEY) ?? '{}') ?? {}
  } catch {
    // Unreadable preferences fall back to the defaults.
  }
  return {
    muted: platform.store.get('craterfall-muted') === '1',
    sfx: volume(raw.sfx, d.sfx),
    music: volume(raw.music, d.music),
    haptics: raw.haptics === 'off' || raw.haptics === 'light' ? raw.haptics : d.haptics,
    motion: typeof raw.motion === 'boolean' ? raw.motion : d.motion,
  }
}

let current = load()
const listeners = new Set<() => void>()

export const settings = () => current
/** Strength of haptic feedback, 0 when it is off. */
const hapticGain = () => (current.haptics === 'off' ? 0 : current.haptics === 'light' ? 0.6 : 1)
platform.hapticLevel(hapticGain())

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  platform.hapticLevel(hapticGain())
  const { muted, ...rest } = current
  platform.store.set('craterfall-muted', muted ? '1' : '0')
  platform.store.set(KEY, JSON.stringify(rest))
  for (const fn of listeners) fn()
}

export function onSettings(fn: () => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

export const useSettings = () => useSyncExternalStore(onSettings, settings)
