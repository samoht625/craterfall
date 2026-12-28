import type { BlastStyle, Look } from '../sim'

/**
 * Declarative description of an expansion weapon: how its payload travels and
 * the effects it runs on impact (and optionally on each bounce or in flight).
 */

export type Mat = 'dirt' | 'rubber' | 'glue' | 'ice' | 'tar' | 'metal' | 'leaf' | 'candy'

export type FlightKind = 'arc' | 'line' | 'self' | 'target' | 'under' | 'sky'

export interface Flight {
  kind: FlightKind
  n: number
  /** Degrees between volley members. */
  spread: number
  /** Ticks between volley members. */
  gap: number
  /** Random angle jitter in degrees. */
  jitter: number
  /** Power spread across the volley. */
  range: number
  g: number
  speed: number
  home: number
  ghost: boolean
  /** Ticks a ghost may pass through terrain before detonating; 0 is unlimited. */
  pierce: number
  bounce: number
  /** Extra bounce elasticity. */
  spring: number
  prox: number
  air: number
  apex: boolean
  fuse: number
  roll: 'none' | 'fwd' | 'back' | 'down'
  rollTime: number
  through: boolean
  dig: 'none' | 'straight' | 'arc' | 'seek' | 'down'
  digTime: number
  digR: number
  drop: boolean
  wrap: boolean
  walls: boolean
  wobble: number
  drag: number
  look: Look
  size: number
  /** Visual projectile shape. */
  shape: Shape
  /** Fire an extra effect every `every` ticks in flight. */
  every: number
  trail: Effect[]
  onBounce: Effect[]
  /** Horizontal spacing of a formation launched side by side. */
  line: number
  direct: boolean
}

export type Shape =
  | 'orb'
  | 'ball'
  | 'rock'
  | 'cube'
  | 'star'
  | 'ring'
  | 'blade'
  | 'bead'
  | 'bubble'
  | 'saw'
  | 'saucer'
  | 'barrel'
  | 'hammer'
  | 'coin'
  | 'feather'
  | 'spike'
  | 'clover'
  | 'ghost'
  | 'anvil'
  | 'crystal'
  | 'fog'
  | 'turret'
  | 'vortex'

export type Effect =
  | { op: 'blast'; r: number; d: number; n: number; gap: number; spread: number; carve: boolean; kick: number; style?: BlastStyle }
  | { op: 'chain'; pat: 'ring' | 'spiral' | 'down' | 'up' | 'line' | 'scatter' | 'column' | 'cross' | 'wave'; n: number; r: number; d: number; step: number; gap: number }
  | { op: 'burst'; pat: 'up' | 'radial' | 'down' | 'aim' | 'forward' | 'rain' | 'fountain' | 'seek' | 'sky'; n: number; spd: number; gap: number; sub: string }
  | { op: 'pellets'; n: number; d: number; life: number; kind: 'snow' | 'gold' | 'fire' | 'spark' | 'glass' | 'candy' | 'rock' | 'bubble' }
  | { op: 'flow'; n: number; d: number; life: number; kind: 'fire' | 'lava' | 'water' | 'acid' | 'goo' | 'mud' | 'paint' | 'oil'; force: number; coat?: Mat }
  | { op: 'build'; shape: BuildShape; r: number; h: number; mat: Mat }
  | { op: 'cut'; shape: 'pit' | 'shaft' | 'vee' | 'strip' | 'cave' | 'cone' | 'tube' | 'spiral' | 'bowl' | 'island' | 'crack'; r: number; h: number }
  | { op: 'zap'; r: number; d: number; n: number; style: 'zap' | 'laser' }
  | { op: 'beam'; d: number; n: number; pierce: boolean; r: number; push: number; style: 'zap' | 'laser'; spread: number }
  | { op: 'shove'; mode: ShoveMode; r: number; f: number; d: number }
  | { op: 'pull'; r: number; life: number; d: number }
  | { op: 'cloud'; r: number; life: number; d: number; drift: number }
  | { op: 'turret'; n: number; gap: number; r: number; kind: 'laser' | 'missile' | 'bomb' | 'bolt' | 'flame' | 'spray'; d: number; hover: number }
  | { op: 'swarm'; n: number; d: number; life: number; ghost: boolean }
  | { op: 'strike'; n: number; r: number; d: number; width: number; kind: 'lightning' | 'laser' | 'meteor' | 'missile' }
  | { op: 'orbit'; n: number; r: number; d: number; life: number }
  | { op: 'jump'; f: number; back: boolean; hop: number }
  | { op: 'dash'; f: number; d: number }
  | { op: 'lift'; who: 'me' | 'foe' | 'both'; h: number }
  | { op: 'sink'; depth: number }
  | { op: 'stick' }
  | { op: 'roar'; n: number }
  | { op: 'wait'; t: number }
  | { op: 'field'; r: number; life: number; d: number; mode: 'tornado' | 'vortex' | 'grind' | 'wave' }
  | { op: 'trace'; n: number; line: boolean }
  | { op: 'chaos'; n: number }
  | { op: 'onHit'; fx: Effect[] }
  | { op: 'my'; fx: Effect[] }
  | { op: 'foe'; fx: Effect[] }
  | { op: 'repeat'; n: number; gap: number; fx: Effect[] }
  | { op: 'rays'; n: number; d: number; len: number; r: number }
  | { op: 'hammer'; n: number; r: number; d: number }
  | { op: 'exchange' }
  | { op: 'tether'; d: number; n: number }
  | { op: 'safe'; r: number; d: number }
  | { op: 'leap'; f: number }
  | { op: 'rain'; n: number; kind: 'water' | 'acid' | 'fire' | 'snow'; d: number; width: number }
  | { op: 'lucky'; r: number; d: number; chance: number }

export type BuildShape = 'ball' | 'mound' | 'wall' | 'walls' | 'dome' | 'box' | 'funnel' | 'forest' | 'spike' | 'bridge' | 'tower' | 'lollipop' | 'ring' | 'rubble' | 'float' | 'coat' | 'cone'
export type ShoveMode = 'push' | 'up' | 'pull' | 'toward' | 'down' | 'random' | 'toss'

export interface Spec {
  flight: Flight
  effects: Effect[]
  style?: BlastStyle
  /** Pre-launch effects run at the shooter. */
  before: Effect[]
}
