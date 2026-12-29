import { Rng, clamp, sinDeg } from './math'

export const W = 960
export const H = 540
/** Straight-flying shots are gone once they rise this far above the map. */
export const CEILING = -160

export const EMPTY = 0
export const SOIL = 1
export const DIRT = 2
export const SCORCH = 3
export const RUBBER = 4
export const GLUE = 5
export const ICE = 6
export const TAR = 7
export const METAL = 8
export const LEAF = 9
export const CANDY = 10

export type TerrainProfile = 'hill' | 'valley' | 'cliff' | 'flats' | 'rolling'
export type TerrainPreset = 'random' | TerrainProfile
export const TERRAIN_PROFILES: TerrainProfile[] = ['hill', 'valley', 'cliff', 'flats', 'rolling']
export const TERRAIN_PRESETS: TerrainPreset[] = ['random', ...TERRAIN_PROFILES]

/** The shape a preset produces for a given RNG state. Random picks one of the profiles. */
export function terrainProfile(preset: TerrainPreset, seed: number): TerrainProfile {
  return preset === 'random' ? new Rng(Math.imul(seed ^ 0x2545f491, 0x9e3779b1)).pick(TERRAIN_PROFILES) : preset
}

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** A finite, integer rectangle inside the world, or null when it covers nothing. */
export function worldRect(x0: number, y0: number, x1: number, y1: number): Rect | null {
  if (!Number.isFinite(x0 + y0 + x1 + y1)) return null
  x0 = Math.max(0, Math.floor(x0))
  y0 = Math.max(0, Math.floor(y0))
  x1 = Math.min(W - 1, Math.ceil(x1))
  y1 = Math.min(H - 1, Math.ceil(y1))
  return x0 <= x1 && y0 <= y1 ? { x0, y0, x1, y1 } : null
}

export class Terrain {
  readonly data: Uint8Array
  dirty: Rect | null = null

  constructor(data?: Uint8Array) {
    this.data = data ?? new Uint8Array(W * H)
  }

  solid(x: number, y: number): boolean {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    if (iy >= H) return true
    if (ix < 0 || ix >= W || iy < 0) return false
    return this.data[iy * W + ix] !== EMPTY
  }

  /** First solid row from the top of a column. */
  surface(x: number): number {
    const ix = Number.isFinite(x) ? clamp(Math.floor(x), 0, W - 1) : 0
    for (let y = 0; y < H; y++) if (this.data[y * W + ix] !== EMPTY) return y
    return H
  }

  /** First solid row at or below y. */
  floorBelow(x: number, y: number): number {
    const ix = Number.isFinite(x) ? clamp(Math.floor(x), 0, W - 1) : 0
    for (let iy = Number.isFinite(y) ? clamp(Math.floor(y), 0, H) : H; iy < H; iy++) if (this.data[iy * W + ix] !== EMPTY) return iy
    return H
  }

  mark(x0: number, y0: number, x1: number, y1: number) {
    const r = worldRect(x0, y0, x1, y1)
    if (!r) return
    ;({ x0, y0, x1, y1 } = r)
    const d = this.dirty
    if (!d) this.dirty = r
    else {
      d.x0 = Math.min(d.x0, x0)
      d.y0 = Math.min(d.y0, y0)
      d.x1 = Math.max(d.x1, x1)
      d.y1 = Math.max(d.y1, y1)
    }
  }

