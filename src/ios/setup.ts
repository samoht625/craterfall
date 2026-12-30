// Imported first by the iOS entry, so every game module sees these settings.
import { platform, type Haptic } from '../client/platform'
import { boot, send } from './bridge'

const values = new Map(Object.entries(boot.store))
const last = new Map<Haptic, number>()
const GAP: Record<Haptic, number> = { tap: 40, tick: 45, select: 60, fire: 150, boom: 110, hit: 120, hurt: 200, win: 500, warn: 300 }

let match = boot.match
let saved: string | null | undefined
let saveTimer = 0

platform.native = true
platform.rememberSetup = true
platform.densityCap = 2
platform.adaptive = true
platform.effects = 0.7
platform.store = {
  get: (k) => values.get(k) ?? null,
  set: (k, v) => {
    if (values.get(k) === v) return
    values.set(k, v)
    send({ t: 'store', key: k, value: v })
  },
}
platform.haptic = (kind, strength = 1) => {
  const now = performance.now()
  if (now - (last.get(kind) ?? -1e9) < GAP[kind]) return
  last.set(kind, now)
  send({ t: 'haptic', kind, strength: Math.max(0, Math.min(1, strength)) })
}
platform.inMatch = (on) => send({ t: 'match', on })
platform.saveMatch = (data) => {
  saved = data
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    if (saved !== undefined) send({ t: 'save', data: saved })
    saved = undefined
  }, 150)
}
/** Sends a pending match save at once. */
export function flushMatch() {
  if (saved === undefined) return
  clearTimeout(saveTimer)
  send({ t: 'save', data: saved })
  saved = undefined
}

platform.loadMatch = () => {
  const m = match
  match = null
  return m
}

document.documentElement.dataset.native = 'ios'
