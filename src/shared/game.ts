import { Rng, clamp, normAngle } from './math'
import { H, TERRAIN_PRESETS, Terrain, W, decodeTerrain, encodeTerrain, generateTerrain, terrainProfile, type TerrainPreset } from './terrain'
import { WEAPONS, arsenal, isPack, isWeapon } from './weapons'

export const VOLLEYS = 10
export const MAX_MOVES = 4
export const MOVE_DISTANCE = 28
export const TANK_HALF = 13
export const TANK_HEIGHT = 14
export const BARREL = 20

export type ThemeId = 'auto' | 'highland' | 'mesa' | 'twilight' | 'arctic' | 'volcanic' | 'tropical' | 'sakura' | 'ruins' | 'autumn' | 'alien'
export const THEMES: ThemeId[] = ['auto', 'highland', 'mesa', 'twilight', 'arctic', 'volcanic', 'tropical', 'sakura', 'ruins', 'autumn', 'alien']
export type BiomeTheme = Exclude<ThemeId, 'auto'>
export const BIOME_THEMES = THEMES.filter((t): t is BiomeTheme => t !== 'auto')
/** Number of tank color pairs the client can draw. */
export const TEAM_PAIRS = 6

export interface MatchOptions {
  /** Visual theme only; has no effect on gameplay. 'auto' or absent rolls one per match. */
  theme?: ThemeId
  terrain: TerrainPreset
  wind: boolean
  /** Roll mild wind settings each match, overriding the wind fields below. */
  randomWind?: boolean
  /** Vary starting sides, spacing and tank colors each match. */
  variety?: boolean
  /** Maximum wind strength, 0-10. */
  windSpeed: number
  /** How much wind shifts between turns, 0-10. 0 keeps it steady. */
  windVariability: number
  /** Change wind every N turns. */
  windEvery: number
  /** Explosion kick multiplier in percent. */
  kick: number
  /** Weapon packs in rotation. Absent means every pack. */
  packs?: string[]
}

export const DEFAULT_OPTIONS: MatchOptions = {
  theme: 'auto',
  terrain: 'random',
  wind: false,
  randomWind: true,
  variety: true,
  windSpeed: 5,
  windVariability: 4,
  windEvery: 1,
  kick: 100,
}

export function sanitizeOptions(raw: unknown): MatchOptions {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<MatchOptions>
  const num = (v: unknown, lo: number, hi: number, d: number) =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : d
  return {
    ...(THEMES.includes(o.theme as ThemeId) ? { theme: o.theme } : {}),
    ...(Array.isArray(o.packs) && o.packs.some(isPack) ? { packs: [...new Set(o.packs.filter(isPack))] } : {}),
    terrain: TERRAIN_PRESETS.includes(o.terrain as TerrainPreset) ? (o.terrain as TerrainPreset) : DEFAULT_OPTIONS.terrain,
    wind: o.wind === true,
    ...(o.randomWind === true ? { randomWind: true } : {}),
    ...(o.variety === true ? { variety: true } : {}),
    windSpeed: num(o.windSpeed, 1, 10, DEFAULT_OPTIONS.windSpeed),
    windVariability: num(o.windVariability, 0, 10, DEFAULT_OPTIONS.windVariability),
    windEvery: num(o.windEvery, 1, 10, DEFAULT_OPTIONS.windEvery),
    kick: num(o.kick, 0, 200, DEFAULT_OPTIONS.kick),
  }
}

export interface TracerHint {
  x: number
  y: number
  offset: number
}

export interface Tank {
  x: number
  /** Bottom of the treads. */
  y: number
  vx: number
  vy: number
  angle: number
  power: number
  score: number
  moves: number
  weapons: string[]
  name: string
  hints: TracerHint[]
}

export interface GameState {
  seed: number
  rng: Rng
  options: MatchOptions
  practice: boolean
  terrain: Terrain
  tanks: [Tank, Tank]
  turn: 0 | 1
  shots: number
  wind: number
  over: boolean
}

export function tankCenter(t: Tank): { x: number; y: number } {
  return { x: t.x, y: t.y - TANK_HEIGHT / 2 }
}

