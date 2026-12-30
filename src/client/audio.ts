import type { BlastStyle } from '../shared/sim'
import { isPaused, onPause, platform, type Haptic } from './platform'
import { onSettings, settings, updateSettings } from './settings'
import { Engine, type PlayOpts } from './sound/engine'
import { themeOf, type Theme } from './sound/music'
import type { Loop, Sfx } from './sound/sfx'

export type { Sfx }

/** The touch that goes with each sound. */
const FEEL: Partial<Record<Sfx, Haptic>> = {
  click: 'tap', select: 'select', back: 'tap', toggle: 'toggle', deny: 'warn', open: 'open', equip: 'equip', pick: 'pick', deploy: 'deploy',
  tommy: 'burst', zap: 'zap', laser: 'laser', sniper: 'snipe', rumble: 'rumble', bounce: 'bounce', pop: 'pop', rocket: 'launch', charge: 'pulse',
  move: 'tread', land: 'land', crumble: 'crumble',
  turn: 'turn', final: 'final', start: 'start', win: 'win', lose: 'lose', draw: 'draw', big: 'crit', star: 'tick',
}

const AMBIENCE: Record<string, Loop> = {
  highland: 'forest', redwoods: 'forest', autumn: 'forest', sakura: 'forest', mesa: 'wind', ruins: 'wind', arctic: 'wind', antarctica: 'wind',
  volcanic: 'lava', tropical: 'surf', hawaii: 'surf', sanfrancisco: 'surf', twilight: 'night', alien: 'drone',
}

const WARM: Sfx[] = ['click', 'select', 'deploy', 'whoosh', 'start', 'cannon', 'boomM', 'boomS', 'boomL', 'hit', 'score', 'turn', 'move', 'tick', 'equip', 'pick', 'enemy']

/** Sound, touch and weight of a blast. */
export function blastFeel(r: number, style: BlastStyle = 'fire'): { sfx: Sfx; feel: Haptic; weight: number } {
  const weight = Math.max(0.15, Math.min(1, r / 70))
  switch (style) {
    case 'nuke':
      return { sfx: 'nuke', feel: 'nuke', weight: 1 }
    case 'ice':
      return { sfx: 'ice', feel: 'shatter', weight }
    case 'electric':
      return { sfx: 'shock', feel: 'shock', weight }
    case 'plasma':
      return { sfx: 'plasma', feel: 'pulse', weight }
    case 'acid':
      return { sfx: 'acid', feel: 'splash', weight }
    case 'water':
      return { sfx: 'splash', feel: 'splash', weight }
    case 'dirt':
      return { sfx: 'dirt', feel: 'crumble', weight }
    case 'firework':
      return { sfx: 'firework', feel: 'crackle', weight }
    case 'tiny':
      return { sfx: 'boomS', feel: 'boom', weight: Math.min(weight, 0.25) }
    case 'fire':
      return { sfx: r < 18 ? 'boomS' : r < 48 ? 'boomM' : 'boomL', feel: 'boom', weight }
    default: {
      const never: never = style
      return never
    }
  }
}

/** Stereo position of a point across the 960-wide battlefield. */
export const panAt = (x: number) => Math.max(-0.7, Math.min(0.7, (x / 480 - 1) * 0.7))

class Audio {
  private ctx: AudioContext | null = null
  private engine: Engine | null = null
  private theme: Theme | null = null
  private energy = 0.3
  private beds: [Loop, number][] = []
  private muffled = false
  private combo = 0
  private comboAt = 0

  constructor() {
    onPause((p) => {
      if (!this.ctx) return
      if (p) {
        this.engine?.endLoops()
        void this.ctx.suspend().catch(() => {})
      } else this.unlock()
    })
    onSettings(() => this.apply())
  }

  get muted() {
    return settings().muted
  }

  setMuted(m: boolean) {
    updateSettings({ muted: m })
    if (!m) this.unlock()
  }