  /** Remove a disc of terrain and scorch its rim. Returns pixels removed. */
  carve(cx: number, cy: number, r: number, scorch = true): number {
    const rim = scorch ? 4 : 0
    const R = r + rim
    const x0 = Math.max(0, Math.floor(cx - R))
    const x1 = Math.min(W - 1, Math.ceil(cx + R))
    const y0 = Math.max(0, Math.floor(cy - R))
    const y1 = Math.min(H - 1, Math.ceil(cy + R))
    if (!(x0 <= x1 && y0 <= y1)) return 0
    const r2 = r * r
    const R2 = R * R
    let removed = 0
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy
      const row = y * W
      for (let x = x0; x <= x1; x++) {
        const i = row + x
        if (this.data[i] === EMPTY) continue
        const dx = x - cx
        const d2 = dx * dx + dy * dy
        if (d2 <= r2) {
          this.data[i] = EMPTY
          removed++
        } else if (d2 <= R2) this.data[i] = SCORCH
      }
    }
    this.mark(x0, y0, x1, y1)
    return removed
  }

  at(x: number, y: number): number {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    if (ix < 0 || ix >= W || iy < 0 || iy >= H) return EMPTY
    return this.data[iy * W + ix]
  }

  /** Repaint solid pixels inside a disc with a new material. */
  coat(cx: number, cy: number, r: number, mat: number) {
    const x0 = Math.max(0, Math.floor(cx - r))
    const x1 = Math.min(W - 1, Math.ceil(cx + r))
    const y0 = Math.max(0, Math.floor(cy - r))
    const y1 = Math.min(H - 1, Math.ceil(cy + r))
    if (!(x0 <= x1 && y0 <= y1)) return
    const r2 = r * r
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x
        const dx = x - cx
        const dy = y - cy
        if (this.data[i] !== EMPTY && dx * dx + dy * dy <= r2) this.data[i] = mat
      }
    this.mark(x0, y0, x1, y1)
  }

  clearRect(x0: number, y0: number, x1: number, y1: number) {
    x0 = Math.max(0, Math.floor(x0))
    x1 = Math.min(W - 1, Math.ceil(x1))
    y0 = Math.max(0, Math.floor(y0))
    y1 = Math.min(H - 1, Math.ceil(y1))
    if (!(x0 <= x1 && y0 <= y1)) return
    for (let y = y0; y <= y1; y++) this.data.fill(EMPTY, y * W + x0, y * W + x1 + 1)
    this.mark(x0, y0, x1, y1)
  }

  fill(cx: number, cy: number, r: number, mat = DIRT): number {
    const x0 = Math.max(0, Math.floor(cx - r))
    const x1 = Math.min(W - 1, Math.ceil(cx + r))
    const y0 = Math.max(0, Math.floor(cy - r))
    const y1 = Math.min(H - 1, Math.ceil(cy + r))
    if (!(x0 <= x1 && y0 <= y1)) return 0
    let added = 0
    const r2 = r * r
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx
        const i = y * W + x
        if (this.data[i] === EMPTY && dx * dx + dy * dy <= r2) {
          this.data[i] = mat
          added++
        }
      }
    }
    this.mark(x0, y0, x1, y1)
    return added
  }

  fillRect(x0: number, y0: number, x1: number, y1: number, mat = DIRT) {
    x0 = Math.max(0, Math.floor(x0))
    x1 = Math.min(W - 1, Math.ceil(x1))
    y0 = Math.max(0, Math.floor(y0))
    y1 = Math.min(H - 1, Math.ceil(y1))
    if (!(x0 <= x1 && y0 <= y1)) return
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x
        if (this.data[i] === EMPTY) this.data[i] = mat
      }
    this.mark(x0, y0, x1, y1)
  }

  /** Approximate outward surface normal. */
  normal(x: number, y: number): { x: number; y: number } {
    let nx = 0
    let ny = 0
    for (let dy = -4; dy <= 4; dy += 2)
      for (let dx = -4; dx <= 4; dx += 2)
        if (this.solid(x + dx, y + dy)) {
          nx -= dx
          ny -= dy
        }
    const l = Math.sqrt(nx * nx + ny * ny)
    return l === 0 ? { x: 0, y: -1 } : { x: nx / l, y: ny / l }
  }

  count(): number {
    let n = 0
    for (let i = 0; i < this.data.length; i++) if (this.data[i] !== EMPTY) n++
    return n
  }
}

