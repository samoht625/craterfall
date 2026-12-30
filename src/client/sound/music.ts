import { bell, buf, finish, hz, noise, rand, RATE, reseed, tone, type Buf } from './dsp'

/** Generative score: pre-rendered instruments played by a look-ahead sequencer. */

type Inst = 'pad' | 'pluck' | 'keys' | 'bell' | 'bass' | 'strings' | 'flute'
type Drum = 'kick' | 'snare' | 'hat' | 'taiko' | 'shaker' | 'tom'

const INST: Record<Inst, { roots: number[]; make: (f: number) => Buf }> = {
  pad: {
    roots: [48, 60],
    make: (f) => {
      const b = buf(4)
      for (const d of [0.994, 1, 1.006]) tone(b, { f0: f * d, dur: 4, wave: 'saw', vol: 0.3, a: 0.9, hold: 1.6, k: 2.5, lp: [f * 4, f * 2.5] })
      tone(b, { f0: f * 2, dur: 4, vol: 0.15, a: 1.2, hold: 1.2, k: 2.5 })
      return finish(b, 0.8)
    },
  },
  strings: {
    roots: [48, 60],
    make: (f) => {
      const b = buf(0.5)
      for (const d of [0.995, 1.005]) tone(b, { f0: f * d, dur: 0.5, wave: 'saw', vol: 0.4, a: 0.015, hold: 0.08, k: 4, lp: [f * 8, f * 2.5] })
      return finish(b, 0.8)
    },
  },
  pluck: {
    roots: [60, 72],
    make: (f) => {
      // Karplus-Strong string.
      const b = buf(1.6)
      const n = Math.max(2, Math.round(RATE / f))
      const line = new Float32Array(n)
      let prev = 0
      for (let i = 0; i < n; i++) line[i] = prev = prev * 0.5 + rand(-1, 1) * 0.5
      for (let i = 0; i < b.length; i++) {
        const j = i % n
        const v = line[j]
        line[j] = (v + line[(i + 1) % n]) * 0.4985
        b[i] = v
      }
      return finish(b, 0.8)
    },
  },
  keys: {
    roots: [60, 72],
    make: (f) => {
      const b = buf(1.8)
      tone(b, { f0: f, dur: 1.8, vol: 0.7, a: 0.004, k: 4.5, fm: [1, 1.6] })
      tone(b, { f0: f * 2, dur: 0.6, vol: 0.15, a: 0.003, k: 6 })
      return finish(b, 0.8)
    },
  },
  bell: {
    roots: [72, 84],
    make: (f) => {
      const b = buf(2)
      bell(b, 0, f, 2, 0.7)
      return finish(b, 0.7)
    },
  },
  flute: {
    roots: [72, 84],
    make: (f) => {
      const b = buf(1.4)
      tone(b, { f0: f, dur: 1.4, vol: 0.7, a: 0.08, hold: 0.5, k: 3, vib: [5, 0.005] })
      tone(b, { f0: f * 2, dur: 1.2, vol: 0.12, a: 0.1, hold: 0.4, k: 3 })
      noise(b, { dur: 1.2, filter: 'band', f0: f * 2, q: 4, vol: 0.15, a: 0.05, k: 3 })
      return finish(b, 0.7)
    },
  },
  bass: {
    roots: [36, 48],
    make: (f) => {
      const b = buf(1)
      tone(b, { f0: f, dur: 1, vol: 0.8, a: 0.008, hold: 0.15, k: 3.5, drive: 1.5 })
      tone(b, { f0: f, dur: 0.8, wave: 'saw', vol: 0.5, a: 0.008, k: 4, lp: [f * 10, f * 3] })
      return finish(b, 0.85)
    },
  },
}