export function pivot(t: Tank): { x: number; y: number } {
  return { x: t.x, y: t.y - 11 }
}

const salted = (seed: number, salt: number) => new Rng(Math.imul(seed ^ salt, 0x85ebca6b))

export function themeFor(seed: number, theme: ThemeId | undefined): BiomeTheme {
  if (theme && theme !== 'auto') return theme
  return salted(seed, 0xabcdef).pick(BIOME_THEMES)
}

/** Whether player 1 starts on the right. */
export function sidesSwapped(seed: number, options: MatchOptions): boolean {
  return options.variety === true && salted(seed, 0x51de).next() < 0.5
}

export function teamPairFor(seed: number, options: MatchOptions): number {
  return options.variety ? salted(seed, 0xc0102).int(TEAM_PAIRS) : 0
}

/** Opening wind and strength cap for a randomly rolled match: calm through brisk, in either direction. */
function windRoll(seed: number) {
  const r = salted(seed, 0x3a1d)
  const gust = r.pick([0, 2, 3, 4, 5, 6, 7])
  const opening = r.next() < 0.5 ? -gust : gust
  return { opening, cap: Math.min(8, gust + r.int(2)), variability: 2 + r.int(4), every: 1 + r.int(3) }
}

/** Distance of each tank from its screen edge, from long range to close quarters. */
const SPACING_BANDS = [[65, 90], [120, 150], [180, 210], [240, 265]] as const
const spacingBand = (seed: number) => salted(seed, 0x7d15).int(SPACING_BANDS.length)

/** A fresh match seed that avoids repeating what the previous match rolled. */
export function freshSeed(options: MatchOptions, roll: () => number, prev?: number): number {
  let seed = roll()
  if (prev === undefined) return seed
  const o = options
  const repeats = (s: number) => {
    if (s === prev) return true
    if (o.terrain === 'random' && terrainProfile('random', s) === terrainProfile('random', prev)) return true
    if ((!o.theme || o.theme === 'auto') && themeFor(s, 'auto') === themeFor(prev, 'auto')) return true
    if (o.variety && (teamPairFor(s, o) === teamPairFor(prev, o) || sidesSwapped(s, o) === sidesSwapped(prev, o) || spacingBand(s) === spacingBand(prev))) return true
    if (o.randomWind && windRoll(s).opening === windRoll(prev).opening) return true
    return false
  }
  for (let n = 0; n < 500 && repeats(seed); n++) seed = roll()
  return seed
}

function rollWind(seed: number, options: MatchOptions): MatchOptions {
  if (!options.randomWind) return options
  const w = windRoll(seed)
  if (w.opening === 0) return { ...options, randomWind: false, wind: false }
  return { ...options, randomWind: false, wind: true, windSpeed: w.cap, windVariability: w.variability, windEvery: w.every }
}

export function createGame(seed: number, chosen: MatchOptions, names: [string, string], loadouts: [string[], string[]], practice = false): GameState {
  const options = rollWind(seed, chosen)
  const rng = new Rng(seed)
  const terrain = generateTerrain(options.terrain, rng)
  let xs = [Math.round(rng.range(90, 190)), Math.round(rng.range(W - 190, W - 90))]
  if (options.variety) {
    // Both tanks share one spacing per match, with a little personal jitter.
    const [lo, hi] = SPACING_BANDS[spacingBand(seed)]
    const inset = rng.range(lo, hi)
    xs = [Math.round(inset + rng.range(-12, 12)), Math.round(W - inset + rng.range(-12, 12))]
  }
  const flipped = sidesSwapped(seed, options)
  if (flipped) xs.reverse()
  const make = (i: number): Tank => {
    const x = xs[i]
    return {
      x,
      y: groundAt(terrain, x, 0),
      vx: 0,
      vy: 0,
      angle: x < W / 2 ? 45 : 135,
      power: 60,
      score: 0,
      moves: MAX_MOVES,
      weapons: practice ? arsenal(options.packs).map((d) => d.id) : loadouts[i].slice(),
      name: names[i],
      hints: [],
    }
  }
  const tanks: [Tank, Tank] = [make(0), make(1)]
  const state: GameState = { seed, rng, options, practice, terrain, tanks, turn: 0, shots: 0, wind: 0, over: false }
  if (chosen.randomWind) state.wind = windRoll(seed).opening
  else if (options.wind) state.wind = Math.round(rng.range(-options.windSpeed, options.windSpeed)) || 1
  return state
}

