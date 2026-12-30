import { isBusy } from '../platform'
import { RATE, type Buf } from './dsp'
import { instrumentKeys, Music, type Theme } from './music'
import { renderLoop, renderSfx, SFX, type Loop, type Sfx } from './sfx'
import { synthesize, type SynthJob } from './synth'
import SynthWorker from './synth.worker?worker&inline'

export interface PlayOpts {
  /** Stereo position, -1 to 1. */
  pan?: number
  vol?: number
  rate?: number
  delay?: number
}

interface Voice {
  src: AudioBufferSourceNode
  gain: GainNode
  pan: StereoPannerNode | null
  name: Loop
  level: number
  rate: number
  at: number
  set: number
}

const MAX_VOICES = 28

/** The mixing desk: effects, loops and music into a shared reverb and limiter. */
export class Engine {
  readonly music: Music
  private master: GainNode
  private sfx: GainNode
  private bed: GainNode
  private duck: GainNode
  private verb: ConvolverNode
  private bank = new Map<string, AudioBuffer>()
  private last = new Map<Sfx, number>()
  private loops = new Map<string, Voice>()
  private live = 0
  private take = 0
  private level = 1

  constructor(readonly ctx: BaseAudioContext) {
    this.master = ctx.createGain()
    this.master.gain.value = 0.9
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.knee.value = 10
    comp.ratio.value = 5
    comp.attack.value = 0.004
    comp.release.value = 0.2
    this.master.connect(comp).connect(ctx.destination)

    this.sfx = ctx.createGain()
    this.sfx.connect(this.master)
    this.bed = ctx.createGain()
    this.duck = ctx.createGain()
    this.duck.connect(this.bed).connect(this.master)

    this.verb = ctx.createConvolver()
    this.verb.buffer = this.impulse(2.2)
    const ret = ctx.createGain()
    ret.gain.value = 0.55
    this.verb.connect(ret).connect(this.master)
    this.music = new Music(ctx, this.duck, this.verb)
  }

  private get now() {
    return this.ctx.currentTime
  }