const DRUMS: Record<Drum, () => Buf> = {
  kick: () => {
    const b = buf(0.4)
    tone(b, { f0: 150, f1: 48, dur: 0.38, curve: 4, vol: 1, k: 4.5, drive: 1.5 })
    noise(b, { dur: 0.02, f0: 3000, vol: 0.4, k: 5 })
    return finish(b)
  },
  snare: () => {
    const b = buf(0.3)
    noise(b, { dur: 0.28, filter: 'band', f0: 2400, f1: 1500, vol: 1, k: 5 })
    tone(b, { f0: 230, f1: 170, dur: 0.12, vol: 0.6, k: 5 })
    return finish(b)
  },
  hat: () => {
    const b = buf(0.08)
    noise(b, { dur: 0.07, filter: 'high', f0: 5500, vol: 1, k: 6 })
    return finish(b, 0.6)
  },
  shaker: () => {
    const b = buf(0.12)
    noise(b, { dur: 0.11, filter: 'high', f0: 4500, vol: 1, a: 0.03, k: 5 })
    return finish(b, 0.5)
  },
  taiko: () => {
    const b = buf(1.1)
    tone(b, { f0: 130, f1: 62, dur: 1, curve: 5, vol: 1, k: 4.5, drive: 1.8 })
    tone(b, { f0: 190, f1: 120, dur: 0.3, vol: 0.3, k: 5 })
    noise(b, { dur: 0.4, f0: 900, f1: 150, vol: 0.6, k: 5 })
    return finish(b)
  },
  tom: () => {
    const b = buf(0.5)
    tone(b, { f0: 200, f1: 110, dur: 0.45, curve: 4, vol: 1, k: 5, drive: 1.3 })
    noise(b, { dur: 0.1, f0: 1500, f1: 300, vol: 0.4, k: 5 })
    return finish(b)
  },
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11]
const MINOR = [0, 2, 3, 5, 7, 8, 10]
const DORIAN = [0, 2, 3, 5, 7, 9, 10]
const LYDIAN = [0, 2, 4, 6, 7, 9, 11]
const PHRYGIAN = [0, 1, 4, 5, 7, 8, 10]
const MIXO = [0, 2, 4, 5, 7, 9, 10]

export type Theme = 'menu' | 'pastoral' | 'desert' | 'frost' | 'ember' | 'island' | 'blossom' | 'dusk' | 'cosmic' | 'city'

interface Score {
  bpm: number
  root: number
  scale: number[]
  /** Scale degree of each bar's chord. */
  prog: number[]
  lead: Inst
  comp: Inst
  /** 16-step patterns; 'x' hits, 'o' hits softly. */
  arp: string
  kick: string
  perc: string
  percKind: Drum
  low: Drum
}

const SCORES: Record<Theme, Score> = {
  menu: { bpm: 84, root: 50, scale: DORIAN, prog: [0, 6, 3, 4, 0, 2, 6, 4], lead: 'keys', comp: 'pluck', arp: 'x.o.x.o.x.o.x.oo', kick: 'x.......o.......', perc: '....o.......o...', percKind: 'tom', low: 'taiko' },
  pastoral: { bpm: 96, root: 55, scale: MAJOR, prog: [0, 4, 5, 3, 0, 2, 3, 4], lead: 'flute', comp: 'pluck', arp: 'x..o..x.o.x..o..', kick: 'x.....o.x.......', perc: '....x.......x..o', percKind: 'tom', low: 'kick' },
  desert: { bpm: 100, root: 52, scale: PHRYGIAN, prog: [0, 1, 0, 6, 0, 1, 3, 1], lead: 'flute', comp: 'pluck', arp: 'x.ox..x.o.x.ox..', kick: 'x..o..x...o.x...', perc: '..o...o...o.o.x.', percKind: 'tom', low: 'taiko' },
  frost: { bpm: 88, root: 57, scale: MINOR, prog: [0, 5, 2, 6, 0, 3, 5, 4], lead: 'bell', comp: 'keys', arp: 'x...o.o.x...o...', kick: 'x.......x..o....', perc: '....o.......o...', percKind: 'snare', low: 'kick' },
  ember: { bpm: 112, root: 50, scale: MINOR, prog: [0, 0, 5, 6, 0, 0, 3, 4], lead: 'strings', comp: 'strings', arp: 'x.oox.oox.oox.oo', kick: 'x..x..x.x..x..x.', perc: '....x..o....x.oo', percKind: 'tom', low: 'taiko' },
  island: { bpm: 104, root: 53, scale: MAJOR, prog: [0, 3, 4, 3, 5, 3, 1, 4], lead: 'keys', comp: 'pluck', arp: 'x..x..x...x.x...', kick: 'x...x...x...x...', perc: '...o..x....o..x.', percKind: 'tom', low: 'kick' },
  blossom: { bpm: 90, root: 52, scale: [0, 2, 4, 7, 9], prog: [0, 3, 4, 2, 0, 3, 1, 4], lead: 'flute', comp: 'pluck', arp: 'x.o.x...o.x.o...', kick: 'x.......x.o.....', perc: '......o.......o.', percKind: 'tom', low: 'taiko' },
  dusk: { bpm: 92, root: 52, scale: MINOR, prog: [0, 5, 3, 4, 0, 5, 6, 4], lead: 'keys', comp: 'pluck', arp: 'x.o.o.x.o.o.x.o.', kick: 'x.....x...o.....', perc: '....x.......x...', percKind: 'snare', low: 'taiko' },
  cosmic: { bpm: 100, root: 54, scale: LYDIAN, prog: [0, 1, 0, 1, 5, 4, 1, 4], lead: 'bell', comp: 'keys', arp: 'xooxoo.xooxoo.xo', kick: 'x.....x...x.....', perc: '....x.......x..o', percKind: 'snare', low: 'kick' },
  city: { bpm: 98, root: 53, scale: MIXO, prog: [0, 6, 3, 0, 1, 4, 0, 4], lead: 'keys', comp: 'keys', arp: 'x..o..x...o.x...', kick: 'x......ox.x.....', perc: '....x.......x...', percKind: 'snare', low: 'kick' },
}

