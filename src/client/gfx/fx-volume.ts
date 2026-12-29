import { clamp01, look, noiseTiles, seeded, smooth } from './fx-noise'

/** A shaded cloud field: coverage, lighting and heat, each 0..1. */
export interface Field {
  n: number
  a: Float32Array
  lit: Float32Array
  heat: Float32Array
}

interface Lobe {
  x: number
  y: number
  r: number
  z: number
  hot: number
  /** Outward drift over life. */
  dx: number
  dy: number
}

export type RGB3 = readonly [number, number, number]

/** 256-entry color table from [position, r, g, b] stops. */
export function ramp(stops: readonly (readonly [number, number, number, number])[]) {
  const out = new Uint8ClampedArray(256 * 3)
  for (let i = 0; i < 256; i++) {
    const t = i / 255
    let k = 0
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++
    const p = stops[k]
    const q = stops[k + 1]
    const f = clamp01((t - p[0]) / (q[0] - p[0] || 1))
    out[i * 3] = p[1] + (q[1] - p[1]) * f
    out[i * 3 + 1] = p[2] + (q[2] - p[2]) * f
    out[i * 3 + 2] = p[3] + (q[3] - p[3]) * f
  }
  return out
}

export const FIRE_RAMP = ramp([
  [0, 80, 20, 12],
  [0.16, 150, 34, 12],
  [0.32, 212, 64, 14],
  [0.48, 246, 112, 20],
  [0.64, 255, 160, 36],
  [0.8, 255, 200, 80],
  [0.93, 255, 236, 160],
  [1, 255, 252, 230],
])

function field(n: number): Field {
  return { n, a: new Float32Array(n * n), lit: new Float32Array(n * n), heat: new Float32Array(n * n) }
}

/** Cluster of billows filling a unit disc. */
function cluster(seed: number, count: number, spread: number, sub = 0): Lobe[] {
  const rnd = seeded(seed)
  const lobes: Lobe[] = [{ x: 0, y: 0.02, r: 0.5, z: 0.05, hot: 1.05, dx: 0, dy: -0.03 }]
  for (let i = 0; i < count; i++) {
    const q = (i + 0.5) / count
    const a = i * 2.39996 + rnd() * 0.8
    const d = (0.12 + Math.sqrt(q) * 0.46) * spread
    const r = (0.34 - q * 0.14) * (0.8 + rnd() * 0.4)
    const x = Math.cos(a) * d
    const y = Math.sin(a) * d * 0.95
    const drift = 0.04 + rnd() * 0.1
    const hot = 0.8 + rnd() * 0.4
    const z = 0.12 - q * 0.16 + rnd() * 0.12 + y * 0.04
    lobes.push({ x, y, r, z, hot, dx: Math.cos(a) * drift, dy: Math.sin(a) * drift - 0.04 * rnd() })
    for (let k = 0; k < sub; k++) {
      const b = a + (rnd() - 0.5) * 3.4
      const o = r * (0.45 + rnd() * 0.35)
      lobes.push({ x: x + Math.cos(b) * o, y: y + Math.sin(b) * o - r * 0.15, r: r * (0.35 + rnd() * 0.25), z: z + r * 0.55, hot: hot * (0.85 + rnd() * 0.3), dx: Math.cos(a) * drift * 1.2, dy: Math.sin(a) * drift * 1.2 })
    }
  }
  return lobes
}

interface Shape {
  lobes: Lobe[]
  seed: number
}

const scratch = { h: new Float32Array(0), hot: new Float32Array(0), blur: new Float32Array(0), tmp: new Float32Array(0) }
function buffers(n: number) {
  if (scratch.h.length < n * n) {
    scratch.h = new Float32Array(n * n)
    scratch.hot = new Float32Array(n * n)
    scratch.blur = new Float32Array(n * n)
    scratch.tmp = new Float32Array(n * n)
  }
  return scratch
}