  /** A wide outdoor tail that darkens as it fades. */
  private impulse(sec: number) {
    const rate = this.ctx.sampleRate
    const n = Math.floor(rate * sec)
    const b = this.ctx.createBuffer(2, n, rate)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      let lp = 0
      for (let i = 0; i < n; i++) {
        const u = i / n
        lp += (Math.random() * 2 - 1 - lp) * (0.6 - 0.52 * u)
        d[i] = lp * (1 - u) ** 3 * Math.min(1, i / (rate * 0.02))
      }
      // A few early echoes off distant hills.
      for (const [at, g] of [[0.09, 0.5], [0.17, 0.35], [0.31, 0.25]]) {
        const o = Math.floor((at + ch * 0.013) * rate)
        for (let i = 0; i < 400; i++) d[o + i] += (Math.random() * 2 - 1) * g * (1 - i / 400)
      }
    }
    return b
  }

  private buffer(key: string, make: () => Buf) {
    let b = this.bank.get(key)
    if (!b) {
      const d = make()
      b = this.ctx.createBuffer(1, d.length, RATE)
      b.copyToChannel(d, 0)
      this.bank.set(key, b)
    }
    return b
  }

  private sfxBuffer(name: Sfx, take: number) {
    return this.buffer(`${name}${take}`, () => renderSfx(name, take))
  }

  /** The wanted take, or any other take already rendered, so a blast never waits on synthesis. */
  private readyTake(name: Sfx, take: number, takes: number) {
    const want = this.bank.get(`${name}${take}`)
    if (want) return want
    for (let i = 1; i < takes; i++) {
      const b = this.bank.get(`${name}${(take + i) % takes}`)
      if (b) return b
    }
    return this.sfxBuffer(name, take)
  }

  /** Renders sounds ahead of use, off the main thread where workers are available. */
  warm(names: Sfx[]) {
    const all = [...new Set([...names, ...(Object.keys(SFX) as Sfx[])])]
    const sfx = (name: Sfx, take: number): SynthJob => ({ kind: 'sfx', key: `${name}${take}`, name, take })
    const queue: SynthJob[] = [
      ...names.map((n) => sfx(n, 0)),
      ...instrumentKeys().map((key): SynthJob => ({ kind: 'music', key })),
      ...(['flight', 'burn', 'hum'] as const).map((name): SynthJob => ({ kind: 'loop', key: `~${name}`, name })),
      ...all.map((n) => sfx(n, 0)),
      ...all.flatMap((n) => Array.from({ length: (SFX[n].takes ?? 1) - 1 }, (_, i) => sfx(n, i + 1))),
    ]
    const has = (j: SynthJob) => (j.kind === 'music' ? this.music.has(j.key) : this.bank.has(j.key))
    const keep = (j: SynthJob, d: Buf) => {
      if (j.kind === 'music') this.music.store(j.key, d)
      else this.buffer(j.key, () => d)
    }
    const next = () => {
      let j = queue.shift()
      while (j && has(j)) j = queue.shift()
      return j
    }
    const here = () => {
      if (isBusy()) return void setTimeout(here, 400)
      const j = next()
      if (!j) return
      keep(j, synthesize(j))
      setTimeout(here, 40)
    }
    let worker: Worker
    try {
      worker = new SynthWorker()
    } catch {
      return void setTimeout(here, 200)
    }
    let pending: SynthJob | undefined
    let alive = false
    const fail = () => {
      worker.terminate()
      worker.onmessage = worker.onerror = null
      if (pending) queue.unshift(pending)
      pending = undefined
      setTimeout(here, 40)
    }
    const send = () => {
      pending = next()
      if (pending) worker.postMessage(pending)
      else worker.terminate()
    }
    worker.onmessage = (e: MessageEvent<{ job: SynthJob; data: Buf }>) => {
      alive = true
      pending = undefined
      keep(e.data.job, e.data.data)
      send()
    }
    worker.onerror = (e) => {
      e.preventDefault()
      fail()
    }
    setTimeout(() => !alive && pending && fail(), 4000)
    send()
  }

  setLevels(sfx: number, music: number) {
    this.level = sfx
    this.sfx.gain.setTargetAtTime(sfx, this.now, 0.03)
    this.bed.gain.setTargetAtTime(music, this.now, 0.05)
    this.music.setLevel(music)
  }

  private panner(v: number) {
    if (!this.ctx.createStereoPanner) return null
    const p = this.ctx.createStereoPanner()
    p.pan.value = Math.max(-1, Math.min(1, v))
    return p
  }

  play(name: Sfx, o: PlayOpts = {}) {
    const def = SFX[name]
    const t = this.now + (o.delay ?? 0)
    if (Math.abs(t - (this.last.get(name) ?? -9)) < (def.gap ?? 0.03)) return false
    if (this.live > MAX_VOICES && def.vol < 0.6) return false
    this.last.set(name, t)
    const src = this.ctx.createBufferSource()
    const takes = def.takes ?? 1
    src.buffer = this.readyTake(name, this.take++ % takes, takes)
    src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * (def.vary ?? 0))
    const g = this.ctx.createGain()
    g.gain.value = def.vol * (o.vol ?? 1)
    src.connect(g)
    const p = o.pan ? this.panner(o.pan) : null
    const out: AudioNode = p ? g.connect(p) : g
    out.connect(this.sfx)
    if (def.wet) {
      const send = this.ctx.createGain()
      send.gain.value = def.wet * this.level
      out.connect(send).connect(this.verb)
    }
    this.live++
    src.onended = () => this.live--
    src.start(t)
    return true
  }

  /** Pulls music and ambience down under a loud blast. */
  dip(amount: number, hold = 0.6) {
    const g = this.duck.gain
    const t = this.now
    g.cancelScheduledValues(t)
    g.setTargetAtTime(1 - amount, t, 0.02)
    g.setTargetAtTime(1, t + hold, 0.4)
  }

  /** Starts, steers or (at level 0) ends a named loop. */
  loop(slot: string, name: Loop, level: number, rate = 1, pan = 0, bed = false) {
    let v = this.loops.get(slot)
    const t = this.now
    if (v && (level <= 0 || v.name !== name)) {
      this.loops.delete(slot)
      v.gain.gain.cancelScheduledValues(t)
      v.gain.gain.setTargetAtTime(0, t, bed ? 0.4 : 0.04)
      v.src.stop(t + (bed ? 2 : 0.25))
      v = undefined
    }
    if (level <= 0) return
    if (!v) {
      const src = this.ctx.createBufferSource()
      src.buffer = this.buffer(`~${name}`, () => renderLoop(name))
      src.loop = true
      src.playbackRate.value = rate
      const gain = this.ctx.createGain()
      gain.gain.value = 0
      const p = bed ? null : this.panner(pan)
      src.connect(gain)
      const out: AudioNode = p ? gain.connect(p) : gain
      out.connect(bed ? this.duck : this.sfx)
      src.start(t, bed ? Math.random() * 2 : 0)
      v = { src, gain, pan: p, name, level: 0, rate, at: pan, set: -1 }
      this.loops.set(slot, v)
    }
    // Automation events pile up for the life of a loop, so steer it sparingly.
    if (!bed && t - v.set < 0.05) return
    v.set = t
    if (Math.abs(level - v.level) > 0.01) {
      v.level = level
      v.gain.gain.setTargetAtTime(level, t, bed ? 0.6 : 0.05)
    }
    if (Math.abs(rate - v.rate) > 0.004) {
      v.rate = rate
      v.src.playbackRate.setTargetAtTime(rate, t, 0.04)
    }
    if (v.pan && Math.abs(pan - v.at) > 0.02) {
      v.at = pan
      v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.05)
    }
  }

  endLoops(keepBeds = true) {
    for (const [slot, v] of this.loops) if (!keepBeds || !slot.startsWith('bed')) this.loop(slot, v.name, 0)
  }

  score(theme: Theme | null, energy?: number) {
    this.music.play(theme, energy)
  }
}