export function generateTerrain(preset: TerrainPreset, rng: Rng): Terrain {
  const t = new Terrain()
  const profile = terrainProfile(preset, rng.state)
  const phase = rng.range(0, 360)
  let amp = rng.range(0.85, 1.15)
  const flip = rng.next() < 0.5
  const waves = [0, 1, 2, 3].map((i) => ({ f: (i + 1) * rng.range(0.6, 1.4), p: rng.range(0, 360), a: 70 / (i + 1) }))
  let rough = 1
  let tilt = 0
  let center = 0.5
  let width = 1
  let lift = 0
  let ripple = 0
  if (preset === 'random') {
    amp = rng.range(0.6, profile === 'cliff' ? 1 : 1.15)
    rough = rng.range(0.3, 2.2)
    // A gentle lean stays fair: at most about 15px apart over the whole field on each side.
    tilt = rng.range(-16, 16)
    center = rng.range(0.4, 0.6)
    width = rng.range(0.8, 1.35)
    lift = rng.range(-40, 45)
    ripple = rng.range(0, 0.3)
    waves.forEach((w, i) => {
      w.f = (i + 1) * rng.range(0.5, 1.8)
      w.p = rng.range(0, 360)
      w.a *= rng.range(0.7, 1.2)
    })
  }
  for (let x = 0; x < W; x++) {
    const u = x / (W - 1)
    const c = (u - 0.5) * 2
    // The main feature may sit off center, with its flanks narrowed or widened.
    const d = u < center ? (center - u) / center : (u - center) / (1 - center)
    const k = Math.min(1, d * width)
    const bump = 1 - k * k
    const wobble = (sinDeg(u * 720 + phase) * 5 + sinDeg(u * 1700 + phase * 2) * 2) * rough
    let h: number
    switch (profile) {
      case 'hill':
        h = 150 + 170 * amp * bump * bump
        break
      case 'valley':
        h = 300 - 190 * amp * bump * bump
        break
      case 'cliff': {
        const v = flip ? 1 - u : u
        const step = clamp((v - (center - 0.03)) / 0.06, 0, 1)
        h = 130 + 190 * amp * step
        break
      }
      case 'flats':
        h = 170 + sinDeg(u * 360 + phase) * 8
        break
      case 'rolling':
        h = 210
        for (const w of waves) h += w.a * (preset === 'random' ? Math.min(amp, 1.05) : 1) * sinDeg(u * 360 * w.f + w.p)
        break
      default: {
        const never: never = profile
        throw new Error(`Unknown terrain ${never}`)
      }
    }
    if (preset === 'random') {
      h += lift
      if (profile === 'flats') h += amp * 12 * sinDeg(u * 540 + phase * 3)
      if (profile !== 'rolling') for (const w of waves) h += ripple * w.a * sinDeg(u * 360 * w.f + w.p)
    }
    const top = clamp(Math.round(H - h - tilt * c + wobble), 90, H - 50)
    for (let y = top; y < H; y++) t.data[y * W + x] = SOIL
  }
  t.mark(0, 0, W, H)
  return t
}

/** Run-length encode terrain into base64. */
export function encodeTerrain(data: Uint8Array): string {
  const out: number[] = []
  let i = 0
  while (i < data.length) {
    const v = data[i]
    let n = 1
    while (i + n < data.length && data[i + n] === v) n++
    i += n
    out.push(v)
    while (n >= 128) {
      out.push((n & 127) | 128)
      n >>>= 7
    }
    out.push(n)
  }
  let bin = ''
  for (let k = 0; k < out.length; k += 8192) bin += String.fromCharCode(...out.slice(k, k + 8192))
  return btoa(bin)
}

export function decodeTerrain(s: string): Uint8Array {
  const bin = atob(s)
  const data = new Uint8Array(W * H)
  let i = 0
  let o = 0
  while (i < bin.length) {
    const v = bin.charCodeAt(i++)
    let n = 0
    let shift = 0
    for (;;) {
      const b = bin.charCodeAt(i++)
      n |= (b & 127) << shift
      if (!(b >= 128) || shift > 28) break
      shift += 7
    }
    data.fill(v, o, o + n)
    o += n
  }
  return data
}