const BY_BIOME: Record<string, Theme> = {
  highland: 'pastoral', redwoods: 'pastoral', autumn: 'dusk', mesa: 'desert', ruins: 'desert', arctic: 'frost', antarctica: 'frost',
  volcanic: 'ember', tropical: 'island', hawaii: 'island', sakura: 'blossom', twilight: 'dusk', alien: 'cosmic', sanfrancisco: 'city',
}
export const themeOf = (biome: string): Theme => BY_BIOME[biome] ?? 'pastoral'

const RHYTHMS = ['x...x.x.x.......', 'x.....x...x.x...', '..x.x...x.......', 'x..x..x.....x...', 'x.......x...x...', '....x.x.x..x....']

const RECIPES = new Map<string, () => Buf>([
  ...(Object.keys(INST) as Inst[]).flatMap((i) => INST[i].roots.map((r): [string, () => Buf] => [i + r, () => INST[i].make(hz(r))])),
  ...(Object.keys(DRUMS) as Drum[]).map((d): [string, () => Buf] => [d, DRUMS[d]]),
])

/** Keys of every instrument sample. */
export const instrumentKeys = () => [...RECIPES.keys()]

export function renderInstrument(key: string): Buf {
  reseed(key.length * 131 + key.charCodeAt(1))
  return RECIPES.get(key)!()
}

export class Music {
  private out: GainNode
  private send: GainNode
  private bus: GainNode
  private tone: BiquadFilterNode
  private bank = new Map<string, AudioBuffer>()
  private timer = 0
  private theme: Theme | null = null
  private next: Theme | null = null
  private step = 0
  private at = 0
  private energy = 0
  private target = 0
  private motif: number[] = []
  private rhythm = RHYTHMS[0]
  private seed = 1
  private faded = 0

  constructor(private ctx: BaseAudioContext, dest: AudioNode, verb: AudioNode) {
    this.out = ctx.createGain()
    this.out.gain.value = 0
    this.tone = ctx.createBiquadFilter()
    this.tone.type = 'lowpass'
    this.tone.frequency.value = 9000
    this.bus = ctx.createGain()
    this.bus.connect(this.tone).connect(this.out).connect(dest)
    this.send = ctx.createGain()
    this.send.gain.value = 0.35
    this.out.connect(this.send).connect(verb)
  }

  private buffer(key: string, make: () => Buf) {
    let b = this.bank.get(key)
    if (!b) {
      reseed(key.length * 131 + key.charCodeAt(1))
      const d = make()
      b = this.ctx.createBuffer(1, d.length, RATE)
      b.copyToChannel(d, 0)
      this.bank.set(key, b)
    }
    return b
  }

