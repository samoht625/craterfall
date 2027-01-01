// Imported first by the iOS entry, so every game module sees these settings.
import { platform } from '../client/platform'
import { boot, send } from './bridge'

const values = new Map(Object.entries(boot.store))
let on = true

let match = boot.match
let saved: string | null | undefined
let saveTimer = 0

platform.native = true
platform.tablet = boot.device === 'pad'
platform.haptics = boot.haptics !== false
platform.rememberSetup = true
platform.densityCap = 2
platform.adaptive = true
platform.effects = 0.7
// Keeps a 13-inch iPad near 1.6x; smaller iPads still draw at 2x.
if (platform.tablet) platform.pixelBudget = 3_200_000
platform.store = {
  get: (k) => values.get(k) ?? null,
  set: (k, v) => {
    if (values.get(k) === v) return
    values.set(k, v)
    send({ t: 'store', key: k, value: v })
  },
}
platform.haptic = (kind, strength = 1) => {
  if (on && platform.haptics) send({ t: 'haptic', kind, strength: Math.max(0, Math.min(1, strength)) })
}
platform.hapticLevel = (g) => {
  on = g > 0
  if (platform.haptics) send({ t: 'hapticLevel', level: g })
}
platform.inMatch = (on) => send({ t: 'match', on })
platform.openPage = (page) => send({ t: 'open', page })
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
if (platform.tablet) document.documentElement.dataset.device = 'pad'
