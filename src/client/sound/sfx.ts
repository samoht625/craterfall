import type { SoundName } from '../../shared/sim'
import { bell, brass, buf, crackle, finish, hz, loop, metal, noise, rand, reseed, tone, type Buf } from './dsp'

/** Every one-shot sound in the game. */
export type Sfx =
  | SoundName
  | 'click' | 'move' | 'win' | 'lose' | 'draw' | 'score'
  | 'tick' | 'select' | 'back' | 'open' | 'close' | 'toggle' | 'deny' | 'equip' | 'pick' | 'deploy' | 'whoosh'
  | 'boomS' | 'boomM' | 'boomL' | 'nuke' | 'ice' | 'shock' | 'plasma' | 'acid' | 'splash' | 'firework' | 'crumble'
  | 'rocket' | 'thump' | 'laser' | 'charge' | 'land' | 'hit' | 'hurt' | 'big' | 'combo' | 'miss'
  | 'turn' | 'enemy' | 'final' | 'start' | 'lead' | 'count' | 'star' | 'gust' | 'thunder'

interface Def {
  /** Peak level. */
  vol: number
  /** Share sent to the reverb. */
  wet?: number
  /** Random pitch spread. */
  vary?: number
  /** Number of distinct takes. */
  takes?: number
  /** Minimum seconds between plays. */
  gap?: number
  make: (take: number) => Buf
}

function blast(size: number): Buf {
  const dur = 0.5 + size * 1.7
  const b = buf(dur)
  // Crack, body, sub drop and a rolling tail.
  noise(b, { dur: 0.09, f0: 5200, f1: 1500, vol: 0.9, a: 0.0005, k: 6, drive: 2 })
  noise(b, { dur: dur * 0.55, f0: 2600 - size * 900, f1: 140, curve: 2.5, vol: 1, a: 0.002, k: 4.5, drive: 2.5 })
  tone(b, { f0: 150 - size * 50, f1: 42 - size * 12, dur: 0.25 + size * 0.6, curve: 3, vol: 1.1, k: 4, drive: 1.8 })
  tone(b, { f0: 240 - size * 60, f1: 80, dur: 0.14, curve: 2, vol: 0.5, wave: 'tri', k: 5 })
  noise(b, { at: 0.03, dur: dur - 0.05, f0: 420, f1: 90, brown: true, vol: 0.9 * (0.5 + size), a: 0.06, k: 3.5, am: [rand(5, 9), 0.35] })
  crackle(b, { at: 0.08, dur: dur * 0.75, n: Math.round(10 + size * 40), vol: 0.35, f0: 500, f1: 3200 })
  return finish(b, 0.95, 1.6 + size)
}

const arp = (b: Buf, notes: number[], step: number, dur: number, vol: number, at = 0) => notes.forEach((n, i) => bell(b, at + i * step, hz(n), dur, vol))

function fanfare(b: Buf, at: number, notes: number[], dur: number, vol: number) {
  for (const n of notes) brass(b, at, hz(n), dur, vol)
}

function drum(b: Buf, at: number, vol: number, f = 110) {
  tone(b, { at, f0: f * 1.6, f1: f * 0.5, dur: 0.5, curve: 4, vol, k: 5, drive: 1.5 })
  noise(b, { at, dur: 0.25, f0: 1200, f1: 200, vol: vol * 0.5, k: 6 })
}

