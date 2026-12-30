// Imported first by the iOS entry, so every game module sees these settings.
import { platform, type Haptic, type HapticTexture } from '../client/platform'
import { boot, send } from './bridge'

const values = new Map(Object.entries(boot.store))
const last = new Map<Haptic, number>()
/** Shortest gap in milliseconds between repeats of one touch. */
const GAP: Record<Haptic, number> = {
  tap: 40, tick: 35, detent: 60, limit: 250, select: 60, toggle: 80, open: 150, equip: 80, pick: 80, deploy: 600, warn: 300,
  fire: 150, launch: 150, burst: 55, zap: 250, laser: 250, snipe: 120, rumble: 700, bounce: 70, pop: 60,
  boom: 90, nuke: 1500, shatter: 150, shock: 200, pulse: 150, splash: 200, crumble: 200, crackle: 300,
  tread: 250, land: 150, hit: 110, crit: 800, hurt: 350,
  start: 1000, turn: 500, final: 1500, heartbeat: 700, win: 2000, lose: 2000, draw: 2000,
}
let gain = 1
let texture: HapticTexture | null = null
let textureAt = 0
let textureLevel = 0
let boomAt = 0
let boomLevel = 0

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
  if (gain === 0) return
  const now = performance.now()
  const s = Math.max(0, Math.min(1, strength))
  if (kind === 'boom') {
    // A clearly bigger blast cuts through the spacing of smaller ones.
    if (now - boomAt < GAP.boom && s < boomLevel + 0.3) return
    boomAt = now
    boomLevel = s
  } else if (now - (last.get(kind) ?? -1e9) < GAP[kind]) return
  last.set(kind, now)
  send({ t: 'haptic', kind, strength: s })
}
platform.texture = (kind, level) => {
  if (gain === 0) return
  const now = performance.now()
  if (level <= 0) {
    if (texture === null) return
    texture = null
    send({ t: 'texture', kind, level: 0 })
    return
  }
  const l = Math.min(1, level)
  const fresh = texture !== kind
  if (!fresh && (now - textureAt < 80 || (Math.abs(l - textureLevel) < 0.06 && now - textureAt < 300))) return
  texture = kind
  textureAt = now
  textureLevel = l
  send({ t: 'texture', kind, level: l })
}
platform.hapticLevel = (g) => {
  gain = g
  if (g === 0) texture = null
  send({ t: 'hapticLevel', level: g })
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
