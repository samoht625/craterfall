/** A small offline synthesizer that renders sound effects and instruments into sample buffers. */

export const RATE = 32000
const TAU = Math.PI * 2

let seed = 0x9e3779b9
export function reseed(s: number) {
  seed = (s * 2654435761) >>> 0 || 1
}
/** Uniform noise in [-1, 1]. */
export function white() {
  seed ^= seed << 13
  seed ^= seed >>> 17
  seed ^= seed << 5
  return ((seed >>> 0) / 2147483648) - 1
}
export const rand = (a = 0, b = 1) => a + ((white() + 1) / 2) * (b - a)

export type Buf = Float32Array<ArrayBuffer>
export const buf = (sec: number): Buf => new Float32Array(Math.max(1, Math.ceil(sec * RATE)))

export type Wave = 'sine' | 'tri' | 'saw' | 'square'
export type Filter = 'low' | 'band' | 'high'

/** State-variable filter (Chamberlin, double sampled for stability). */
class Svf {
  private lo = 0
  private bp = 0
  private f = 0.1
  private q = 1
  constructor(private mode: Filter, q: number) {
    this.q = 1 / Math.max(0.75, q)
  }
  set(freq: number) {
    this.f = 2 * Math.sin((Math.PI * Math.min(freq, RATE * 0.18)) / (RATE * 2))
  }
  run(x: number) {
    let hi = x - this.lo - this.q * this.bp
    this.bp += this.f * hi
    this.lo += this.f * this.bp
    hi = x - this.lo - this.q * this.bp
    this.bp += this.f * hi
    this.lo += this.f * this.bp
    return this.mode === 'low' ? this.lo : this.mode === 'band' ? this.bp : hi
  }
}

interface Env {
  at?: number
  dur: number
  vol?: number
  /** Attack in seconds. */
  a?: number
  /** Shape of the decay: higher falls faster. 0 holds the level. */
  k?: number
  /** Seconds held at full level before the decay. */
  hold?: number
}

function envelope(e: Env, t: number) {
  const a = e.a ?? 0.002
  if (t < a) return t / a
  const hold = e.hold ?? 0
  const u = (t - a - hold) / Math.max(1e-4, e.dur - a - hold)
  if (u < 0) return 1
  const k = e.k ?? 4
  // An exponential fall that still reaches silence at the end.
  return k <= 0 ? Math.min(1, (1 - u) * 8) : Math.exp(-k * u) * (1 - u * u)
}

const sweep = (f0: number, f1: number, u: number, curve = 1) => (f0 === f1 ? f0 : f0 * (f1 / f0) ** (curve === 1 ? u : 1 - (1 - u) ** curve))

export interface ToneOpts extends Env {
  f0: number
  f1?: number
  wave?: Wave
  /** Above 1 the pitch sweep happens early. */
  curve?: number
  /** Vibrato rate in Hz and depth as a fraction of the pitch. */
  vib?: [number, number]
  /** Frequency modulation ratio and index. */
  fm?: [number, number]
  /** Low-pass cutoff sweep. */
  lp?: [number, number]
  q?: number
  /** Saturation amount. */
  drive?: number
}

function osc(w: Wave, p: number) {
  switch (w) {
    case 'sine':
      return Math.sin(p * TAU)
    case 'tri':
      return 1 - 4 * Math.abs(p - 0.5)
    case 'saw':
      return 2 * p - 1
    case 'square':
      return p < 0.5 ? 0.8 : -0.8
    default: {
      const never: never = w
      return never
    }
  }
}

export function tone(out: Buf, o: ToneOpts) {
  const start = Math.floor((o.at ?? 0) * RATE)
  const n = Math.min(Math.floor(o.dur * RATE), out.length - start)
  const w = o.wave ?? 'sine'
  const vol = o.vol ?? 0.5
  const f1 = o.f1 ?? o.f0
  const filt = o.lp ? new Svf('low', o.q ?? 0.8) : null
  let p = 0
  let m = 0
  let f = o.f0
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const u = i / n
    if ((i & 15) === 0) {
      f = sweep(o.f0, f1, u, o.curve)
      if (o.vib) f *= 1 + Math.sin(t * o.vib[0] * TAU) * o.vib[1]
      if (filt) filt.set(sweep(o.lp![0], o.lp![1], u, o.curve))
    }
    p += f / RATE
    if (p >= 1) p -= Math.floor(p)
    let s: number
    if (o.fm) {
      m += (f * o.fm[0]) / RATE
      if (m >= 1) m -= Math.floor(m)
      s = Math.sin(p * TAU + Math.sin(m * TAU) * o.fm[1] * (1 - u))
    } else s = osc(w, p)
    if (filt) s = filt.run(s)
    if (o.drive) s = Math.tanh(s * o.drive)
    out[start + i] += s * vol * envelope(o, t)
  }
}