function boxBlur(src: Float32Array, dst: Float32Array, tmp: Float32Array, n: number, r: number) {
  const k = 1 / (r * 2 + 1)
  for (let y = 0; y < n; y++) {
    const o = y * n
    let s = 0
    for (let i = -r; i <= r; i++) s += src[o + Math.min(n - 1, Math.max(0, i))]
    for (let x = 0; x < n; x++) {
      tmp[o + x] = s * k
      s += src[o + Math.min(n - 1, x + r + 1)] - src[o + Math.max(0, x - r)]
    }
  }
  for (let x = 0; x < n; x++) {
    let s = 0
    for (let i = -r; i <= r; i++) s += tmp[Math.min(n - 1, Math.max(0, i)) * n + x]
    for (let y = 0; y < n; y++) {
      dst[y * n + x] = s * k
      s += tmp[Math.min(n - 1, y + r + 1) * n + x] - tmp[Math.max(0, y - r) * n + x]
    }
  }
}

interface Phase {
  /** How far lobes have drifted, 0..1. */
  drift: number
  /** Noise scroll. */
  flow: number
  /** Overall temperature. */
  temp: number
  /** Erosion threshold, 0..1. */
  erode: number
  /** Edge softness. */
  soft: number
  scale: number
  merge: number
  detail: number
  core?: (u: number, v: number) => number
  /** Noise frequency multiplier. */
  freq?: number
  /** Skip the round edge mask. */
  boxy?: boolean
  /** Lighting contrast. */
  relief?: number
  /** Translucency of thin regions. */
  wisp?: number
  /** Strength of noise in the outline. */
  rough?: number
  /** How much each billow's form shows in the heat. */
  form?: number
  /** Width of the heat falloff from the core. */
  spread?: number
}

