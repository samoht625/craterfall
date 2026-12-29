import type { ThemeId } from '../../shared/game'

export type RGB = [number, number, number]
export type BiomeId = Exclude<ThemeId, 'auto'>

export interface Biome {
  id: BiomeId
  name: string
  sky: [string, string, string, string]
  sun: string
  glow: string
  moon: boolean
  stars: boolean
  cloud: [string, string]
  cloudAlpha: number
  /** Far to near ridge colors. */
  ridges: [string, string, string, string]
  ridgeStyle: 'peaks' | 'mesa' | 'hills'
  snow: string | null
  haze: string
  crust: RGB
  crustLight: RGB
  crustDark: RGB
  dressing: 'grass' | 'sand' | 'snow' | 'moss'
  soil: RGB[]
  rock: RGB
  deep: RGB
  stone: RGB
  fleck: RGB
  dirt: RGB
  mote: string
  moteKind: 'leaf' | 'dust' | 'snow' | 'firefly'
  swatch: string
  /** Loosen the fixed sky layout for a randomized background. */
  vary?: boolean
  varied?: boolean
}

export const BIOMES: Record<BiomeId, Biome> = {
  highland: {
    id: 'highland',
    name: 'Highland Day',
    sky: ['#1f5fb8', '#4f9be0', '#a9d6ee', '#f6e7c8'],
    sun: '#fffbea',
    glow: '#ffe7b0',
    moon: false,
    stars: false,
    cloud: ['#ffffff', '#b9cde6'],
    cloudAlpha: 0.95,
    ridges: ['#b7cfe0', '#8fb0c9', '#6a93ad', '#4d7a86'],
    ridgeStyle: 'peaks',
    snow: '#f4f8fc',
    haze: '#e6efe8',
    crust: [92, 158, 62],
    crustLight: [176, 216, 96],
    crustDark: [46, 98, 52],
    dressing: 'grass',
    soil: [[156, 104, 68], [124, 82, 60], [182, 134, 90], [138, 96, 74]],
    rock: [108, 100, 104],
    deep: [44, 40, 52],
    stone: [156, 144, 132],
    fleck: [226, 196, 140],
    dirt: [138, 96, 62],
    mote: '#d9f0a0',
    moteKind: 'leaf',
    swatch: 'linear-gradient(160deg,#3f8ad8 0%,#cfe6ee 55%,#5f9a55 56%,#7a5a44 100%)',
  },
  mesa: {
    id: 'mesa',
    name: 'Golden Mesa',
    sky: ['#3a2a63', '#a24a72', '#f0845c', '#ffd28a'],
    sun: '#fff1c4',
    glow: '#ffb066',
    moon: false,
    stars: false,
    cloud: ['#ffd9b0', '#c0607a'],
    cloudAlpha: 0.85,
    ridges: ['#e58f78', '#c86a6e', '#9a4c68', '#6c3a5a'],
    ridgeStyle: 'mesa',
    snow: null,
    haze: '#ffc48a',
    crust: [226, 160, 96],
    crustLight: [255, 214, 150],
    crustDark: [160, 92, 64],
    dressing: 'sand',
    soil: [[204, 112, 70], [170, 84, 64], [226, 150, 94], [150, 76, 70]],
    rock: [124, 66, 72],
    deep: [58, 32, 48],
    stone: [214, 150, 110],
    fleck: [255, 220, 160],
    dirt: [170, 104, 70],
    mote: '#ffd9a0',
    moteKind: 'dust',
    swatch: 'linear-gradient(160deg,#6a3a72 0%,#f08a5c 55%,#e0a060 56%,#8a4a40 100%)',
  },
  twilight: {
    id: 'twilight',
    name: 'Alpine Twilight',
    sky: ['#0c1030', '#252a66', '#5a4a92', '#d98aa0'],
    sun: '#f3f0ff',
    glow: '#a8b4ff',
    moon: true,
    stars: true,
    cloud: ['#8d86c8', '#3a3a78'],
    cloudAlpha: 0.6,
    ridges: ['#6a5aa0', '#4c4688', '#363470', '#26285a'],
    ridgeStyle: 'peaks',
    snow: '#b8b4e8',
    haze: '#b07aa8',
    crust: [92, 150, 140],
    crustLight: [150, 210, 200],
    crustDark: [50, 86, 104],
    dressing: 'moss',
    soil: [[110, 82, 138], [82, 74, 122], [136, 98, 146], [72, 70, 118]],
    rock: [62, 60, 90],
    deep: [24, 24, 46],
    stone: [120, 116, 150],
    fleck: [160, 220, 255],
    dirt: [104, 86, 110],
    mote: '#ffe9a0',
    moteKind: 'firefly',
    swatch: 'linear-gradient(160deg,#12163c 0%,#6a4e98 55%,#5c968c 56%,#3a3450 100%)',
  },
  arctic: {
    id: 'arctic',
    name: 'Arctic Dawn',
    sky: ['#2c4a66', '#5d8aa0', '#a8cdd0', '#f2e2d4'],
    sun: '#fff6ee',
    glow: '#ffd8c4',
    moon: false,
    stars: false,
    cloud: ['#f4f8fa', '#9fb8c8'],
    cloudAlpha: 0.8,
    ridges: ['#b4ccd4', '#8eacbc', '#6c8ca0', '#50708a'],
    ridgeStyle: 'peaks',
    snow: '#f6fbff',
    haze: '#e4eef0',
    crust: [226, 238, 246],
    crustLight: [255, 255, 255],
    crustDark: [150, 182, 208],
    dressing: 'snow',
    soil: [[110, 128, 148], [90, 108, 132], [130, 148, 164], [84, 100, 126]],
    rock: [70, 84, 110],
    deep: [30, 38, 56],
    stone: [140, 156, 172],
    fleck: [200, 240, 255],
    dirt: [120, 116, 118],
    mote: '#ffffff',
    moteKind: 'snow',
    swatch: 'linear-gradient(160deg,#3a5c78 0%,#b8d6d6 55%,#eef6fa 56%,#56687e 100%)',
  },
}

