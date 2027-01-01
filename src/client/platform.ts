/**
 * Hooks the iOS shell fills in before the game mounts. The web build keeps
 * these defaults, which leave browser behavior as it is.
 */
export interface Store {
  get(key: string): string | null
  set(key: string, value: string): void
}

/** The moments worth feeling: damage dealt, a big hit, damage taken and the end of a match. */
export type Haptic = 'hit' | 'crit' | 'hurt' | 'win' | 'lose'

/** Pages on the game's website. */
export type SitePage = 'privacy' | 'support'

export interface Platform {
  native: boolean
  /** The app runs on an iPad, whose windows get layouts of their own. */
  tablet: boolean
  /** The device can play haptics. */
  haptics: boolean
  store: Store
  /** Remember every match setting and the CPU level between launches. */
  rememberSetup: boolean
  haptic(kind: Haptic, strength?: number): void
  /** Scales all haptics; 0 turns them off. */
  hapticLevel(gain: number): void
  /** A match, including its draft, is on screen. */
  inMatch(on: boolean): void
  /** Saves the running match so it survives a reload of the web view. */
  saveMatch(data: string | null): void
  loadMatch(): string | null
  /** Opens a page of the website in the browser. */
  openPage(page: SitePage): void
  /** Counts an event in the website's optional analytics. */
  track(event: string, data?: Record<string, string | number | boolean>): void
  /** Upper bound on canvas pixels per CSS pixel. */
  densityCap: number
  /** Most device pixels a canvas may hold; 0 keeps the renderer's own limit. */
  pixelBudget: number
  /** Lower the canvas density when frames run long. */
  adaptive: boolean
  /** Share of the full particle and blast budget that effects may use. */
  effects: number
}

export const platform: Platform = {
  native: false,
  tablet: false,
  haptics: false,
  store: {
    get: (k) => localStorage.getItem(k),
    set: (k, v) => localStorage.setItem(k, v),
  },
  rememberSetup: false,
  haptic: () => {},
  hapticLevel: () => {},
  inMatch: () => {},
  saveMatch: () => {},
  loadMatch: () => null,
  openPage: (page) => void window.open(`/${page}`, '_blank', 'noopener'),
  track: () => {},
  densityCap: 3,
  pixelBudget: 0,
  adaptive: false,
  effects: 1,
}

let busyUntil = 0
/** Notes that a shot or its aftermath is on screen, so background preparation holds off. */
export function markBusy(ms = 1500) {
  busyUntil = Math.max(busyUntil, performance.now() + ms)
}
export const isBusy = () => performance.now() < busyUntil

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