export const SFX: Record<Sfx, Def> = {
  // ---------- Weapons ----------
  cannon: {
    vol: 0.85, wet: 0.35, vary: 0.06, takes: 3, gap: 0.05,
    make: () => {
      const b = buf(1.1)
      noise(b, { dur: 0.05, f0: 5600, f1: 2500, vol: 1, a: 0.0004, k: 6, drive: 3 })
      tone(b, { f0: 210, f1: 48, dur: 0.4, curve: 4, vol: 1.3, k: 4.5, drive: 2.2 })
      noise(b, { dur: 0.45, f0: 3200, f1: 180, curve: 3, vol: 1, a: 0.001, k: 5, drive: 2 })
      metal(b, 0.004, rand(310, 360), 0.35, 0.16)
      noise(b, { at: 0.05, dur: 1, f0: 500, f1: 110, brown: true, vol: 0.6, a: 0.05, k: 4 })
      return finish(b, 0.95, 2)
    },
  },
  thump: {
    vol: 0.7, wet: 0.25, vary: 0.08, takes: 2, gap: 0.05,
    make: () => {
      const b = buf(0.6)
      tone(b, { f0: 260, f1: 70, dur: 0.25, curve: 3, vol: 1, k: 4, drive: 1.5 })
      noise(b, { dur: 0.2, filter: 'band', f0: 900, f1: 300, q: 2, vol: 1.4, k: 5 })
      metal(b, 0, 420, 0.2, 0.12)
      return finish(b, 0.9, 1.5)
    },
  },
  rocket: {
    vol: 0.6, wet: 0.25, vary: 0.08, takes: 2, gap: 0.08,
    make: () => {
      const b = buf(1.1)
      tone(b, { f0: 180, f1: 60, dur: 0.2, curve: 3, vol: 0.8, k: 4, drive: 1.5 })
      noise(b, { dur: 0.12, f0: 4000, f1: 800, vol: 0.8, k: 5 })
      noise(b, { at: 0.03, dur: 1, filter: 'band', f0: 700, f1: 2600, q: 1.2, vol: 1.3, a: 0.12, k: 3, am: [38, 0.3] })
      noise(b, { at: 0.03, dur: 0.8, f0: 600, f1: 250, vol: 0.5, a: 0.08, k: 3 })
      return finish(b, 0.9, 1.2)
    },
  },
  charge: {
    vol: 0.5, wet: 0.35, vary: 0.05, gap: 0.1,
    make: () => {
      const b = buf(0.8)
      tone(b, { f0: 140, f1: 900, dur: 0.45, vol: 0.6, a: 0.2, k: 3, fm: [1.5, 3] })
      tone(b, { at: 0.3, f0: 1200, f1: 120, dur: 0.45, curve: 3, vol: 0.8, k: 4, fm: [0.5, 2] })
      tone(b, { at: 0.3, f0: 160, f1: 50, dur: 0.3, vol: 0.8, k: 4 })
      return finish(b)
    },
  },
  whistle: {
    vol: 0.2, wet: 0.3, vary: 0.08, gap: 0.4,
    make: () => {
      const b = buf(1.3)
      tone(b, { f0: 1700, f1: 520, dur: 1.3, vol: 0.6, a: 0.25, hold: 0.7, k: 3, vib: [7, 0.006] })
      noise(b, { dur: 1.3, filter: 'band', f0: 1700, f1: 520, q: 8, vol: 0.8, a: 0.3, hold: 0.6, k: 3 })
      return finish(b)
    },
  },
  tommy: {
    vol: 0.5, wet: 0.2, vary: 0.1, takes: 3, gap: 0.045,
    make: () => {
      const b = buf(0.16)
      noise(b, { dur: 0.1, f0: 5000, f1: 700, curve: 2, vol: 1, a: 0.0005, k: 5, drive: 3 })
      tone(b, { f0: 240, f1: 80, dur: 0.08, curve: 2, vol: 0.9, k: 5, drive: 2 })
      metal(b, 0.01, rand(1400, 1800), 0.06, 0.12)
      return finish(b, 0.9, 2)
    },
  },
  sniper: {
    vol: 0.8, wet: 0.6, vary: 0.05, gap: 0.06,
    make: () => {
      const b = buf(1.2)
      noise(b, { dur: 0.04, filter: 'high', f0: 2500, vol: 1.2, a: 0.0003, k: 5, drive: 3 })
      noise(b, { dur: 0.35, f0: 5000, f1: 300, curve: 3, vol: 1, k: 5, drive: 2 })
      tone(b, { f0: 300, f1: 55, dur: 0.25, curve: 4, vol: 1, k: 5, drive: 2 })
      tone(b, { at: 0.02, f0: 3200, f1: 900, dur: 0.3, vol: 0.12, k: 4 })
      noise(b, { at: 0.12, dur: 1, f0: 900, f1: 150, vol: 0.3, a: 0.1, k: 4 })
      return finish(b, 0.95, 2)
    },
  },
  laser: {
    vol: 0.5, wet: 0.3, vary: 0.06, gap: 0.08,
    make: () => {
      const b = buf(0.7)
      tone(b, { f0: 2400, f1: 160, dur: 0.5, curve: 2.5, vol: 0.8, k: 3.5, fm: [0.51, 4] })
      tone(b, { f0: 110, f1: 90, dur: 0.6, wave: 'saw', vol: 0.4, k: 3, lp: [3000, 300], vib: [30, 0.05] })
      return finish(b, 0.9, 1.3)
    },
  },
  zap: {
    vol: 0.55, wet: 0.25, vary: 0.1, takes: 2, gap: 0.12,
    make: () => {
      const b = buf(0.7)
      for (let i = 0; i < 7; i++) tone(b, { at: i * 0.06 + rand(0, 0.02), f0: rand(70, 160), f1: rand(200, 700), dur: 0.12, wave: 'saw', vol: 0.5, k: 3, lp: [5000, 1500] })
      tone(b, { f0: 60, dur: 0.6, wave: 'square', vol: 0.3, k: 3, lp: [2500, 800], vib: [23, 0.2] })
      crackle(b, { dur: 0.6, n: 45, vol: 1, f0: 2000, f1: 5500, len: 0.008 })
      return finish(b, 0.9, 2)
    },
  },
  sizzle: {
    vol: 0.35, wet: 0.15, vary: 0.1, gap: 0.5,
    make: () => {
      const b = buf(1.8)
      noise(b, { dur: 1.8, filter: 'high', f0: 3000, f1: 4200, vol: 0.4, a: 0.1, hold: 0.6, k: 3, am: [11, 0.3] })
      noise(b, { dur: 1.6, f0: 500, f1: 250, vol: 0.5, a: 0.1, k: 2.5, am: [7, 0.5] })
      crackle(b, { dur: 1.6, n: 50, vol: 0.8, f0: 1000, f1: 5000 })
      return finish(b)
    },
  },
  rumble: {
    vol: 0.85, wet: 0.2, vary: 0.08, gap: 0.4,
    make: () => {
      const b = buf(1.6)
      noise(b, { dur: 1.6, f0: 260, f1: 120, brown: true, vol: 1, a: 0.15, hold: 0.5, k: 3, am: [9, 0.4], drive: 2 })
      noise(b, { dur: 1.4, filter: 'band', f0: 320, f1: 180, q: 1, vol: 0.8, a: 0.2, hold: 0.4, k: 3, am: [13, 0.5] })
      tone(b, { f0: 75, f1: 50, dur: 1.4, vol: 0.5, a: 0.15, k: 3, drive: 2.5, vib: [8, 0.08] })
      crackle(b, { dur: 1.4, n: 40, vol: 0.4, f0: 300, f1: 1500, len: 0.03 })
      return finish(b, 0.95, 1.5)
    },
  },
  bounce: {
    vol: 0.45, wet: 0.15, vary: 0.12, gap: 0.05,
    make: () => {
      const b = buf(0.3)
      tone(b, { f0: 220, f1: 520, dur: 0.25, curve: 2, vol: 0.8, k: 4, vib: [22, 0.06] })
      tone(b, { f0: 160, f1: 70, dur: 0.08, vol: 0.8, k: 5 })
      noise(b, { dur: 0.05, f0: 1500, f1: 400, vol: 0.5, k: 5 })
      return finish(b)
    },
  },
  dirt: {
    vol: 0.6, wet: 0.15, vary: 0.1, takes: 2, gap: 0.08,
    make: () => {
      const b = buf(0.7)
      tone(b, { f0: 130, f1: 55, dur: 0.2, vol: 0.8, k: 5 })
      noise(b, { dur: 0.6, f0: 1100, f1: 200, curve: 2, vol: 0.8, a: 0.01, k: 4 })
      crackle(b, { dur: 0.6, n: 45, vol: 0.7, f0: 300, f1: 1800, len: 0.025 })
      return finish(b, 0.9, 1.3)
    },
  },
  crumble: {
    vol: 0.4, wet: 0.15, vary: 0.15, gap: 0.15,
    make: () => {
      const b = buf(0.6)
      noise(b, { dur: 0.12, filter: 'band', f0: 1200, f1: 500, q: 2, vol: 1.2, k: 5 })
      tone(b, { f0: 240, f1: 120, dur: 0.1, wave: 'tri', vol: 0.5, k: 5 })
      crackle(b, { dur: 0.5, n: 22, vol: 0.8, f0: 600, f1: 3000, len: 0.02 })
      return finish(b)
    },
  },
  hail: {
    vol: 0.35, wet: 0.35, vary: 0.1, gap: 0.2,
    make: () => {
      const b = buf(0.8)
      for (let i = 0; i < 12; i++) tone(b, { at: rand(0, 0.55), f0: rand(2200, 4200), dur: 0.15, vol: rand(0.2, 0.5), k: 6, fm: [2.76, 1.5] })
      crackle(b, { dur: 0.6, n: 20, vol: 0.5, f0: 3000, f1: 5500 })
      return finish(b)
    },
  },
  pop: {
    vol: 0.45, wet: 0.2, vary: 0.15, gap: 0.05,
    make: () => {
      const b = buf(0.2)
      tone(b, { f0: 900, f1: 180, dur: 0.12, curve: 3, vol: 1, k: 4 })
      noise(b, { dur: 0.06, filter: 'band', f0: 2000, f1: 800, vol: 0.8, k: 6 })
      return finish(b)
    },
  },

  // ---------- Blasts ----------
  boomS: { vol: 0.5, wet: 0.2, vary: 0.15, takes: 3, gap: 0.05, make: () => blast(0.1) },
  boomM: { vol: 0.8, wet: 0.3, vary: 0.1, takes: 3, gap: 0.06, make: () => blast(0.5) },
  boomL: { vol: 1, wet: 0.4, vary: 0.06, takes: 2, gap: 0.1, make: () => blast(1) },
  nuke: {
    vol: 1, wet: 0.5, gap: 1,
    make: () => {
      const b = buf(4.5)
      noise(b, { dur: 0.2, f0: 5000, f1: 800, vol: 1, a: 0.0005, k: 4, drive: 3 })
      tone(b, { f0: 110, f1: 32, dur: 2.2, curve: 3, vol: 1.3, k: 3, drive: 3 })
      noise(b, { dur: 2.5, f0: 2200, f1: 100, curve: 2.5, vol: 1, k: 3, drive: 3 })
      noise(b, { at: 0.1, dur: 4.3, f0: 380, f1: 80, brown: true, vol: 1.2, a: 0.3, hold: 0.6, k: 3, am: [3.1, 0.4] })
      noise(b, { at: 0.4, dur: 3.5, filter: 'band', f0: 500, f1: 160, vol: 0.7, a: 0.5, k: 3, am: [5.3, 0.5] })
      crackle(b, { at: 0.3, dur: 3, n: 70, vol: 0.3, f0: 400, f1: 2500, len: 0.02 })
      return finish(b, 0.98, 3)
    },
  },
  ice: {
    vol: 0.6, wet: 0.4, vary: 0.1, takes: 2, gap: 0.08,
    make: () => {
      const b = buf(1)
      noise(b, { dur: 0.25, filter: 'high', f0: 2500, vol: 0.8, a: 0.0005, k: 5 })
      tone(b, { f0: 200, f1: 70, dur: 0.2, vol: 0.7, k: 5 })
      for (let i = 0; i < 16; i++) tone(b, { at: rand() ** 2 * 0.5, f0: rand(1800, 5000), dur: rand(0.1, 0.45), vol: rand(0.15, 0.4), k: 6, fm: [2.41, 2] })
      crackle(b, { dur: 0.6, n: 40, vol: 0.7, f0: 2500, f1: 5500, len: 0.008 })
      return finish(b)
    },
  },
  shock: {
    vol: 0.7, wet: 0.35, vary: 0.1, takes: 2, gap: 0.08,
    make: () => {
      const b = buf(1.3)
      noise(b, { dur: 0.15, f0: 5600, f1: 2000, vol: 1.2, a: 0.0003, k: 4, drive: 4 })
      tone(b, { f0: 95, f1: 70, dur: 0.7, wave: 'saw', vol: 0.5, k: 4, lp: [4000, 600], vib: [31, 0.25] })
      tone(b, { f0: 1600, f1: 100, dur: 0.3, curve: 3, vol: 0.4, k: 4, fm: [1.41, 5] })
      noise(b, { at: 0.05, dur: 1.2, f0: 500, f1: 100, brown: true, vol: 0.8, a: 0.04, k: 4 })
      crackle(b, { dur: 0.6, n: 50, vol: 0.9, f0: 2000, f1: 5500, len: 0.007 })
      return finish(b, 0.95, 2)
    },
  },
  plasma: {
    vol: 0.65, wet: 0.4, vary: 0.1, takes: 2, gap: 0.07,
    make: () => {
      const b = buf(1.1)
      tone(b, { f0: 1400, f1: 60, dur: 0.7, curve: 3, vol: 0.9, k: 3.5, fm: [0.75, 5] })
      tone(b, { f0: 180, f1: 45, dur: 0.5, curve: 3, vol: 0.9, k: 4, drive: 1.5 })
      noise(b, { dur: 0.9, filter: 'band', f0: 4000, f1: 300, q: 4, curve: 2, vol: 1, k: 4 })
      tone(b, { at: 0.05, f0: 600, f1: 1800, dur: 0.5, vol: 0.15, a: 0.05, k: 4, vib: [18, 0.05] })
      return finish(b, 0.95, 1.5)
    },
  },
  acid: {
    vol: 0.6, wet: 0.2, vary: 0.1, takes: 2, gap: 0.08,
    make: () => {
      const b = buf(1.2)
      tone(b, { f0: 300, f1: 80, dur: 0.2, vol: 0.8, k: 4 })
      noise(b, { dur: 0.3, filter: 'band', f0: 1400, f1: 400, q: 3, vol: 1.5, k: 4 })
      noise(b, { at: 0.05, dur: 1.1, filter: 'high', f0: 3500, vol: 0.35, a: 0.08, k: 3 })
      for (let i = 0; i < 14; i++) {
        const f = rand(250, 700)
        tone(b, { at: rand(0.05, 0.9), f0: f, f1: f * 2.2, dur: 0.06, vol: 0.35, a: 0.005, k: 4 })
      }
      return finish(b)
    },
  },
  splash: {
    vol: 0.65, wet: 0.3, vary: 0.1, takes: 2, gap: 0.08,
    make: () => {
      const b = buf(1.3)
      tone(b, { f0: 180, f1: 60, dur: 0.25, vol: 0.8, k: 4 })
      noise(b, { dur: 0.5, f0: 4500, f1: 600, curve: 2, vol: 0.9, a: 0.005, k: 4 })
      noise(b, { at: 0.1, dur: 1.1, filter: 'band', f0: 2500, f1: 1200, vol: 0.6, a: 0.15, k: 3.5 })
      for (let i = 0; i < 20; i++) {
        const f = rand(500, 1400)
        tone(b, { at: rand(0.05, 1), f0: f, f1: f * 1.8, dur: 0.04, vol: 0.2, a: 0.003, k: 4 })
      }
      return finish(b)
    },
  },
  firework: {
    vol: 0.55, wet: 0.5, vary: 0.15, takes: 2, gap: 0.07,
    make: () => {
      const b = buf(1.4)
      noise(b, { dur: 0.3, f0: 4000, f1: 300, curve: 3, vol: 1, a: 0.0005, k: 5, drive: 2 })
      tone(b, { f0: 160, f1: 60, dur: 0.25, vol: 0.8, k: 5 })
      crackle(b, { at: 0.25, dur: 1.1, n: 80, vol: 0.7, f0: 2000, f1: 5500, len: 0.006 })
      return finish(b, 0.9, 1.4)
    },
  },

  // ---------- Tanks ----------
  move: {
    vol: 0.35, wet: 0.1, vary: 0.06, takes: 2, gap: 0.12,
    make: () => {
      const b = buf(0.55)
      tone(b, { f0: 70, f1: 95, dur: 0.5, wave: 'saw', vol: 0.6, a: 0.05, hold: 0.2, k: 4, lp: [500, 700], vib: [18, 0.08] })
      noise(b, { dur: 0.5, f0: 600, f1: 400, vol: 0.4, a: 0.04, hold: 0.2, k: 4, am: [16, 0.6] })
      for (let i = 0; i < 7; i++) {
        noise(b, { at: i * 0.06, dur: 0.03, filter: 'band', f0: rand(1500, 2600), q: 4, vol: 1, k: 5 })
        metal(b, i * 0.06, rand(700, 900), 0.05, 0.1)
      }
      return finish(b, 0.9, 1.3)
    },
  },
  land: {
    vol: 0.6, wet: 0.15, vary: 0.1, gap: 0.15,
    make: () => {
      const b = buf(0.5)
      tone(b, { f0: 140, f1: 50, dur: 0.25, curve: 3, vol: 1, k: 5, drive: 2 })
      noise(b, { dur: 0.2, f0: 1500, f1: 200, vol: 0.7, k: 5 })
      metal(b, 0.005, 260, 0.35, 0.3)
      metal(b, 0.08, 340, 0.2, 0.12)
      return finish(b, 0.9, 1.5)
    },
  },
  hit: {
    vol: 0.55, wet: 0.2, vary: 0.06, takes: 2, gap: 0.08,
    make: () => {
      const b = buf(0.6)
      noise(b, { dur: 0.06, filter: 'band', f0: 3000, vol: 1.2, a: 0.0004, k: 5, drive: 3 })
      metal(b, 0, rand(520, 600), 0.55, 0.5)
      tone(b, { f0: 200, f1: 70, dur: 0.15, vol: 0.9, k: 5, drive: 2 })
      return finish(b, 0.9, 1.5)
    },
  },
  hurt: {
    vol: 0.55, wet: 0.2, gap: 0.25,
    make: () => {
      const b = buf(0.6)
      metal(b, 0, 300, 0.4, 0.4)
      tone(b, { f0: 330, f1: 196, dur: 0.22, wave: 'square', vol: 0.35, k: 2, lp: [1800, 600] })
      tone(b, { at: 0.14, f0: 247, f1: 130, dur: 0.4, wave: 'square', vol: 0.35, k: 3, lp: [1500, 400] })
      return finish(b)
    },
  },
  score: {
    vol: 0.32, wet: 0.3, gap: 0.07,
    make: () => {
      const b = buf(0.5)
      bell(b, 0, hz(81), 0.3, 0.6)
      bell(b, 0.05, hz(88), 0.45, 0.6)
      return finish(b)
    },
  },
  combo: {
    vol: 0.4, wet: 0.35, gap: 0.3,
    make: () => {
      const b = buf(0.8)
      arp(b, [76, 81, 85, 88], 0.05, 0.55, 0.5)
      return finish(b)
    },
  },
  big: {
    vol: 0.6, wet: 0.4, gap: 0.5,
    make: () => {
      const b = buf(1.6)
      drum(b, 0, 1, 100)
      fanfare(b, 0, [57, 64, 69], 0.18, 0.35)
      fanfare(b, 0.14, [61, 69, 73, 76], 1.1, 0.35)
      arp(b, [81, 85, 88, 93], 0.06, 0.8, 0.3, 0.16)
      noise(b, { at: 0.14, dur: 1.2, filter: 'high', f0: 4500, vol: 0.12, k: 4 })
      return finish(b)
    },
  },
  miss: {
    vol: 0.25, wet: 0.3, gap: 0.5,
    make: () => {
      const b = buf(0.5)
      tone(b, { f0: hz(64), f1: hz(63), dur: 0.18, wave: 'tri', vol: 0.6, a: 0.01, k: 3 })
      tone(b, { at: 0.14, f0: hz(60), f1: hz(58), dur: 0.32, wave: 'tri', vol: 0.6, a: 0.01, k: 3 })
      return finish(b)
    },
  },

  // ---------- Match flow ----------
  turn: {
    vol: 0.35, wet: 0.35, gap: 0.4,
    make: () => {
      const b = buf(0.8)
      tone(b, { f0: hz(74), dur: 0.3, wave: 'tri', vol: 0.5, a: 0.005, k: 4 })
      tone(b, { at: 0.09, f0: hz(81), dur: 0.6, wave: 'tri', vol: 0.5, a: 0.005, k: 4 })
      bell(b, 0.09, hz(81), 0.6, 0.3)
      return finish(b)
    },
  },
  enemy: {
    vol: 0.28, wet: 0.3, gap: 0.4,
    make: () => {
      const b = buf(0.6)
      tone(b, { f0: hz(62), dur: 0.25, wave: 'tri', vol: 0.6, a: 0.01, k: 4 })
      tone(b, { at: 0.1, f0: hz(57), dur: 0.45, wave: 'tri', vol: 0.6, a: 0.01, k: 4 })
      return finish(b)
    },
  },
  lead: {
    vol: 0.4, wet: 0.4, gap: 0.5,
    make: () => {
      const b = buf(1)
      fanfare(b, 0, [69, 76], 0.15, 0.4)
      fanfare(b, 0.12, [74, 81], 0.7, 0.4)
      return finish(b)
    },
  },
  final: {
    vol: 0.6, wet: 0.5, gap: 1,
    make: () => {
      const b = buf(2.2)
      drum(b, 0, 1, 90)
      drum(b, 0.28, 1, 90)
      drum(b, 0.56, 1.2, 80)
      fanfare(b, 0, [45, 52], 0.25, 0.5)
      fanfare(b, 0.28, [45, 52], 0.25, 0.5)
      fanfare(b, 0.56, [46, 53, 58, 62], 1.5, 0.5)
      metal(b, 0.56, 220, 1.5, 0.2)
      return finish(b, 0.9, 1.2)
    },
  },
  start: {
    vol: 0.6, wet: 0.45, gap: 1,
    make: () => {
      const b = buf(2)
      drum(b, 0, 0.8)
      drum(b, 0.15, 0.8)
      drum(b, 0.3, 1.2, 90)
      fanfare(b, 0, [57, 64], 0.14, 0.4)
      fanfare(b, 0.15, [57, 64], 0.14, 0.4)
      fanfare(b, 0.3, [50, 57, 62, 69], 1.5, 0.45)
      noise(b, { at: 0.3, dur: 1.4, filter: 'high', f0: 4000, vol: 0.1, k: 4 })
      return finish(b, 0.9, 1.2)
    },
  },
  win: {
    vol: 0.65, wet: 0.45, gap: 1,
    make: () => {
      const b = buf(3.4)
      const lead = [[72, 0, 0.14], [72, 0.15, 0.14], [72, 0.3, 0.14], [76, 0.45, 0.45], [74, 0.95, 0.2], [76, 1.15, 0.2], [79, 1.35, 1.9]]
      for (const [n, at, d] of lead) brass(b, at, hz(n), d + 0.08, 0.5)
      fanfare(b, 0.45, [48, 60, 64, 67], 0.5, 0.3)
      fanfare(b, 0.95, [55, 59, 62, 67], 0.4, 0.3)
      fanfare(b, 1.35, [48, 60, 64, 67, 72], 1.9, 0.32)
      for (const at of [0, 0.45, 0.95, 1.35]) drum(b, at, 0.7, 100)
      arp(b, [84, 88, 91, 96, 91, 96], 0.08, 1, 0.2, 1.4)
      noise(b, { at: 1.35, dur: 1.8, filter: 'high', f0: 4500, vol: 0.1, k: 3.5 })
      return finish(b, 0.9, 1.2)
    },
  },
  lose: {
    vol: 0.55, wet: 0.45, gap: 1,
    make: () => {
      const b = buf(3)
      const lead = [[67, 0, 0.4], [66, 0.4, 0.4], [65, 0.8, 0.4], [64, 1.2, 1.6]]
      for (const [n, at, d] of lead) brass(b, at, hz(n), d + 0.1, 0.5)
      fanfare(b, 1.2, [45, 52, 57, 60], 1.7, 0.3)
      drum(b, 0, 0.6, 80)
      drum(b, 1.2, 0.8, 70)
      return finish(b)
    },
  },
  draw: {
    vol: 0.5, wet: 0.45, gap: 1,
    make: () => {
      const b = buf(2.2)
      fanfare(b, 0, [55, 62, 67], 0.5, 0.4)
      fanfare(b, 0.5, [53, 60, 67, 72], 1.6, 0.4)
      drum(b, 0, 0.6)
      drum(b, 0.5, 0.7)
      return finish(b)
    },
  },
  count: {
    vol: 0.15, vary: 0.03, gap: 0.04,
    make: () => {
      const b = buf(0.05)
      tone(b, { f0: 1800, f1: 1400, dur: 0.04, wave: 'tri', vol: 1, k: 5 })
      return finish(b)
    },
  },
  star: {
    vol: 0.35, wet: 0.4, gap: 0.08,
    make: () => {
      const b = buf(0.7)
      bell(b, 0, hz(84), 0.7, 0.6)
      bell(b, 0.04, hz(91), 0.6, 0.4)
      return finish(b)
    },
  },
  gust: {
    vol: 0.3, wet: 0.2, vary: 0.15, gap: 1,
    make: () => {
      const b = buf(1.6)
      noise(b, { dur: 1.6, filter: 'band', f0: 300, f1: 900, q: 3, vol: 1, a: 0.6, k: 3 })
      noise(b, { dur: 1.6, filter: 'band', f0: 700, f1: 1300, q: 8, vol: 0.5, a: 0.7, k: 3 })
      return finish(b)
    },
  },
  thunder: {
    vol: 0.6, wet: 0.5, vary: 0.15, gap: 2,
    make: () => {
      const b = buf(3)
      noise(b, { dur: 0.4, f0: 2500, f1: 400, vol: 0.5, a: 0.01, k: 4 })
      for (let i = 0; i < 5; i++) noise(b, { at: i * 0.35 + rand(0, 0.2), dur: 1.4, f0: 400, f1: 100, brown: true, vol: 1 - i * 0.15, a: 0.1, k: 3 })
      noise(b, { dur: 2.5, filter: 'band', f0: 350, f1: 150, vol: 0.5, a: 0.1, k: 3, am: [4, 0.6] })
      return finish(b, 0.9, 1.5)
    },
  },

  // ---------- Interface ----------
  click: {
    vol: 0.3, gap: 0.03,
    make: () => {
      const b = buf(0.08)
      tone(b, { f0: 1100, f1: 600, dur: 0.05, vol: 0.8, a: 0.001, k: 5 })
      noise(b, { dur: 0.015, filter: 'band', f0: 3500, q: 2, vol: 0.8, a: 0.0005, k: 5 })
      tone(b, { f0: 220, f1: 140, dur: 0.05, vol: 0.6, k: 5 })
      return finish(b)
    },
  },
  tick: {
    vol: 0.12, gap: 0.035,
    make: () => {
      const b = buf(0.03)
      tone(b, { f0: 2400, f1: 1800, dur: 0.02, vol: 0.7, a: 0.0005, k: 6 })
      noise(b, { dur: 0.01, filter: 'band', f0: 4000, q: 3, vol: 0.8, a: 0.0005, k: 6 })
      return finish(b)
    },
  },
  select: {
    vol: 0.28, wet: 0.1, gap: 0.04,
    make: () => {
      const b = buf(0.2)
      tone(b, { f0: 660, dur: 0.08, wave: 'tri', vol: 0.6, k: 4 })
      tone(b, { at: 0.04, f0: 990, dur: 0.15, wave: 'tri', vol: 0.6, k: 5 })
      return finish(b)
    },
  },
  back: {
    vol: 0.25, gap: 0.05,
    make: () => {
      const b = buf(0.18)
      tone(b, { f0: 800, dur: 0.07, wave: 'tri', vol: 0.6, k: 4 })
      tone(b, { at: 0.04, f0: 540, dur: 0.13, wave: 'tri', vol: 0.6, k: 5 })
      return finish(b)
    },
  },
  toggle: {
    vol: 0.3, gap: 0.04,
    make: () => {
      const b = buf(0.1)
      noise(b, { dur: 0.02, filter: 'band', f0: 2200, q: 3, vol: 1, a: 0.0005, k: 5 })
      tone(b, { f0: 400, f1: 250, dur: 0.04, vol: 0.7, k: 5 })
      noise(b, { at: 0.035, dur: 0.02, filter: 'band', f0: 3200, q: 3, vol: 0.7, k: 5 })
      return finish(b)
    },
  },
  deny: {
    vol: 0.18, gap: 0.2,
    make: () => {
      const b = buf(0.25)
      for (const at of [0, 0.1]) tone(b, { at, f0: 150, dur: 0.09, wave: 'square', vol: 0.6, a: 0.005, hold: 0.04, k: 4, lp: [900, 600] })
      return finish(b)
    },
  },
  open: {
    vol: 0.25, wet: 0.1, gap: 0.1,
    make: () => {
      const b = buf(0.3)
      noise(b, { dur: 0.25, filter: 'band', f0: 500, f1: 2500, q: 1.5, vol: 1, a: 0.08, k: 4 })
      tone(b, { f0: 300, f1: 500, dur: 0.15, vol: 0.3, a: 0.02, k: 4 })
      return finish(b)
    },
  },
  close: {
    vol: 0.22, wet: 0.1, gap: 0.1,
    make: () => {
      const b = buf(0.25)
      noise(b, { dur: 0.2, filter: 'band', f0: 2200, f1: 500, q: 1.5, vol: 1, a: 0.04, k: 4 })
      tone(b, { f0: 450, f1: 280, dur: 0.12, vol: 0.3, a: 0.01, k: 4 })
      return finish(b)
    },
  },
  equip: {
    vol: 0.35, wet: 0.1, vary: 0.05, gap: 0.06,
    make: () => {
      const b = buf(0.3)
      noise(b, { dur: 0.05, filter: 'band', f0: 2500, f1: 3500, q: 3, vol: 0.8, a: 0.01, k: 4 })
      metal(b, 0.05, 900, 0.2, 0.4)
      noise(b, { at: 0.05, dur: 0.03, filter: 'band', f0: 1800, q: 2, vol: 1.2, k: 5 })
      tone(b, { at: 0.05, f0: 200, f1: 100, dur: 0.08, vol: 0.8, k: 5 })
      return finish(b)
    },
  },
  pick: {
    vol: 0.4, wet: 0.25, vary: 0.03, gap: 0.06,
    make: () => {
      const b = buf(0.6)
      tone(b, { f0: 180, f1: 80, dur: 0.12, vol: 0.9, k: 5 })
      metal(b, 0, 700, 0.2, 0.25)
      arp(b, [79, 86], 0.06, 0.5, 0.45, 0.03)
      return finish(b)
    },
  },
  deploy: {
    vol: 0.6, wet: 0.35, gap: 0.5,
    make: () => {
      const b = buf(1.2)
      drum(b, 0, 1, 100)
      metal(b, 0, 400, 0.6, 0.3)
      noise(b, { dur: 0.9, filter: 'band', f0: 300, f1: 3000, q: 1.5, vol: 0.7, a: 0.4, k: 4 })
      fanfare(b, 0.02, [50, 57, 62], 0.9, 0.3)
      return finish(b, 0.9, 1.3)
    },
  },
  whoosh: {
    vol: 0.35, wet: 0.2, vary: 0.1, gap: 0.2,
    make: () => {
      const b = buf(0.7)
      noise(b, { dur: 0.7, filter: 'band', f0: 250, f1: 1800, q: 1.2, vol: 1, a: 0.3, k: 4 })
      return finish(b)
    },
  },
}