function shade(shape: Shape, n: number, ph: Phase): Field {
  const T = noiseTiles()
  const { h, hot, blur, tmp } = buffers(n)
  const len = n * n
  h.fill(0, 0, len)
  hot.fill(0.8, 0, len)
  const half = n / 2
  const ox = (shape.seed * 37) % 128
  const oy = (shape.seed * 71) % 128
  const k = ph.merge
  for (const L of shape.lobes) {
    const cx = (L.x + L.dx * ph.drift) * ph.scale
    const cy = (L.y + L.dy * ph.drift) * ph.scale
    const r = L.r * ph.scale * (1 + ph.drift * 0.1)
    const x0 = Math.max(0, Math.floor((cx - r + 1) * half))
    const x1 = Math.min(n - 1, Math.ceil((cx + r + 1) * half))
    const y0 = Math.max(0, Math.floor((cy - r + 1) * half))
    const y1 = Math.min(n - 1, Math.ceil((cy + r + 1) * half))
    const inv = 1 / (r * r)
    for (let y = y0; y <= y1; y++) {
      const dy = (y + 0.5) / half - 1 - cy
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5) / half - 1 - cx
        const q = 1 - (dx * dx + dy * dy) * inv
        if (q <= 0) continue
        const s = Math.sqrt(q)
        const v = s * r * 1.3 + L.z * Math.min(1, q * 2.2)
        const i = y * n + x
        const cur = h[i]
        // Smooth union keeps creases soft.
        const m = clamp01(0.5 + (0.5 * (v - cur)) / k)
        h[i] = cur + (v - cur) * m + k * m * (1 - m) * 0.5
        hot[i] += (L.hot - hot[i]) * m
      }
    }
  }
  boxBlur(h, blur, tmp, n, Math.max(2, Math.round(n / 16)))

  const f = field(n)
  const fs = (128 / n) * (ph.freq ?? 1)
  const flow = ph.flow
  const live = Math.min(1, ph.temp * 1.8)
  const rough = ph.rough ?? 1
  const form = ph.form ?? 0
  const floor = ph.spread ?? 0.36
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x
      const env = blur[i]
      if (env <= 0.004 && h[i] <= 0) {
        tmp[i] = 0
        continue
      }
      const u = (x + 0.5) / half - 1
      const v = (y + 0.5) / half - 1
      const d = Math.sqrt(u * u + v * v)
      const sx = x * fs + ox
      const sy = y * fs + oy + flow
      const b = look(T.curl, sx * 1.2, sy * 1.2)
      const nz = look(T.turb, sx * 1.1 + 31, sy * 1.1 + flow * 0.8)
      const base = h[i]
      const mask = smooth(0.01, 0.12, env)
      const dens = (Math.min(1.1, base * 1.6 + env * 1.4) + ((b - 0.45) * 0.55 + (nz - 0.5) * 0.6) * rough) * mask
      const cut = 0.14 + ph.erode * (1.05 + (0.5 - nz) * 0.9 + (0.5 - b) * 0.5)
      const edge = ph.boxy ? clamp01((0.99 - Math.max(Math.abs(u), Math.abs(v))) * 14) : clamp01((0.98 - d) * 8)
      let al = smooth(cut, cut + ph.soft + ph.erode * 0.9, dens) * edge
      if (ph.wisp) al *= 1 - ph.wisp + ph.wisp * smooth(0.1, 1.3, base * 1.4 + env * 1.6 + (nz - 0.5) * 0.8)
      f.a[i] = al
      tmp[i] = base + (b - 0.5) * ph.detail + (nz - 0.5) * ph.detail * 0.6
      if (ph.temp > 0) {
        // Creases between billows hold their heat longest.
        const crease = (env - base) * 4 + (0.5 - b) * 1.1
        const core = ph.core ? ph.core(u, v) : 1.05 - d * 0.75
        const early = clamp01(ph.temp - 0.5)
        const hv = ph.temp * (floor + core * (0.96 - floor)) * hot[i] + (nz - 0.5) * 0.7 * live + crease * 0.4 * live * (1 - early * 0.7) + (b - 0.5) * 0.5 * early + (look(T.warp, sx * 0.7 + 11, sy * 0.7) - 0.5) * 0.4 * live
        const hh = hv * (0.55 + 0.45 * smooth(0.15, 0.95, dens))
        f.heat[i] = clamp01(hh > 0.75 ? 0.75 + (hh - 0.75) * 0.5 : hh)
      }
    }
  }
  // Lighting from the upper left.
  const st = Math.max(1, Math.round(n / 48))
  const relief = ph.relief ?? 1
  const g = (((n / 64) * 10) / st) * relief
  const o1 = Math.round(n * 0.05)
  for (let y = 0; y < n; y++) {
    const yu = Math.max(0, y - st) * n
    const yd = Math.min(n - 1, y + st) * n
    const v = (y / n) * 2 - 1
    for (let x = 0; x < n; x++) {
      const i = y * n + x
      if (f.a[i] <= 0) continue
      const xl = Math.max(0, x - st)
      const xr = Math.min(n - 1, x + st)
      const gx = (tmp[y * n + xr] - tmp[y * n + xl]) * g
      const gy = (tmp[yd + x] - tmp[yu + x]) * g
      const lam = (gx * 0.45 + gy * 0.8 + 0.5) / Math.sqrt(gx * gx + gy * gy + 1)
      let sh = 0
      const me = tmp[i]
      for (let j = 1; j <= 3; j++) {
        const o = j * o1
        const sx = Math.max(0, x - ((o * 0.5) | 0))
        const sy = Math.max(0, y - o)
        const diff = tmp[sy * n + sx] - me - j * 0.04
        if (diff > sh) sh = diff
      }
      const ao = (h[i] - blur[i]) * 1.6
      const l = clamp01(0.2 + (lam - 0.3) * 0.95 - Math.min(0.4, sh * 1.5) * relief + ao * 1.3 * relief - v * 0.22 + (1 - relief) * 0.1)
      f.lit[i] = l
      // Billow tops catch the glow while crevices sink into shadow.
      if (form && f.heat[i] > 0) f.heat[i] = clamp01(f.heat[i] + (l - 0.5) * form * live)
    }
  }
  return f
}

/** Paints a field: lit soot blended toward the heat ramp. */
export function colorize(f: Field, out: Uint8ClampedArray, dark: RGB3, light: RGB3, table: Uint8ClampedArray | null, alpha = 1, emit = 1) {
  const len = f.n * f.n
  for (let i = 0; i < len; i++) {
    const o = i * 4
    const a = f.a[i]
    if (a <= 0.004) {
      out[o] = dark[0]
      out[o + 1] = dark[1]
      out[o + 2] = dark[2]
      out[o + 3] = 0
      continue
    }
    const l = f.lit[i]
    let r = dark[0] + (light[0] - dark[0]) * l
    let g = dark[1] + (light[1] - dark[1]) * l
    let b = dark[2] + (light[2] - dark[2]) * l
    let al = a * alpha
    if (table) {
      const hv = f.heat[i]
      if (hv > 0.02) {
        const k = ((hv * 255) | 0) * 3
        const m = smooth(0.1, 0.32, hv) * emit
        // Keep a little form inside the flame.
        const s = 0.86 + l * 0.22
        r += (table[k] * s - r) * m
        g += (table[k + 1] * s - g) * m
        b += (table[k + 2] * s - b) * m
        al = a * (alpha + (1 - alpha) * m)
      }
    }
    out[o] = r
    out[o + 1] = g
    out[o + 2] = b
    out[o + 3] = al * 255
  }
}