/** Ground height under a tank's footprint, scanning down from y. */
export function groundAt(terrain: Terrain, x: number, y: number): number {
  let g = H
  for (let dx = -8; dx <= 8; dx += 4) g = Math.min(g, terrain.floorBelow(x + dx, y))
  return g
}

export function isBuried(state: GameState, i: number): boolean {
  const t = state.tanks[i]
  let n = 0
  for (let dx = -8; dx <= 8; dx += 4) for (let dy = 4; dy <= 16; dy += 4) if (state.terrain.solid(t.x + dx, t.y - dy)) n++
  if (n >= 6) return true
  // Covered by an overhang close above.
  let roof = 0
  for (let dx = -6; dx <= 6; dx += 3) for (let dy = 14; dy <= 40; dy += 2) if (state.terrain.solid(t.x + dx, t.y - dy)) {
    roof++
    break
  }
  return roof >= 4
}

export function bodyBlocked(terrain: Terrain, x: number, y: number): boolean {
  for (let dx = -8; dx <= 8; dx += 4) if (terrain.solid(x + dx, y - 6) || terrain.solid(x + dx, y - 11)) return true
  return false
}

/** Move the active tank. Returns false if the move is not possible. */
export function moveTank(state: GameState, dir: -1 | 1): boolean {
  if (state.over) return false
  const i = state.turn
  const t = state.tanks[i]
  if (t.moves <= 0 || isBuried(state, i)) return false
  const other = state.tanks[1 - i]
  let x = t.x
  let y = t.y
  let moved = 0
  for (let s = 0; s < MOVE_DISTANCE; s++) {
    const nx = x + dir
    if (nx < TANK_HALF + 2 || nx > W - TANK_HALF - 2) break
    if (Math.abs(nx - other.x) < TANK_HALF * 2 && Math.abs(y - other.y) < TANK_HEIGHT * 1.5) break
    // Climb up to 2px per step; steeper slopes stop the tank.
    let ny = y
    let climb = 0
    while (climb <= 2 && (bodyBlocked(state.terrain, nx, ny) || state.terrain.solid(nx, ny - 1))) {
      ny--
      climb++
    }
    if (climb > 2) break
    ny = groundAt(state.terrain, nx, ny)
    x = nx
    y = ny
    moved++
  }
  if (moved < 4) return false
  t.x = x
  t.y = y
  if (!state.practice) t.moves--
  return true
}

export function settleTanks(state: GameState) {
  for (const t of state.tanks) {
    t.y = groundAt(state.terrain, t.x, t.y)
    t.vx = 0
    t.vy = 0
  }
}

export interface ShotInput {
  weapon: string
  angle: number
  power: number
}

export function validateShot(state: GameState, shot: ShotInput): string | null {
  if (state.over) return 'Match is over'
  if (!isWeapon(shot.weapon) || !state.tanks[state.turn].weapons.includes(shot.weapon)) return 'Weapon not available'
  if (!Number.isInteger(shot.angle) || shot.angle < 0 || shot.angle > 359) return 'Invalid angle'
  if (!Number.isInteger(shot.power) || shot.power < 0 || shot.power > 100) return 'Invalid power'
  return null
}

export function finishTurn(state: GameState) {
  settleTanks(state)
  state.shots++
  if (state.practice) {
    updateWind(state)
    return
  }
  if (state.shots >= VOLLEYS * 2) {
    state.over = true
    return
  }
  state.turn = state.turn === 0 ? 1 : 0
  updateWind(state)
}

function updateWind(state: GameState) {
  const o = state.options
  if (!o.wind || o.windVariability === 0 || state.shots % o.windEvery !== 0) return
  const delta = Math.round(state.rng.range(-o.windVariability, o.windVariability))
  state.wind = clamp(state.wind + delta, -o.windSpeed, o.windSpeed)
}