export function renderSfx(name: Sfx, take = 0): Buf {
  let h = 7
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0
  reseed(Math.abs(h) + take * 101)
  return SFX[name].make(take)
}

// ---------- Loops ----------

export type Loop = 'flight' | 'burn' | 'hum' | 'wind' | 'rain' | 'surf' | 'lava' | 'forest' | 'night' | 'drone'

const LOOPS: Record<Loop, () => Buf> = {
  flight: () => {
    const b = buf(1.25)
    tone(b, { f0: 800, dur: 1.25, vol: 0.5, a: 0, k: 0, hold: 2 })
    noise(b, { dur: 1.25, filter: 'band', f0: 1200, q: 2, vol: 1.2, a: 0, k: 0, hold: 2 })
    return loop(finish(b), 0.25)
  },
  burn: () => {
    const b = buf(2.25)
    noise(b, { dur: 2.25, f0: 700, vol: 1, a: 0, k: 0, hold: 3, am: [8, 0.4] })
    noise(b, { dur: 2.25, filter: 'band', f0: 2000, vol: 0.5, a: 0, k: 0, hold: 3 })
    for (let i = 0; i < 4; i++) crackle(b, { at: i * 0.55, dur: 0.55, n: 12, vol: 0.8 })
    return loop(finish(b))
  },
  hum: () => {
    const b = buf(1.25)
    tone(b, { f0: 110, dur: 1.25, wave: 'saw', vol: 0.6, a: 0, k: 0, hold: 2, lp: [1200, 1200] })
    tone(b, { f0: 166, dur: 1.25, wave: 'saw', vol: 0.4, a: 0, k: 0, hold: 2, lp: [1500, 1500] })
    tone(b, { f0: 440, dur: 1.25, vol: 0.2, a: 0, k: 0, hold: 2, vib: [8, 0.02] })
    return loop(finish(b))
  },
  wind: () => {
    const b = buf(7)
    noise(b, { dur: 7, filter: 'band', f0: 380, q: 1.2, vol: 1, a: 0, k: 0, hold: 8, am: [1 / 6, 0.5] })
    noise(b, { dur: 7, filter: 'band', f0: 900, q: 6, vol: 0.5, a: 0, k: 0, hold: 8, am: [1 / 3, 0.8] })
    return loop(finish(b), 1)
  },
  rain: () => {
    const b = buf(5)
    noise(b, { dur: 5, filter: 'high', f0: 1800, vol: 0.5, a: 0, k: 0, hold: 6 })
    noise(b, { dur: 5, f0: 900, vol: 0.5, a: 0, k: 0, hold: 6 })
    for (let i = 0; i < 20; i++) crackle(b, { at: i * 0.25, dur: 0.25, n: 10, vol: 0.5, f0: 1500, f1: 5000, len: 0.006 })
    return loop(finish(b), 1)
  },
  surf: () => {
    const b = buf(9)
    noise(b, { dur: 9, f0: 900, vol: 1, a: 0, k: 0, hold: 10, am: [1 / 4, 0.85] })
    noise(b, { dur: 9, filter: 'high', f0: 2500, vol: 0.15, a: 0, k: 0, hold: 10, am: [1 / 4, 0.95] })
    return loop(finish(b), 1)
  },
  lava: () => {
    const b = buf(6)
    noise(b, { dur: 6, f0: 220, brown: true, vol: 1, a: 0, k: 0, hold: 7, am: [0.4, 0.4] })
    noise(b, { dur: 6, filter: 'band', f0: 300, vol: 0.5, a: 0, k: 0, hold: 7, am: [0.6, 0.5] })
    for (let i = 0; i < 12; i++) tone(b, { at: rand(0, 5.8), f0: rand(90, 160), f1: rand(200, 320), dur: 0.12, vol: 0.5, a: 0.01, k: 4 })
    for (let i = 0; i < 12; i++) crackle(b, { at: i * 0.5, dur: 0.5, n: 4, vol: 0.4 })
    return loop(finish(b), 1)
  },
  forest: () => {
    const b = buf(9)
    noise(b, { dur: 9, filter: 'band', f0: 600, vol: 0.25, a: 0, k: 0, hold: 10, am: [0.25, 0.5] })
    for (let i = 0; i < 6; i++) {
      const at = rand(0.5, 8)
      const f = rand(2400, 3600)
      const n = Math.floor(rand(2, 6))
      const v = rand(0.15, 0.4)
      for (let j = 0; j < n; j++) tone(b, { at: at + j * 0.11, f0: f, f1: f * rand(1.15, 1.4), dur: 0.08, vol: v, a: 0.015, k: 3, vib: [40, 0.04] })
    }
    return loop(finish(b), 1)
  },
  night: () => {
    const b = buf(7)
    noise(b, { dur: 7, filter: 'band', f0: 400, vol: 0.3, a: 0, k: 0, hold: 8, am: [1 / 3, 0.5] })
    for (const [f, off] of [[4200, 0], [4600, 0.37]])
      for (let t = off; t < 6.8; t += 0.75) for (let j = 0; j < 3; j++) tone(b, { at: t + j * 0.045, f0: f, dur: 0.035, vol: 0.12, a: 0.008, k: 3 })
    return loop(finish(b), 1)
  },
  drone: () => {
    const b = buf(7)
    tone(b, { f0: 110, dur: 7, vol: 0.6, a: 0, k: 0, hold: 8, vib: [0.5, 0.01] })
    tone(b, { f0: 164.5, dur: 7, vol: 0.4, a: 0, k: 0, hold: 8, fm: [2, 1.5] })
    noise(b, { dur: 7, filter: 'band', f0: 1400, q: 10, vol: 0.6, a: 0, k: 0, hold: 8, am: [1 / 3, 0.9] })
    for (let i = 0; i < 5; i++) bell(b, rand(0.5, 5.5), hz(84 + Math.floor(rand(0, 8))), 1.2, 0.12)
    return loop(finish(b), 1)
  },
}

export function renderLoop(name: Loop): Buf {
  reseed(name.length * 977 + name.charCodeAt(0))
  return LOOPS[name]()
}