export const BIOME_IDS = Object.keys(BIOMES) as BiomeId[]

export const rgb = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`

export function hex(h: string): RGB {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export const rgba = (h: string, a: number) => rgb(hex(h), a)

export function mix(a: string, b: string, t: number): string {
  const x = hex(a)
  const y = hex(b)
  const c = x.map((v, i) => Math.round(v + (y[i] - v) * t))
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('')
}

export function hash(x: number, y: number, s = 0): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

export function noise(x: number, y: number, s = 0): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  let fx = x - ix
  let fy = y - iy
  fx = fx * fx * (3 - 2 * fx)
  fy = fy * fy * (3 - 2 * fy)
  const a = hash(ix, iy, s)
  const b = hash(ix + 1, iy, s)
  const c = hash(ix, iy + 1, s)
  const d = hash(ix + 1, iy + 1, s)
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
}

export function fbm(x: number, y: number, s = 0, oct = 4): number {
  let v = 0
  let amp = 0.5
  let tot = 0
  for (let i = 0; i < oct; i++) {
    v += noise(x, y, s + i * 17) * amp
    tot += amp
    x *= 2.03
    y *= 2.03
    amp *= 0.5
  }
  return v / tot
}

/** Tileable 256x256 fbm for cheap per-pixel lookups. */
const tiles = new Map<string, Float32Array>()
export function fbmTile(seed: number, period: number, oct: number): Float32Array {
  const key = `${seed}:${period}:${oct}`
  const hit = tiles.get(key)
  if (hit) return hit
  const N = 256
  const out = new Float32Array(N * N)
  let amp = 0.5
  let tot = 0
  for (let o = 0; o < oct; o++) {
    const per = Math.min(N, period << o)
    const cell = N / per
    for (let y = 0; y < N; y++) {
      const gy = y / cell
      const iy = gy | 0
      let fy = gy - iy
      fy = fy * fy * (3 - 2 * fy)
      for (let x = 0; x < N; x++) {
        const gx = x / cell
        const ix = gx | 0
        let fx = gx - ix
        fx = fx * fx * (3 - 2 * fx)
        const x1 = (ix + 1) % per
        const y1 = (iy + 1) % per
        const a = hash(ix, iy, seed + o)
        const b = hash(x1, iy, seed + o)
        const c = hash(ix, y1, seed + o)
        const d = hash(x1, y1, seed + o)
        out[y * N + x] += (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) * amp
      }
    }
    tot += amp
    amp *= 0.5
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot
  tiles.set(key, out)
  return out
}
export const sample = (t: Float32Array, x: number, y: number) => t[((y & 255) << 8) | (x & 255)]

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w))
  c.height = Math.max(1, Math.ceil(h))
  return [c, c.getContext('2d')!]
}

interface TankPal {
  base: string
  light: string
  spec: string
  dark: string
  deep: string
  trim: string
}

function tankPal(c: string): TankPal {
  return { base: mix(c, '#000000', 0.08), light: mix(c, '#ffffff', 0.35), spec: mix(c, '#ffffff', 0.75), dark: mix(c, '#140c24', 0.4), deep: mix(c, '#0c0814', 0.68), trim: mix(c, '#ffffff', 0.55) }
}

/** Contrasting, readable tank color pairs. The first is the classic pair. */
const TEAM_SETS: { colors: [string, string]; pals: [TankPal, TankPal] }[] = [
  {
    colors: ['#ff7a45', '#3fb8ff'],
    pals: [
      { base: '#f2683a', light: '#ffb36b', spec: '#ffe0b0', dark: '#a8361f', deep: '#5c1c16', trim: '#ffd27a' },
      { base: '#2f8cf0', light: '#6fd3ff', spec: '#d2f4ff', dark: '#1b4fa8', deep: '#0f2558', trim: '#9ff0ff' },
    ],
  },
  ...(
    [
      ['#ffc83d', '#b47cff'],
      ['#ff4d6d', '#2ee6c5'],
      ['#ff6ad5', '#5cd6ff'],
      ['#4f8dff', '#ffb020'],
      ['#9b7bff', '#ff9a3c'],
    ] as [string, string][]
  ).map((colors) => ({ colors, pals: [tankPal(colors[0]), tankPal(colors[1])] as [TankPal, TankPal] })),
]

/** Colors of the two players in the match on screen. */
export const TEAM = [...TEAM_SETS[0].colors]
export const TEAM_PAL = [...TEAM_SETS[0].pals]

/** Switch the shared player colors to one of the pairs. */
export function setTeamPair(i: number) {
  const set = TEAM_SETS[i] ?? TEAM_SETS[0]
  for (let k = 0; k < 2; k++) {
    TEAM[k] = set.colors[k]
    TEAM_PAL[k] = set.pals[k]
  }
}