  private voice(b: AudioBuffer, t: number, vol: number, rate = 1, len = 0, pan = 0) {
    const s = this.ctx.createBufferSource()
    s.buffer = b
    s.playbackRate.value = rate
    const g = this.ctx.createGain()
    g.gain.value = vol
    s.connect(g)
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner()
      p.pan.value = pan
      g.connect(p).connect(this.bus)
    } else g.connect(this.bus)
    s.start(t)
    if (len > 0 && len < b.duration / rate) {
      g.gain.setValueAtTime(vol, t + len)
      g.gain.linearRampToValueAtTime(0, t + len + 0.25)
      s.stop(t + len + 0.3)
    }
  }

  private note(i: Inst, midi: number, t: number, vol: number, len = 0, pan = 0) {
    const { roots, make } = INST[i]
    const r = Math.abs(midi - roots[0]) <= Math.abs(midi - roots[1]) ? roots[0] : roots[1]
    // A plucked string's pitch is rounded to whole samples.
    const actual = i === 'pluck' ? RATE / (Math.round(RATE / hz(r)) + 0.5) : hz(r)
    this.voice(this.buffer(i + r, () => make(hz(r))), t, vol, hz(midi) / actual, len, pan)
  }

  private drum(d: Drum, t: number, vol: number, rate = 1) {
    this.voice(this.buffer(d, DRUMS[d]), t, vol, rate)
  }

  private rnd() {
    this.seed = (this.seed * 16807) % 2147483647
    return this.seed / 2147483647
  }

  has(key: string) {
    return this.bank.has(key)
  }

  /** Keeps a sample rendered ahead of time. */
  store(key: string, d: Buf) {
    this.buffer(key, () => d)
  }

  private fadeOut(sec: number) {
    const now = this.ctx.currentTime
    this.out.gain.cancelScheduledValues(now)
    this.out.gain.setTargetAtTime(0, now, sec / 4)
    this.faded = now + sec
  }

  /** Switches the score; null fades out. */
  play(theme: Theme | null, energy = 0.3) {
    this.target = energy
    if (theme === this.next) return
    this.next = theme
    if (!theme) return this.fadeOut(1.2)
    if (this.theme && this.theme !== theme) this.fadeOut(0.5)
    else this.begin(theme)
    if (!this.timer) this.timer = setInterval(() => this.pump(), 60) as unknown as number
  }

  setLevel(v: number) {
    this.send.gain.setTargetAtTime(v > 0 ? 0.35 : 0, this.ctx.currentTime, 0.05)
  }

  /** 0 is calm, 1 is full drive. */
  setEnergy(e: number) {
    this.target = e
  }

  /** Muffles the score, as behind a menu. */
  muffle(on: boolean) {
    this.tone.frequency.setTargetAtTime(on ? 700 : 9000, this.ctx.currentTime, 0.15)
  }

  private begin(theme: Theme) {
    this.theme = theme
    this.step = 0
    this.energy = this.target
    this.seed = 1 + Math.floor(Math.random() * 99991)
    this.compose()
    this.at = this.ctx.currentTime + 0.1
    const now = this.ctx.currentTime
    this.out.gain.cancelScheduledValues(now)
    this.out.gain.setValueAtTime(0, now)
    this.out.gain.linearRampToValueAtTime(1, now + 1.5)
  }

  private compose() {
    this.rhythm = RHYTHMS[Math.floor(this.rnd() * RHYTHMS.length)]
    let d = [0, 2, 4][Math.floor(this.rnd() * 3)]
    this.motif = []
    for (let i = 0; i < 8; i++) {
      this.motif.push(d)
      d = Math.max(-2, Math.min(7, d + [-2, -1, -1, 1, 1, 2, 3][Math.floor(this.rnd() * 7)]))
    }
  }

  private stop() {
    clearInterval(this.timer)
    this.timer = 0
  }

  private pump() {
    if (this.ctx.state !== 'running') return
    this.schedule(this.ctx.currentTime + 0.25)
  }

  /** Schedules every step up to `until`. */
  schedule(until: number) {
    const now = this.ctx.currentTime
    if (this.next !== this.theme) {
      if (now < this.faded && this.theme) return
      if (!this.next) {
        this.theme = null
        this.stop()
        return
      }
      this.begin(this.next)
    }
    if (!this.theme) return
    if (this.at < now - 0.2) this.at = now + 0.05
    const s = SCORES[this.theme]
    const dt = 60 / s.bpm / 4
    while (this.at < until) {
      this.tick(s, this.step, this.at, dt)
      this.at += dt
      this.step++
    }
  }

  private deg(s: Score, d: number) {
    const n = s.scale.length
    return s.root + s.scale[((d % n) + n) % n] + 12 * Math.floor(d / n)
  }

  private tick(s: Score, step: number, t: number, dt: number) {
    const i = step % 16
    const bar = Math.floor(step / 16)
    const phrase = Math.floor(bar / 4)
    const c = s.prog[bar % s.prog.length]
    const menu = this.theme === 'menu'
    this.energy += (this.target - this.energy) * 0.04
    const e = this.energy
    const hit = (p: string) => (p[i] === 'x' ? 1 : p[i] === 'o' ? 0.55 : 0)
    const penta = s.scale.length === 5
    const third = penta ? 1 : 2
    const fifth = penta ? 3 : 4

    if (i === 0) {
      if (bar > 0 && bar % 8 === 0) this.compose()
      const len = dt * 16
      const base = s.root > 54 ? -12 : 0
      for (const [k, d] of [0, third, fifth, penta ? 5 : 7].entries()) this.note('pad', this.deg(s, c + d) + base, t, 0.075, len - 0.3, (k - 1.5) * 0.3)
    }

    // Arpeggio.
    const a = hit(s.arp)
    if (a) {
      const shape = [0, fifth, 7, third, fifth, third + 7, 7, fifth]
      const k = Math.floor(i / 2 + (bar % 2)) % shape.length
      const d = penta ? [0, 3, 5, 1, 3, 6, 5, 3][k] : shape[k]
      let m = this.deg(s, c + d) + 12
      while (m > 79) m -= 12
      this.note(s.comp, m, t, (s.comp === 'strings' ? 0.07 : 0.1) * a, 0, i % 4 ? 0.35 : -0.35)
    }

    // Melody rests on alternate phrases while calm.
    const singing = menu ? phrase % 2 === 1 : phrase % 4 !== 0 || e > 0.7
    if (singing && s.lead !== 'strings') {
      const r = bar % 4 === 3 ? 'x...............' : this.rhythm
      if (r[i] === 'x') {
        let k = 0
        for (let j = 0; j < i; j++) if (r[j] === 'x') k++
        let d = this.motif[(k + (bar % 2) * 2) % 8] + (bar % 4 === 2 ? 1 : 0)
        if (i === 0 || bar % 4 === 3) d = [0, third, fifth][Math.abs(d) % 3]
        let m = this.deg(s, (c % 3) + d) + 12
        while (m > 84) m -= 12
        while (m < 67) m += 12
        this.note(s.lead, m, t, s.lead === 'bell' ? 0.07 : 0.1, dt * 5, 0.1)
      }
    }

    // Bass.
    let low = this.deg(s, c) - 12
    while (low > 47) low -= 12
    while (low < 36) low += 12
    if (i === 0) this.note('bass', low, t, 0.2, dt * 6)
    else if (e > 0.25 && i === 8) this.note('bass', low, t, 0.15, dt * 4)
    else if (e > 0.55 && (i === 6 || i === 14)) this.note('bass', low + (i === 14 ? 7 : 0), t, 0.12, dt * 2)
    else if (e > 0.8 && i % 2 === 0) this.note('bass', low, t, 0.1, dt)

    // Percussion enters with the energy.
    const k = hit(s.kick)
    if (k && (e > 0.2 || (menu && i === 0))) this.drum(s.low, t, (menu ? 0.12 : 0.26) * k * (0.6 + e * 0.5))
    const p = hit(s.perc)
    if (p && e > 0.4) this.drum(s.percKind, t, 0.13 * p, s.percKind === 'tom' ? (i % 3 ? 1 : 1.25) : 1)
    if (e > 0.5 && i % 2 === 0) this.drum(menu || e < 0.7 ? 'shaker' : 'hat', t, i % 4 === 2 ? 0.07 : 0.04)
    if (e > 0.75) {
      if (i % 2 === 1) this.drum('hat', t, 0.03)
      if (i % 2 === 0 && s.comp !== 'strings') this.note('strings', low + 12 + (i % 8 === 6 ? 7 : 0), t, 0.06, 0, -0.2)
      if (bar % 4 === 3 && i >= 12) this.drum('tom', t, 0.1 + (i - 12) * 0.03, 1.3 - (i - 12) * 0.12)
    }
  }
}