  unlock() {
    if (isPaused()) return
    // The iOS app opens its audio output only once sound is wanted.
    if (platform.native && this.muted && !this.ctx) return
    if (!this.ctx) {
      const AC = window.AudioContext
      if (!AC) return
      try {
        this.ctx = new AC({ latencyHint: 'interactive' })
      } catch {
        return
      }
      this.engine = new Engine(this.ctx)
      this.engine.warm(WARM)
      this.apply()
    }
    if (platform.native) {
      // iOS reports 'interrupted' after a call or another app takes the audio session.
      if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') void this.ctx.resume().catch(() => {})
    } else if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
  }

  private apply() {
    const e = this.engine
    if (!e) return
    const s = settings()
    const on = s.muted ? 0 : 1
    const music = (on * s.music) / 100
    e.setLevels((on * s.sfx) / 100, music * 0.9)
    if (music > 0) {
      e.score(this.theme, this.energy)
      e.music.muffle(this.muffled)
    } else e.score(null)
    for (let i = 0; i < 2; i++) {
      const b = music > 0 ? this.beds[i] : undefined
      e.loop(`bed${i}`, b?.[0] ?? 'wind', b?.[1] ?? 0, 1, 0, true)
    }
  }

  private get live() {
    return !this.muted && this.ctx?.state === 'running' ? this.engine : null
  }

  /** Plays a sound with its matching touch. */
  play(name: Sfx, o?: PlayOpts) {
    const feel = FEEL[name]
    if (feel) platform.haptic(feel, o?.vol ?? 1)
    this.sound(name, o)
  }

  /** Plays a sound alone. */
  sound(name: Sfx, o?: PlayOpts) {
    if (settings().sfx > 0) this.live?.play(name, o)
  }

  explode(r: number, style: BlastStyle = 'fire', x = 480) {
    const f = blastFeel(r, style)
    platform.haptic(f.feel, f.weight)
    const e = this.live
    if (!e || settings().sfx === 0) return
    const pitched = f.sfx === 'boomS' || f.sfx === 'boomM' || f.sfx === 'boomL' || f.sfx === 'nuke'
    const played = e.play(f.sfx, { pan: panAt(x), vol: 0.65 + f.weight * 0.35, rate: pitched ? 1.08 - f.weight * 0.16 : 1.25 - f.weight * 0.45 })
    if (played && f.weight > 0.5) e.dip(f.weight * 0.6, f.sfx === 'nuke' ? 2.5 : 0.3 + f.weight * 0.5)
  }

  /** A chime that climbs as hits chain together. */
  score(x = 480) {
    const now = performance.now()
    this.combo = now - this.comboAt < 1500 ? Math.min(this.combo + 1, 9) : 0
    this.comboAt = now
    const steps = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16]
    this.sound('score', { pan: panAt(x), rate: 2 ** (steps[this.combo] / 12) })
  }

  loop(slot: string, name: Loop, level: number, rate = 1, x = 480) {
    if (level > 0 && settings().sfx === 0) return
    this.live?.loop(slot, name, level, rate, panAt(x))
  }

  /** Sets the music and ambience for a scene: 'menu', a biome id, or silence. */
  scene(where: string | null, weather?: Loop) {
    if (where === null) {
      this.theme = null
      this.beds = []
    } else if (where === 'menu') {
      this.theme = 'menu'
      this.energy = 0.3
      this.beds = []
    } else {
      this.theme = themeOf(where)
      this.energy = 0.35
      this.beds = [[AMBIENCE[where] ?? 'wind', 0.16]]
      if (weather) this.beds.push([weather, 0.14])
    }
    this.muffled = false
    this.apply()
  }

  /** Lets the music fade for a closing fanfare. */
  endScore() {
    this.theme = null
    this.apply()
  }

  setEnergy(v: number) {
    this.energy = v
    this.engine?.music.setEnergy(v)
  }

  muffle(on: boolean) {
    this.muffled = on
    this.engine?.music.muffle(on)
  }
}

export const audio = new Audio()
