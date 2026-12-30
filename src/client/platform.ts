/**
 * Hooks the iOS shell fills in before the game mounts. The web build keeps
 * these defaults, which leave browser behavior as it is.
 */
export interface Store {
  get(key: string): string | null
  set(key: string, value: string): void
}

export type Haptic =
  // Interface
  | 'tap' | 'tick' | 'detent' | 'limit' | 'select' | 'toggle' | 'open' | 'equip' | 'pick' | 'deploy' | 'warn'
  // Weapons
  | 'fire' | 'launch' | 'burst' | 'zap' | 'laser' | 'snipe' | 'rumble' | 'bounce' | 'pop'
  // Impacts
  | 'boom' | 'nuke' | 'shatter' | 'shock' | 'pulse' | 'splash' | 'crumble' | 'crackle'
  // Tanks
  | 'tread' | 'land' | 'hit' | 'crit' | 'hurt'
  // Match flow
  | 'start' | 'turn' | 'final' | 'heartbeat' | 'win' | 'lose' | 'draw'

/** Continuous textures that follow a shot in flight. */
export type HapticTexture = 'flight' | 'dig' | 'beam' | 'burn'

export interface Platform {
  native: boolean
  store: Store
  /** Remember every match setting and the CPU level between launches. */
  rememberSetup: boolean
  haptic(kind: Haptic, strength?: number): void
  /** Drives a continuous texture; a level of 0 ends it. */
  texture(kind: HapticTexture, level: number): void
  /** Scales all haptics; 0 turns them off. */
  hapticLevel(gain: number): void
  /** A match, including its draft, is on screen. */
  inMatch(on: boolean): void
  /** Saves the running match so it survives a reload of the web view. */
  saveMatch(data: string | null): void
  loadMatch(): string | null
  /** Upper bound on canvas pixels per CSS pixel. */
  densityCap: number
  /** Lower the canvas density when frames run long. */
  adaptive: boolean
  /** Share of the full particle and blast budget that effects may use. */
  effects: number
}

export const platform: Platform = {
  native: false,
  store: {
    get: (k) => localStorage.getItem(k),
    set: (k, v) => localStorage.setItem(k, v),
  },
  rememberSetup: false,
  haptic: () => {},
  texture: () => {},
  hapticLevel: () => {},
  inMatch: () => {},
  saveMatch: () => {},
  loadMatch: () => null,
  densityCap: 3,
  adaptive: false,
  effects: 1,
}

let paused = false
const pauseListeners = new Set<(paused: boolean) => void>()

export const isPaused = () => paused

export function setPaused(p: boolean) {
  if (p === paused) return
  paused = p
  for (const fn of pauseListeners) fn(p)
}

export function onPause(fn: (paused: boolean) => void) {
  pauseListeners.add(fn)
  return () => void pauseListeners.delete(fn)
}
