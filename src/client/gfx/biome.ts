import type { ThemeId } from '../../shared/game'

export type RGB = [number, number, number]
export type BiomeId = Exclude<ThemeId, 'auto'>

/** Rock structures shared by the GPU and raster terrain painters. */
export const GEOLOGY = ['granite', 'sandstone', 'slate', 'ice', 'basalt', 'coral', 'mossySlate', 'limestone', 'ochre', 'alien'] as const
export type Geology = (typeof GEOLOGY)[number]

export type PropKind = 'pine' | 'oak' | 'bush' | 'flowers' | 'rock' | 'cactus' | 'agave' | 'crystal' | 'shard' | 'snowpine' | 'obsidian' | 'vent' | 'charred' | 'palm' | 'fern' | 'coral' | 'cherry' | 'lantern' | 'pillar' | 'arch' | 'urn' | 'maple' | 'glowplant' | 'mushroom' | 'tendril'
export type SkyFocal = 'sun' | 'sunset' | 'aurora' | 'dawn' | 'ember' | 'tropical' | 'sunrise' | 'fullmoon' | 'amber' | 'twinmoons'
export type Landmark = 'none' | 'volcano' | 'lagoon' | 'pagoda' | 'ruins' | 'spires' | 'glacier' | 'butte' | 'windmill'

export interface Biome {
  id: BiomeId
  name: string
  sky: [string, string, string, string]
  sun: string
  glow: string
  moon: boolean
  stars: boolean
  focal: SkyFocal
  /** Height of the sun or moon as a fraction of the sky, and its size multiplier. */
  sunY: number
  sunSize: number
  cloud: [string, string]
  cloudAlpha: number
  /** Far to near ridge colors. */
  ridges: [string, string, string, string]
  ridgeStyle: 'peaks' | 'mesa' | 'hills' | 'terraces' | 'spires'
  landmark: Landmark
  snow: string | null
  haze: string
  hazeAmt: number
  /** Distant tree cover on the near ridges. */
  woods: { color: RGB; kind: 'pine' | 'round' | 'palm' | 'spire' | 'none'; accent?: RGB }
  crust: RGB
  crustLight: RGB
  crustDark: RGB
  dressing: 'grass' | 'sand' | 'snow' | 'moss' | 'rock'
  flowers: [string, string, string]
  bloom: number
  props: PropKind[]
  /** Foliage or material colors used by surface props. */
  foliage: [string, string]
  geology: Geology
  soil: RGB[]
  rock: RGB
  deep: RGB
  stone: RGB
  fleck: RGB
  /** How strongly flecks and veins glow, 0 to 1. */
  emit: number
  dirt: RGB
  mote: string
  moteKind: 'leaf' | 'dust' | 'snow' | 'firefly' | 'ember'
  swatch: string
  tints: readonly string[]
  /** Loosen the fixed sky layout for a randomized background. */
  vary?: boolean
  varied?: boolean
}

type Def = Omit<Biome, 'swatch'>
const swatch = (b: Def) =>
  `radial-gradient(circle at 72% 30%, ${b.sun} 0 13%, ${b.glow}66 20%, transparent 34%), linear-gradient(180deg, ${b.sky[0]} 0%, ${b.sky[1]} 22%, ${b.sky[3]} 52%, rgb(${b.crustLight}) 52%, rgb(${b.crust}) 64%, rgb(${b.soil[0]}) 66%, rgb(${b.rock}) 88%, rgb(${b.deep}) 100%)`
const withEmit = (b: Def) => (b.emit >= 0.6 && (b.geology === 'basalt' || b.geology === 'alien') ? `linear-gradient(120deg, transparent 0 62%, rgb(${b.fleck}) 63% 67%, transparent 68%)` : '')
const def = (b: Def): Biome => ({ ...b, swatch: [withEmit(b), swatch(b)].filter(Boolean).join(', ') })