export interface NoiseOpts extends Env {
  f0: number
  f1?: number
  filter?: Filter
  q?: number
  curve?: number
  /** Amplitude flutter: rate in Hz and depth 0-1. */
  am?: [number, number]
  drive?: number
  /** Darker, rumbling noise source. */
  brown?: boolean
}

export function noise(out: Buf, o: NoiseOpts) {
  const start = Math.floor((o.at ?? 0) * RATE)
  const n = Math.min(Math.floor(o.dur * RATE), out.length - start)
  const filt = new Svf(o.filter ?? 'low', o.q ?? 0.8)
  const vol = o.vol ?? 0.5
  const f1 = o.f1 ?? o.f0
  let b = 0
  let f = o.f0
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    if ((i & 15) === 0) {
      f = sweep(o.f0, f1, i / n, o.curve)
      filt.set(f)
    }
    let x = white()
    if (o.brown) {
      b = (b + 0.06 * x) * 0.995
      x = b * 3.2
    }
    let s = filt.run(x)
    // Low-passed noise loses level as the cutoff drops.
    if ((o.filter ?? 'low') === 'low' && !o.brown) s *= Math.min(5, Math.sqrt(4000 / Math.max(80, f)))
    if (o.drive) s = Math.tanh(s * o.drive)
    let g = vol * envelope(o, t)
    if (o.am) g *= 1 - o.am[1] * (0.5 + 0.5 * Math.sin(t * o.am[0] * TAU))
    out[start + i] += s * g
  }
}

/** Scattered clicks: debris, crackle and static. */
export function crackle(out: Buf, o: { at?: number; dur: number; n: number; vol?: number; f0?: number; f1?: number; len?: number; q?: number }) {
  for (let i = 0; i < o.n; i++) {
    const u = rand() ** 1.6
    noise(out, { at: (o.at ?? 0) + u * o.dur, dur: (o.len ?? 0.012) * rand(0.5, 1.6), filter: 'band', f0: rand(o.f0 ?? 800, o.f1 ?? 4000), q: o.q ?? 1.5, vol: (o.vol ?? 0.4) * rand(0.3, 1) * (1 - u * 0.8), a: 0.0005, k: 5 })
  }
}

/** Struck metal: inharmonic partials. */
export function metal(out: Buf, at: number, f: number, dur: number, vol: number) {
  const parts = [1, 1.59, 2.14, 2.83, 3.71]
  parts.forEach((r, i) => {
    if (f * r < RATE * 0.4) tone(out, { at, f0: f * r * rand(0.99, 1.01), dur: dur * (1 - i * 0.14), vol: vol / (1 + i * 0.7), a: 0.001, k: 5 })
  })
}

/** A bright bell or chime. */
export function bell(out: Buf, at: number, f: number, dur: number, vol: number) {
  tone(out, { at, f0: f, dur, vol, a: 0.002, k: 5, fm: [3.5, 1.2] })
  tone(out, { at, f0: f * 2, dur: dur * 0.5, vol: vol * 0.25, a: 0.002, k: 6 })
}

/** A brassy chord voice. */
export function brass(out: Buf, at: number, f: number, dur: number, vol: number) {
  for (const d of [0.996, 1.004]) tone(out, { at, f0: f * d, dur, vol: vol * 0.5, wave: 'saw', a: 0.03, hold: dur * 0.45, k: 3, lp: [f * 7, f * 2], curve: 2, vib: [5.5, 0.003] })
}

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** Soft-clips, normalizes to `peak` and fades the tail. */
export function finish(out: Buf, peak = 0.9, drive = 0): Buf {
  let max = 1e-6
  for (let i = 0; i < out.length; i++) max = Math.max(max, Math.abs(out[i]))
  let g = 1 / max
  if (drive > 0) {
    const norm = 1 / Math.tanh(drive)
    for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * g * drive) * norm
    g = 1
  }
  const tail = Math.min(out.length, Math.floor(RATE * 0.01))
  for (let i = 0; i < out.length; i++) out[i] *= g * peak
  for (let i = 0; i < tail; i++) out[out.length - 1 - i] *= i / tail
  return out
}

/** Crossfades the end of a buffer into its start so it loops without a click. */
export function loop(src: Buf, fade = 0.25): Buf {
  const x = Math.floor(fade * RATE)
  const n = src.length - x
  const out = new Float32Array(n)
  out.set(src.subarray(0, n))
  for (let i = 0; i < x; i++) {
    const u = i / x
    out[i] = src[i] * Math.sqrt(u) + src[n + i] * Math.sqrt(1 - u)
  }
  return out
}
