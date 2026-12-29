/** Deterministic generator so baked sprites never disturb the game's random stream. */
export function seeded(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s / 4294967296
  }
}

export const TILE = 128

/** Tileable value noise accumulated into a 128x128 field. */
function octave(out: Float32Array, per: number, amp: number, rnd: () => number, mode: 0 | 1 | 2) {
  const lat = new Float32Array(per * per)
  for (let i = 0; i < lat.length; i++) lat[i] = rnd()
  const cell = TILE / per
  const idx = new Int32Array(TILE)
  const fr = new Float32Array(TILE)
  for (let i = 0; i < TILE; i++) {
    const g = i / cell
    const k = g | 0
    const f = g - k
    idx[i] = k
    fr[i] = f * f * (3 - 2 * f)
  }
  for (let y = 0; y < TILE; y++) {
    const r0 = idx[y] * per
    const r1 = ((idx[y] + 1) % per) * per
    const fy = fr[y]
    for (let x = 0; x < TILE; x++) {
      const x0 = idx[x]
      const x1 = x0 + 1 === per ? 0 : x0 + 1
      const fx = fr[x]
      const a = lat[r0 + x0] + (lat[r0 + x1] - lat[r0 + x0]) * fx
      const b = lat[r1 + x0] + (lat[r1 + x1] - lat[r1 + x0]) * fx
      let v = a + (b - a) * fy
      if (mode === 1) v = Math.abs(v * 2 - 1)
      else if (mode === 2) v = 1 - Math.abs(v * 2 - 1)
      out[y * TILE + x] += v * amp
    }
  }
}

/** Tileable cellular bumps: 1 at cell centers, 0 in the creases. */
function cells(out: Float32Array, per: number, amp: number, rnd: () => number) {
  const px = new Float32Array(per * per)
  const py = new Float32Array(per * per)
  for (let i = 0; i < px.length; i++) {
    px[i] = 0.15 + rnd() * 0.7
    py[i] = 0.15 + rnd() * 0.7
  }
  const cell = TILE / per
  for (let y = 0; y < TILE; y++) {
    const gy = y / cell
    const cy = gy | 0
    for (let x = 0; x < TILE; x++) {
      const gx = x / cell
      const cx = gx | 0
      let best = 9
      for (let j = -1; j <= 1; j++) {
        const wy = (cy + j + per) % per
        for (let i = -1; i <= 1; i++) {
          const wx = (cx + i + per) % per
          const dx = cx + i + px[wy * per + wx] - gx
          const dy = cy + j + py[wy * per + wx] - gy
          const d = dx * dx + dy * dy
          if (d < best) best = d
        }
      }
      const v = Math.max(0, 1 - best * 1.3)
      out[y * TILE + x] += Math.sqrt(v) * amp
    }
  }
}

function normalize(t: Float32Array) {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < t.length; i++) {
    if (t[i] < lo) lo = t[i]
    if (t[i] > hi) hi = t[i]
  }
  const k = 1 / (hi - lo || 1)
  for (let i = 0; i < t.length; i++) t[i] = (t[i] - lo) * k
  return t
}

export interface Tiles {
  /** Soft fractal noise. */
  soft: Float32Array
  /** A second, independent fractal noise. */
  warp: Float32Array
  /** Rounded cellular billows. */
  billow: Float32Array
  /** Thin bright filaments. */
  ridge: Float32Array
  /** Domain-warped billows and turbulence. */
  curl: Float32Array
  turb: Float32Array
}

let tiles: Tiles | null = null

export function noiseTiles(): Tiles {
  if (tiles) return tiles
  const rnd = seeded(9173)
  const make = () => new Float32Array(TILE * TILE)
  const soft = make()
  octave(soft, 4, 0.5, rnd, 0)
  octave(soft, 8, 0.28, rnd, 0)
  octave(soft, 16, 0.15, rnd, 0)
  octave(soft, 32, 0.08, rnd, 0)
  const warp = make()
  octave(warp, 4, 0.5, rnd, 0)
  octave(warp, 8, 0.3, rnd, 0)
  octave(warp, 16, 0.16, rnd, 0)
  octave(warp, 32, 0.08, rnd, 0)
  const billow = make()
  cells(billow, 5, 0.55, rnd)
  cells(billow, 10, 0.3, rnd)
  octave(billow, 16, 0.15, rnd, 1)
  octave(billow, 32, 0.08, rnd, 0)
  const ridge = make()
  octave(ridge, 4, 0.5, rnd, 2)
  octave(ridge, 8, 0.3, rnd, 2)
  octave(ridge, 16, 0.15, rnd, 2)
  normalize(soft)
  normalize(warp)
  normalize(billow)
  normalize(ridge)
  const curl = make()
  const turb = make()
  for (let y = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++) {
      const w1 = warp[y * TILE + x] - 0.5
      const w2 = soft[((y + 20) & 127) * TILE + ((x + 50) & 127)] - 0.5
      curl[y * TILE + x] = look(billow, x + w1 * 22, y + w2 * 22)
      turb[y * TILE + x] = look(soft, x - w2 * 18 + 70, y + w1 * 18 + 40) * 0.75 + look(warp, x * 2 + w1 * 10, y * 2) * 0.25
    }
  tiles = { soft, warp, billow, ridge, curl: normalize(curl), turb: normalize(turb) }
  return tiles
}

/** Bilinear lookup in a tile. Coordinates must stay above -4096. */
export function look(t: Float32Array, x: number, y: number) {
  x += 4096
  y += 4096
  const ix = x | 0
  const iy = y | 0
  const fx = x - ix
  const fy = y - iy
  const x0 = ix & 127
  const x1 = (ix + 1) & 127
  const y0 = (iy & 127) << 7
  const y1 = ((iy + 1) & 127) << 7
  const a = t[y0 + x0]
  const b = t[y1 + x0]
  const top = a + (t[y0 + x1] - a) * fx
  return top + (b + (t[y1 + x1] - b) * fx - top) * fy
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