/** Returns a function that shades one frame of a fireball at life `t`. */
export function fireball(seed: number, n: number) {
  const lobes = cluster(seed, 14, 0.9, 1)
  const rnd = seeded(seed * 7 + 1)
  // Tongues thrown out unevenly break the round outline.
  const off = rnd() * 6.28
  for (let i = 0; i < 6; i++) {
    const a = off + (i / 6) * 6.28 + (rnd() - 0.5) * 0.7
    const reach = 0.55 + rnd() * 0.2
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    for (let k = 0; k < 3; k++) {
      const d = reach * (0.6 + k * 0.2)
      lobes.push({ x: ca * d, y: sa * d, r: 0.2 - k * 0.045 + rnd() * 0.04, z: 0.02 + rnd() * 0.1, hot: 1.05 - k * 0.08 + rnd() * 0.2, dx: ca * 0.08, dy: sa * 0.08 - 0.06 })
    }
  }
  const shape = { lobes, seed }
  return (t: number) =>
    shade(shape, n, {
      drift: 1 - (1 - t) ** 2,
      flow: t * 34,
      temp: 1.12 * (1 - t) ** 1.2,
      erode: smooth(0.45, 1.1, t) * 0.55,
      soft: 0.22 + t * 0.5,
      scale: 0.96,
      merge: 0.1,
      detail: 0.2,
      rough: 1.25,
      form: 0.28,
      spread: 0.2,
      core: (u, v) => 1.08 - Math.sqrt(u * u + (v - 0.08) * (v - 0.08)) * 1.05,
    })
}

export function puffField(seed: number, n: number, t: number, temp = 0): Field {
  const shape = { lobes: cluster(seed, 11, 0.95, 1), seed }
  return shade(shape, n, { drift: t, flow: t * 16, temp, erode: t * 0.45, soft: 0.6 + t * 0.6, scale: 1.02, merge: 0.18, detail: 0.2, relief: 0.7, wisp: 0.5, freq: 0.85, rough: 1.2 })
}