export const BIOMES: Record<BiomeId, Biome> = {
  highland: def({
    id: 'highland',
    name: 'Highland Day',
    sky: ['#1a56b4', '#4a9be4', '#a9d8f0', '#fbefd2'],
    sun: '#fffbea',
    glow: '#ffe4a4',
    moon: false,
    stars: false,
    focal: 'sun',
    sunY: 0.24,
    sunSize: 1.15,
    cloud: ['#ffffff', '#a9c2e4'],
    cloudAlpha: 0.95,
    ridges: ['#b4cfe6', '#86aed0', '#5f97a8', '#3f7f74'],
    ridgeStyle: 'peaks',
    landmark: 'none',
    snow: '#f6faff',
    haze: '#e4f0f2',
    hazeAmt: 1,
    woods: { color: [40, 92, 64], kind: 'pine' },
    crust: [86, 160, 58],
    crustLight: [186, 224, 92],
    crustDark: [38, 92, 50],
    dressing: 'grass',
    flowers: ['#fff07a', '#ff9ec4', '#f7f7ff'],
    bloom: 0.14,
    props: ['pine', 'pine', 'oak', 'flowers', 'bush', 'rock'],
    foliage: ['#2a5c3c', '#5f9a44'],
    geology: 'granite',
    soil: [[150, 98, 64], [118, 76, 56], [176, 128, 86], [132, 92, 72]],
    rock: [132, 130, 136],
    deep: [40, 38, 50],
    stone: [170, 164, 158],
    fleck: [236, 224, 206],
    emit: 0,
    dirt: [138, 96, 62],
    mote: '#e4f4a8',
    moteKind: 'leaf',
    tints: ['#ffffff', '#ffb36b', '#7fe0d0', '#c3a6ff', '#ffd27a'],
  }),
  mesa: def({
    id: 'mesa',
    name: 'Golden Mesa',
    sky: ['#34275e', '#a4446e', '#f27c52', '#ffd386'],
    sun: '#fff1c4',
    glow: '#ffaa5c',
    moon: false,
    stars: false,
    focal: 'sunset',
    sunY: 0.52,
    sunSize: 1.9,
    cloud: ['#ffd9b0', '#b5527a'],
    cloudAlpha: 0.8,
    ridges: ['#ec937a', '#cc6a68', '#9c4a62', '#6e3856'],
    ridgeStyle: 'mesa',
    landmark: 'butte',
    snow: null,
    haze: '#ffc48a',
    hazeAmt: 1.15,
    woods: { color: [90, 50, 60], kind: 'none' },
    crust: [230, 156, 92],
    crustLight: [255, 220, 156],
    crustDark: [160, 82, 58],
    dressing: 'sand',
    flowers: ['#ffd27a', '#ff8a6a', '#ffe8b0'],
    bloom: 0,
    props: ['cactus', 'cactus', 'agave', 'rock', 'cactus', 'rock'],
    foliage: ['#4f7a4a', '#8aa05a'],
    geology: 'sandstone',
    soil: [[206, 100, 62], [166, 70, 56], [236, 156, 96], [140, 64, 62]],
    rock: [130, 62, 66],
    deep: [56, 28, 44],
    stone: [222, 156, 112],
    fleck: [255, 224, 168],
    emit: 0,
    dirt: [178, 104, 68],
    mote: '#ffd9a0',
    moteKind: 'dust',
    tints: ['#ffffff', '#ff5f8f', '#ffb347', '#8a6cff', '#ff8a5c'],
  }),
  twilight: def({
    id: 'twilight',
    name: 'Alpine Twilight',
    sky: ['#070a24', '#1c2058', '#463a86', '#9a6aa8'],
    sun: '#f3f0ff',
    glow: '#a8b8ff',
    moon: true,
    stars: true,
    focal: 'aurora',
    sunY: 0.22,
    sunSize: 0.95,
    cloud: ['#7d78c0', '#2e2e68'],
    cloudAlpha: 0.4,
    ridges: ['#5a5aa0', '#43448c', '#30346e', '#20244e'],
    ridgeStyle: 'peaks',
    landmark: 'none',
    snow: '#b4c0f0',
    haze: '#7a78c0',
    hazeAmt: 1,
    woods: { color: [24, 36, 72], kind: 'pine' },
    crust: [76, 146, 146],
    crustLight: [150, 220, 214],
    crustDark: [40, 76, 104],
    dressing: 'moss',
    flowers: ['#a5f3fc', '#d8b4fe', '#f0abfc'],
    bloom: 0.08,
    props: ['pine', 'crystal', 'crystal', 'pine', 'rock', 'bush'],
    foliage: ['#1f3a5a', '#386a7a'],
    geology: 'slate',
    soil: [[86, 84, 128], [68, 72, 116], [104, 96, 140], [58, 64, 104]],
    rock: [62, 66, 100],
    deep: [18, 20, 42],
    stone: [120, 124, 160],
    fleck: [120, 220, 255],
    emit: 0.7,
    dirt: [96, 86, 118],
    mote: '#ffe9a0',
    moteKind: 'firefly',
    tints: ['#ffffff', '#3fd0c0', '#ff6fa8', '#5f8dff', '#b07cff'],
  }),
  arctic: def({
    id: 'arctic',
    name: 'Arctic Dawn',
    sky: ['#1c5470', '#2f9aa8', '#8ad8d0', '#ffe0cc'],
    sun: '#fff4e6',
    glow: '#ffd0b0',
    moon: false,
    stars: false,
    focal: 'dawn',
    sunY: 0.5,
    sunSize: 1.4,
    cloud: ['#fff4ec', '#7aaac0'],
    cloudAlpha: 0.7,
    ridges: ['#a8d6dc', '#7eb8c8', '#5c98b0', '#427a96'],
    ridgeStyle: 'peaks',
    landmark: 'glacier',
    snow: '#f6fbff',
    haze: '#d8f2f0',
    hazeAmt: 1.1,
    woods: { color: [40, 80, 100], kind: 'pine' },
    crust: [228, 242, 250],
    crustLight: [255, 255, 255],
    crustDark: [140, 186, 214],
    dressing: 'snow',
    flowers: ['#ffffff', '#c8f4ff', '#ffffff'],
    bloom: 0,
    props: ['shard', 'shard', 'snowpine', 'snowpine', 'rock', 'shard'],
    foliage: ['#2a5660', '#8fe0f0'],
    geology: 'ice',
    soil: [[104, 178, 206], [74, 140, 180], [150, 214, 230], [70, 116, 160]],
    rock: [72, 104, 140],
    deep: [24, 44, 72],
    stone: [130, 168, 196],
    fleck: [220, 250, 255],
    emit: 0.35,
    dirt: [150, 176, 196],
    mote: '#ffffff',
    moteKind: 'snow',
    tints: ['#ffffff', '#9fd0ff', '#ffb8a0', '#a6f0d8', '#c8b0ff'],
  }),
  volcanic: def({
    id: 'volcanic',
    name: 'Volcanic Caldera',
    sky: ['#1a0c16', '#4a1a22', '#a8381e', '#ff9a3c'],
    sun: '#ffd08a',
    glow: '#ff7a2e',
    moon: false,
    stars: false,
    focal: 'ember',
    sunY: 0.48,
    sunSize: 1.6,
    cloud: ['#d8603a', '#2c1418'],
    cloudAlpha: 0.85,
    ridges: ['#b04a34', '#7e3028', '#4e2020', '#2e1618'],
    ridgeStyle: 'peaks',
    landmark: 'volcano',
    snow: null,
    haze: '#ff7a3a',
    hazeAmt: 1.3,
    woods: { color: [30, 16, 18], kind: 'none' },
    crust: [62, 52, 56],
    crustLight: [150, 104, 86],
    crustDark: [26, 20, 24],
    dressing: 'rock',
    flowers: ['#ffb347', '#ff6a1a', '#ffe08a'],
    bloom: 0.08,
    props: ['obsidian', 'vent', 'charred', 'obsidian', 'rock', 'vent'],
    foliage: ['#1c1820', '#ff7a2a'],
    geology: 'basalt',
    soil: [[58, 50, 56], [44, 40, 48], [72, 58, 60], [38, 34, 40]],
    rock: [46, 42, 50],
    deep: [14, 10, 14],
    stone: [84, 74, 82],
    fleck: [255, 120, 30],
    emit: 1,
    dirt: [86, 66, 62],
    mote: '#ff9a3c',
    moteKind: 'ember',
    tints: ['#ffffff', '#ff3a2a', '#ffb040', '#c03a6a'],
  }),
  tropical: def({
    id: 'tropical',
    name: 'Tropical Atoll',
    sky: ['#0f6fd0', '#34b0ec', '#9ee6f2', '#fff4d6'],
    sun: '#ffffff',
    glow: '#fff0c0',
    moon: false,
    stars: false,
    focal: 'tropical',
    sunY: 0.2,
    sunSize: 1.25,
    cloud: ['#ffffff', '#9fd2ec'],
    cloudAlpha: 0.9,
    ridges: ['#8ed0d8', '#5ab8b0', '#3c9e80', '#2c8a62'],
    ridgeStyle: 'hills',
    landmark: 'lagoon',
    snow: null,
    haze: '#d4faf6',
    hazeAmt: 0.9,
    woods: { color: [30, 110, 60], kind: 'palm' },
    crust: [240, 214, 160],
    crustLight: [255, 246, 214],
    crustDark: [196, 154, 104],
    dressing: 'sand',
    flowers: ['#ff7a8a', '#ffe066', '#ffffff'],
    bloom: 0.05,
    props: ['palm', 'palm', 'fern', 'coral', 'palm', 'rock'],
    foliage: ['#2f9a4a', '#7cc84a'],
    geology: 'coral',
    soil: [[236, 206, 170], [226, 160, 140], [244, 226, 190], [206, 150, 130]],
    rock: [220, 196, 166],
    deep: [70, 70, 84],
    stone: [250, 236, 214],
    fleck: [255, 122, 120],
    emit: 0.15,
    dirt: [226, 196, 146],
    mote: '#e8ffff',
    moteKind: 'dust',
    tints: ['#ffffff', '#5ff0e0', '#ffd27a', '#ff9ab0'],
  }),
  sakura: def({
    id: 'sakura',
    name: 'Sakura Valley',
    sky: ['#5a78c8', '#b4a6e0', '#ffc4d0', '#ffe8c8'],
    sun: '#fff6e0',
    glow: '#ffc8b0',
    moon: false,
    stars: false,
    focal: 'sunrise',
    sunY: 0.46,
    sunSize: 1.6,
    cloud: ['#fff0f4', '#c4a0d0'],
    cloudAlpha: 0.75,
    ridges: ['#d8c0dc', '#b8a4cc', '#96a4b4', '#7a9a8a'],
    ridgeStyle: 'terraces',
    landmark: 'pagoda',
    snow: null,
    haze: '#fff0f4',
    hazeAmt: 1.6,
    woods: { color: [240, 160, 190], kind: 'round', accent: [90, 130, 100] },
    crust: [118, 152, 84],
    crustLight: [214, 214, 140],
    crustDark: [62, 92, 70],
    dressing: 'grass',
    flowers: ['#ffb0cc', '#ffe0ec', '#ff86b0'],
    bloom: 0.16,
    props: ['cherry', 'cherry', 'lantern', 'bush', 'cherry', 'rock'],
    foliage: ['#f08cb0', '#ffc4d8'],
    geology: 'mossySlate',
    soil: [[110, 116, 120], [86, 96, 104], [130, 132, 128], [96, 108, 104]],
    rock: [92, 100, 110],
    deep: [34, 36, 48],
    stone: [150, 152, 156],
    fleck: [120, 170, 80],
    emit: 0,
    dirt: [124, 112, 104],
    mote: '#ffb6d0',
    moteKind: 'leaf',
    tints: ['#ffffff', '#ff9ec0', '#ffd59a', '#c8b0ff'],
  }),
  ruins: def({
    id: 'ruins',
    name: 'Moonlit Ruins',
    sky: ['#050a18', '#0e1c38', '#24406a', '#5a7ca0'],
    sun: '#f4f6ff',
    glow: '#b8d0ff',
    moon: true,
    stars: true,
    focal: 'fullmoon',
    sunY: 0.27,
    sunSize: 2.1,
    cloud: ['#7a90b8', '#1a2844'],
    cloudAlpha: 0.5,
    ridges: ['#4a6488', '#344c70', '#24385a', '#16243e'],
    ridgeStyle: 'hills',
    landmark: 'ruins',
    snow: null,
    haze: '#6a88b0',
    hazeAmt: 1.2,
    woods: { color: [14, 28, 44], kind: 'pine' },
    crust: [70, 104, 98],
    crustLight: [160, 190, 190],
    crustDark: [30, 48, 60],
    dressing: 'moss',
    flowers: ['#c8d8ff', '#a0c0e0', '#ffffff'],
    bloom: 0.03,
    props: ['pillar', 'arch', 'urn', 'pillar', 'rock', 'bush'],
    foliage: ['#1e3438', '#2e4c4c'],
    geology: 'limestone',
    soil: [[150, 148, 140], [124, 124, 122], [168, 164, 150], [110, 112, 114]],
    rock: [120, 122, 126],
    deep: [20, 26, 40],
    stone: [178, 176, 168],
    fleck: [200, 220, 255],
    emit: 0.15,
    dirt: [110, 110, 108],
    mote: '#cfe0ff',
    moteKind: 'firefly',
    tints: ['#ffffff', '#7fa0ff', '#80d0c0', '#a090ff'],
  }),
  autumn: def({
    id: 'autumn',
    name: 'Autumn Highlands',
    sky: ['#6a4a6a', '#d07a48', '#f4a84a', '#ffe0a0'],
    sun: '#fff0c8',
    glow: '#ffbe60',
    moon: false,
    stars: false,
    focal: 'amber',
    sunY: 0.34,
    sunSize: 1.5,
    cloud: ['#ffe2b0', '#c07050'],
    cloudAlpha: 0.85,
    ridges: ['#e0a080', '#c87a58', '#a8563a', '#7a3a28'],
    ridgeStyle: 'hills',
    landmark: 'windmill',
    snow: null,
    haze: '#ffd8a0',
    hazeAmt: 1.1,
    woods: { color: [180, 50, 30], kind: 'round', accent: [220, 120, 40] },
    crust: [168, 110, 48],
    crustLight: [240, 180, 80],
    crustDark: [100, 50, 30],
    dressing: 'grass',
    flowers: ['#e0442a', '#f08a2a', '#ffc84a'],
    bloom: 0.18,
    props: ['maple', 'maple', 'maple', 'bush', 'rock', 'pine'],
    foliage: ['#c03a24', '#e0802a'],
    geology: 'ochre',
    soil: [[196, 140, 70], [170, 110, 56], [214, 166, 90], [150, 96, 54]],
    rock: [176, 126, 70],
    deep: [56, 32, 28],
    stone: [220, 176, 110],
    fleck: [255, 220, 150],
    emit: 0,
    dirt: [160, 108, 62],
    mote: '#ff8a3a',
    moteKind: 'leaf',
    tints: ['#ffffff', '#ff7a4a', '#ffd060', '#d05a6a'],
  }),
  alien: def({
    id: 'alien',
    name: 'Alien Biolume',
    sky: ['#0a0624', '#2a1060', '#1a4a7a', '#20b0a0'],
    sun: '#a8fff0',
    glow: '#60f0e0',
    moon: true,
    stars: true,
    focal: 'twinmoons',
    sunY: 0.26,
    sunSize: 1.5,
    cloud: ['#b07cff', '#30105a'],
    cloudAlpha: 0.35,
    ridges: ['#5a4aa0', '#3a3a8a', '#2a2a6a', '#1a1e50'],
    ridgeStyle: 'spires',
    landmark: 'spires',
    snow: null,
    haze: '#30d0c0',
    hazeAmt: 1.2,
    woods: { color: [80, 255, 220], kind: 'spire' },
    crust: [40, 150, 150],
    crustLight: [120, 255, 220],
    crustDark: [40, 40, 100],
    dressing: 'moss',
    flowers: ['#7cffe4', '#d08cff', '#ff8cf0'],
    bloom: 0.16,
    props: ['glowplant', 'mushroom', 'tendril', 'glowplant', 'mushroom', 'crystal'],
    foliage: ['#3cffd8', '#b46cff'],
    geology: 'alien',
    soil: [[70, 48, 120], [48, 44, 104], [86, 56, 130], [40, 56, 100]],
    rock: [52, 42, 96],
    deep: [12, 8, 32],
    stone: [100, 90, 160],
    fleck: [80, 255, 220],
    emit: 1,
    dirt: [90, 80, 130],
    mote: '#80ffe8',
    moteKind: 'firefly',
    tints: ['#ffffff', '#ff6ad8', '#4affc0', '#6a8aff'],
  }),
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