export function winner(state: GameState): 0 | 1 | null {
  const [a, b] = state.tanks
  return a.score === b.score ? null : a.score > b.score ? 0 : 1
}

export function setAim(t: Tank, angle: number, power: number) {
  t.angle = normAngle(angle)
  t.power = clamp(Math.round(power), 0, 100)
}

// ---------- Draft ----------

export interface Draft {
  pool: string[]
  picks: [string[], string[]]
  turn: 0 | 1
  seed: number
}

/** Deals a draft pool. Weapons in `avoid`, such as the previous match's racks, are used only when the enabled packs run short. */
export function createDraft(seed: number, packs?: readonly string[], avoid: readonly string[] = []): Draft {
  const rng = new Rng(seed ^ 0x5bd1e995)
  const want = VOLLEYS * 2
  const skip = new Set(avoid)
  const enabled = arsenal(packs)
  let candidates = skip.size ? enabled.filter((d) => !skip.has(d.id)) : enabled
  if (candidates.length < want) candidates = [...candidates, ...rng.shuffle(enabled.filter((d) => skip.has(d.id))).slice(0, want - candidates.length)]
  // Round-robin over shuffled packs so each draft samples the whole arsenal.
  const byPack = new Map<string, string[]>()
  for (const d of rng.shuffle(candidates)) {
    const l = byPack.get(d.pack) ?? []
    l.push(d.id)
    byPack.set(d.pack, l)
  }
  const groups = rng.shuffle([...byPack.values()])
  const pool: string[] = []
  while (pool.length < want && groups.some((g) => g.length)) {
    for (const g of groups) {
      const id = g.pop()
      if (id) pool.push(id)
      if (pool.length === want) break
    }
  }
  if (pool.length < want) {
    const have = new Set(pool)
    const rest = rng.shuffle(WEAPONS).sort((a, b) => Number(skip.has(a.id)) - Number(skip.has(b.id)))
    for (const d of rest) {
      if (!have.has(d.id)) pool.push(d.id)
      if (pool.length === want) break
    }
  }
  return { pool: rng.shuffle(pool), picks: [[], []], turn: 0, seed }
}

export function draftDone(d: Draft): boolean {
  return d.pool.length === 0
}

export function draftPick(d: Draft, id: string): boolean {
  const i = d.pool.indexOf(id)
  if (i < 0) return false
  d.pool.splice(i, 1)
  d.picks[d.turn].push(id)
  d.turn = d.turn === 0 ? 1 : 0
  return true
}

export function draftRandom(d: Draft) {
  const rng = new Rng(d.seed + d.pool.length * 7919)
  while (!draftDone(d)) draftPick(d, rng.pick(d.pool))
}

// ---------- Snapshots ----------

export interface Snapshot {
  seed: number
  rng: number
  options: MatchOptions
  practice: boolean
  terrain: string
  tanks: [Tank, Tank]
  turn: 0 | 1
  shots: number
  wind: number
  over: boolean
}

export function snapshot(s: GameState): Snapshot {
  return {
    seed: s.seed,
    rng: s.rng.state,
    options: s.options,
    practice: s.practice,
    terrain: encodeTerrain(s.terrain.data),
    tanks: structuredClone(s.tanks),
    turn: s.turn,
    shots: s.shots,
    wind: s.wind,
    over: s.over,
  }
}

export function restore(s: Snapshot): GameState {
  const terrain = new Terrain(decodeTerrain(s.terrain))
  terrain.mark(0, 0, W, H)
  const rng = new Rng(1)
  rng.state = s.rng
  return { ...s, rng, terrain, tanks: structuredClone(s.tanks) }
}

export function stateHash(s: GameState): number {
  let h = 0x811c9dc5
  const d = s.terrain.data
  for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 0x01000193)
  const meta = JSON.stringify([s.tanks, s.turn, s.shots, s.wind, s.over, s.rng.state])
  for (let i = 0; i < meta.length; i++) h = Math.imul(h ^ meta.charCodeAt(i), 0x01000193)
  return h >>> 0
}
