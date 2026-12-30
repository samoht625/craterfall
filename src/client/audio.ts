import type { SoundName } from '../shared/sim'
import { isPaused, onPause, platform, type Haptic } from './platform'

type Sfx = SoundName | 'click' | 'move' | 'win' | 'score'

const FEEL: Partial<Record<Sfx, Haptic>> = {
  click: 'tap',
  zap: 'boom',
  rumble: 'boom',
  move: 'select',
  win: 'win',
}

class Audio {
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private noise: AudioBuffer | null = null
  private last = new Map<string, number>()
  muted = platform.store.get('pt-muted') === '1'

  constructor() {
    onPause((p) => {
      if (!this.ctx) return
      if (p) void this.ctx.suspend().catch(() => {})
      else this.unlock()
    })
  }

  setMuted(m: boolean) {
    this.muted = m
    platform.store.set('pt-muted', m ? '1' : '0')
    if (!m && platform.native) this.unlock()
  }

  unlock() {
    if (isPaused()) return
    // The iOS app opens its audio output only once sound is wanted.
    if (platform.native && this.muted && !this.ctx) return
    if (!this.ctx) {
      const AC = window.AudioContext
      if (!AC) return
      this.ctx = new AC()
      this.out = this.ctx.createGain()
      this.out.gain.value = 0.5
      const comp = this.ctx.createDynamicsCompressor()
      this.out.connect(comp).connect(this.ctx.destination)
      const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate)
      const d = buf.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
      this.noise = buf
    }
    if (platform.native) {
      // iOS reports 'interrupted' after a call or another app takes the audio session.
      if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') void this.ctx.resume().catch(() => {})
    } else if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  private ready(key: string, gap = 0.03) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false
    const t = this.ctx.currentTime
    if (t - (this.last.get(key) ?? -1) < gap) return false
    this.last.set(key, t)
    return true
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
    const c = this.ctx!
    const t = c.currentTime + delay
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = type
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + dur)
    o.connect(g).connect(this.out!)
    o.start(t)
    o.stop(t + dur + 0.02)
  }

  private hiss(type: BiquadFilterType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
    const c = this.ctx!
    const t = c.currentTime + delay
    const s = c.createBufferSource()
    s.buffer = this.noise
    const f = c.createBiquadFilter()
    f.type = type
    f.frequency.setValueAtTime(f0, t)
    f.frequency.exponentialRampToValueAtTime(f1, t + dur)
    const g = c.createGain()
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + dur)
    s.connect(f).connect(g).connect(this.out!)
    s.start(t, Math.random())
    s.stop(t + dur + 0.02)
  }

  explode(r: number) {
    platform.haptic('boom', r / 60)
    if (!this.ready('boom', 0.05)) return
    const k = Math.min(1, r / 60)
    this.hiss('lowpass', 2400, 80, 0.25 + k * 0.9, 0.25 + k * 0.5)
    this.tone('sine', 120, 35, 0.2 + k * 0.4, 0.3 + k * 0.4)
  }

  play(name: Sfx) {
    const feel = FEEL[name]
    if (feel) platform.haptic(feel)
    if (!this.ready(name, name === 'tommy' ? 0.04 : 0.03)) return
    switch (name) {
      case 'cannon':
        this.hiss('lowpass', 3000, 150, 0.35, 0.6)
        this.tone('sine', 160, 45, 0.25, 0.6)
        return
      case 'whistle':
        this.tone('sine', 1500, 500, 1.4, 0.05, 0.1)
        return
      case 'tommy':
        this.hiss('bandpass', 1800, 600, 0.06, 0.5)
        this.tone('square', 220, 90, 0.04, 0.08)
        return
      case 'zap':
        for (let i = 0; i < 6; i++) this.tone('sawtooth', 90 + i * 30, 400, 0.08, 0.12, i * 0.05)
        this.hiss('highpass', 3000, 1500, 0.4, 0.2)
        return
      case 'sizzle':
        this.hiss('highpass', 2500, 4000, 1.8, 0.12)
        return
      case 'rumble':
        this.hiss('lowpass', 300, 120, 1.2, 0.6)
        this.tone('triangle', 60, 45, 1, 0.25)
        return
      case 'bounce':
        this.tone('sine', 300, 600, 0.12, 0.2)
        return
      case 'sniper':
        this.hiss('highpass', 4000, 800, 0.3, 0.6)
        this.tone('square', 900, 100, 0.1, 0.15)
        return
      case 'dirt':
        this.hiss('lowpass', 700, 200, 0.5, 0.5)
        return
      case 'hail':
        for (let i = 0; i < 8; i++) this.tone('triangle', 2000 + Math.random() * 1500, 1500, 0.05, 0.06, i * 0.06)
        return
      case 'pop':
        this.tone('square', 500, 150, 0.1, 0.12)
        return
      case 'click':
        this.tone('triangle', 700, 500, 0.04, 0.12)
        return
      case 'move':
        this.hiss('lowpass', 400, 200, 0.3, 0.3)
        return
      case 'score':
        this.tone('triangle', 880, 1320, 0.12, 0.12)
        return
      case 'win':
        ;[523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.25, 0.18, i * 0.12))
        return
      default: {
        const never: never = name
        void never
      }
    }
  }
}

export const audio = new Audio()