/** Mushroom cloud growing out of a ground fireball. Ground sits near v = 0.75. */
export function mushroomField(n: number, t: number): Field {
  const rnd = seeded(4242)
  const grow = 1 - (1 - Math.min(1, t * 1.8)) ** 2.2
  const ball = 1 - grow
  const ground = 0.66
  const capY = 0.26 - 0.7 * grow - t * 0.05
  const capW = 0.4 + grow * 0.22 + t * 0.06
  const capH = 0.38 - grow * 0.12 + t * 0.03
  const lobes: Lobe[] = []
  const put = (x: number, y: number, r: number, z: number, hot: number) => lobes.push({ x, y, r, z, hot, dx: 0, dy: 0 })
  // Base surge rolling outward.
  for (let i = 0; i < 13; i++) {
    const q = (i / 12) * 2 - 1
    const w = 0.36 + grow * 0.4 + t * 0.06
    const mid = 1 - Math.abs(q)
    put(q * w + (rnd() - 0.5) * 0.05, ground - mid * 0.12 * (1.3 - grow * 0.5) + (rnd() - 0.5) * 0.03, 0.08 + mid * 0.09 + rnd() * 0.035, -0.02 + rnd() * 0.08, 0.95 + rnd() * 0.25)
  }
  // Stem, its billows climbing.
  const stemTop = capY + capH * 0.4
  const rows = 9
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < 3; j++) {
      const q = (i / rows + t * 0.45 + j * 0.04) % 1
      const y = ground - 0.06 + (stemTop - ground + 0.06) * q
      const flare = (1 - q) ** 3 * 0.16 + q ** 4 * 0.1
      const w = 0.09 + flare + ball * 0.22
      const side = (j - 1) * 0.8 + (rnd() - 0.5) * 0.5
      put(side * w + Math.sin(q * 5 + t * 3) * 0.015, y, 0.1 + flare * 0.55 + ball * 0.14 + rnd() * 0.03, 0.05 + (j === 1 ? 0.08 : 0) + rnd() * 0.06, 1.05 + rnd() * 0.25)
    }
  for (let i = 0; i <= 8; i++) {
    const q = i / 8
    put(0, ground - 0.06 + (stemTop - ground + 0.06) * q, 0.13 + (1 - q) ** 3 * 0.12 + ball * 0.2, 0.02, 1.1)
  }
  // Cap dome.
  put(0, capY - capH * 0.1, capH * 1.05, 0.05, 1.05)
  put(-capW * 0.4, capY, capH * 0.9, 0.05, 1)
  put(capW * 0.4, capY, capH * 0.9, 0.05, 1)
  for (let i = 0; i < 30; i++) {
    const a = Math.PI + (i / 29) * Math.PI + (rnd() - 0.5) * 0.2
    const k = i % 2 ? 0.6 : 0.93
    const r = 0.09 + rnd() * 0.07 + ball * 0.03
    put(Math.cos(a) * capW * k, capY + 0.05 + Math.sin(a) * capH * (k + 0.15), r, 0.12 + (1 - k) * 0.4 + rnd() * 0.1, 0.88 + rnd() * 0.25)
  }
  // Rolling underside of the torus.
  for (let i = 0; i < 15; i++) {
    const q = (i / 14) * 2 - 1
    const roll = Math.sin(t * 10 + i * 1.7) * 0.025
    put(q * capW * (1.02 - ball * 0.2), capY + capH * (0.5 - Math.abs(q) * 0.3 + ball * 0.3) + roll, 0.1 + rnd() * 0.05, 0.26 + rnd() * 0.1, 1.1 + rnd() * 0.25)
  }
  for (let i = 0; i < 22; i++) {
    const q = (rnd() - 0.5) * 2
    put(q * capW * 0.85, capY + (rnd() - 0.55) * capH * 1.1, 0.06 + rnd() * 0.05, 0.3 + rnd() * 0.12, 0.9 + rnd() * 0.25)
  }
  return shade({ lobes, seed: 11 }, n, {
    drift: 0,
    flow: t * 70,
    temp: 0.88 * Math.max(0, 1 - t * 1.15) ** 1.15,
    erode: smooth(0.7, 1.3, t) * 0.3,
    soft: 0.18 + t * 0.3,
    scale: 1,
    merge: 0.08,
    detail: 0.14,
    form: 0.3,
    rough: 1.15,
    freq: 1.7,
    boxy: true,
    core: (u, v) => {
      const under = clamp01((v - (capY - capH)) / (capH * 1.7))
      const axis = 1 - Math.min(1, Math.abs(u) / (capW + 0.25))
      return 0.25 + under * 0.38 + axis * 0.3 + ball * 0.1
    },
  })
}

/** A single licking flame tongue; `t` loops over 0..1. Base at the bottom. */
export function flameField(n: number, t: number): Field {
  const T = noiseTiles()
  const f = field(n)
  for (let y = 0; y < n; y++) {
    const v = 1 - (y + 0.5) / n
    for (let x = 0; x < n; x++) {
      const u = ((x + 0.5) / n) * 2 - 1
      const nz = look(T.turb, x * (64 / n) + 10, y * (48 / n) + t * 128)
      const nz2 = look(T.curl, x * (80 / n), y * (56 / n) + t * 128)
      const sway = (look(T.warp, 20, v * 40 + t * 128) - 0.5) * v * 0.9
      const w = 0.62 * Math.sin(Math.min(1, v * 1.6 + 0.25) * Math.PI * 0.5) * (1 - v) ** 0.85
      const d = Math.abs(u - sway) / Math.max(0.02, w)
      const body = 1 - d + (nz - 0.5) * (0.5 + v * 1.6) + (nz2 - 0.5) * 0.5
      const i = y * n + x
      const base = smooth(0, 0.12, v)
      f.a[i] = smooth(0, 0.3, body) * base * smooth(1, 0.8, v)
      f.heat[i] = clamp01(0.22 + Math.min(1, body) * 0.5 + (1 - v) * 0.3)
      f.lit[i] = 0.6
    }
  }
  return f
}
