import type { BlastStyle, Look } from '../sim'
import type { BuildShape, Effect, Flight, FlightKind, Mat, Shape, ShoveMode, Spec } from './spec'

/**
 * Compact notation for expansion weapons.
 *
 *   flight options | effect, effect, ...
 *
 * Flight options are `key=value`, flags, or a projectile shape. Effects are `op(args)`.
 * Bursts nest a sub-projectile: burst(up,5,3.5,0,{b=2|b(12,8)}).
 * onb={...} runs effects on each bounce and emit=N{...} every N ticks in flight.
 * Text after ^ runs on the shooter at launch.
 */

const LOOKS: Partial<Record<Shape, Look>> = {
  orb: 'shell',
  ball: 'roller',
  rock: 'dirt',
  cube: 'bomb',
  star: 'spark',
  ring: 'zap',
  blade: 'bullet',
  bead: 'ice',
  bubble: 'ice',
  saw: 'roller',
  saucer: 'missile',
  barrel: 'bomb',
  hammer: 'bomb',
  coin: 'spark',
  feather: 'ice',
  spike: 'bullet',
  clover: 'spark',
  ghost: 'spark',
  anvil: 'bomb',
  crystal: 'ice',
  fog: 'dirt',
  turret: 'bomb',
  vortex: 'zap',
}

export function baseFlight(): Flight {
  return {
    kind: 'arc',
    n: 1,
    spread: 0,
    gap: 0,
    jitter: 0,
    range: 0,
    g: 1,
    speed: 1,
    home: 0,
    ghost: false,
    pierce: 0,
    bounce: 0,
    spring: 0.7,
    prox: 0,
    air: 0,
    apex: false,
    fuse: 0,
    roll: 'none',
    rollTime: 140,
    through: false,
    dig: 'none',
    digTime: 90,
    digR: 6,
    drop: false,
    wrap: false,
    walls: false,
    wobble: 0,
    drag: 0,
    look: 'shell',
    size: 3.4,
    shape: 'orb',
    every: 0,
    trail: [],
    onBounce: [],
    line: 0,
    direct: false,
  }
}

function split(s: string, sep = ','): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(' || ch === '{') depth++
    if (ch === ')' || ch === '}') depth--
    if (ch === sep && depth === 0) {
      if (cur.trim()) out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

const block = (s: string) => s.slice(1, -1)

export function parseFlight(src: string): Flight {
  const f = baseFlight()
  for (const tok of split(src.trim(), ' ')) {
    const [k, v] = tok.includes('=') ? [tok.slice(0, tok.indexOf('=')), tok.slice(tok.indexOf('=') + 1)] : [tok, '1']
    const num = Number(v)
    switch (k) {
      case 'line':
      case 'self':
      case 'target':
      case 'under':
      case 'sky':
        f.kind = k as FlightKind
        break
      case 'n': f.n = num; break
      case 'sp': f.spread = num; break
      case 'gap': f.gap = num; break
      case 'jit': f.jitter = num; break
      case 'rng': f.range = num; break
      case 'g': f.g = num; break
      case 'v': f.speed = num; break
      case 'home': f.home = tok.includes('=') ? num : 170; break
      case 'ghost': f.ghost = true; break
      case 'pierce': f.pierce = num; break
      case 'b': f.bounce = num; break
      case 'spring': f.spring = num; break
      case 'prox': f.prox = num; break
      case 'air': f.air = num; break
      case 'apex': f.apex = true; break
      case 'fuse': f.fuse = num; break
      case 'roll': f.roll = (tok.includes('=') ? v : 'fwd') as Flight['roll']; break
      case 't': f.rollTime = num; break
      case 'through': f.through = true; break
      case 'dig': f.dig = (tok.includes('=') ? v : 'straight') as Flight['dig']; break
      case 'dt': f.digTime = num; break
      case 'dr': f.digR = num; break
      case 'drop': f.drop = true; break
      case 'wrap': f.wrap = true; break
      case 'walls': f.walls = true; break
      case 'wob': f.wobble = num; break
      case 'drag': f.drag = num; break
      case 'look': f.look = v as Look; break
      case 'size': f.size = num; break
      case 'row': f.line = num; break
      case 'direct': f.direct = true; break
      case 'onb': f.onBounce = parseEffects(block(v)); break
      case 'emit': {
        const [every, body] = [v.slice(0, v.indexOf('{')), v.slice(v.indexOf('{'))]
        f.every = Number(every)
        f.trail = parseEffects(block(body))
        break
      }
      default:
        if (k in LOOKS) {
          f.shape = k as Shape
          f.look = LOOKS[k as Shape] ?? 'shell'
          break
        }
        throw new Error(`Unknown flight option ${tok}`)
    }
  }
  if (f.kind === 'line' && !src.includes('v=')) f.speed = 1.6
  return f
}

export function parseEffects(src: string): Effect[] {
  return split(src).map(parseEffect)
}

function parseEffect(src: string): Effect {
  const open = src.indexOf('(')
  const op = open < 0 ? src : src.slice(0, open)
  const a = open < 0 ? [] : split(src.slice(open + 1, -1))
  const n = (i: number, d: number) => (a[i] === undefined || a[i] === '_' ? d : Number(a[i]))
  const s = <T extends string>(i: number, d: T) => (a[i] === undefined || a[i] === '_' ? d : (a[i] as T))
  switch (op) {
    case 'b': return { op: 'blast', r: n(0, 28), d: n(1, 30), n: 1, gap: 0, spread: 0, carve: true, kick: n(2, 1) }
    case 'hit': return { op: 'blast', r: n(0, 20), d: n(1, 30), n: 1, gap: 0, spread: 0, carve: false, kick: n(2, 1) }
    case 'flash': return { op: 'blast', r: n(0, 40), d: n(1, 30), n: 1, gap: 0, spread: 0, carve: false, kick: 0.4, style: s<BlastStyle>(2, 'plasma') }
    case 'chain': return { op: 'chain', pat: s(0, 'ring' as ChainPat), n: n(1, 6), r: n(2, 14), d: n(3, 8), step: n(4, 20), gap: n(5, 5) }
    case 'burst': return { op: 'burst', pat: s(0, 'up' as BurstPat), n: n(1, 5), spd: n(2, 3), gap: n(3, 0), sub: block(a[4] ?? '{|b(12,8)}') }
    case 'pel': return { op: 'pellets', n: n(0, 20), d: n(1, 3), life: n(2, 160), kind: s(3, 'snow' as PelKind) }
    case 'flow': return { op: 'flow', kind: s(0, 'fire' as FlowKind), n: n(1, 14), d: n(2, 3), life: n(3, 140), force: n(4, 2.5), coat: a[5] ? (a[5] as Mat) : undefined }
    case 'build': return { op: 'build', shape: s<BuildShape>(0, 'ball'), r: n(1, 40), h: n(2, 100), mat: s<Mat>(3, 'dirt') }
    case 'cut': return { op: 'cut', shape: s(0, 'pit' as CutShape), r: n(1, 30), h: n(2, 100) }
    case 'zap': return { op: 'zap', r: n(0, 110), d: n(1, 30), n: n(2, 1), style: s(3, 'zap' as 'zap' | 'laser') }
    case 'beam': return { op: 'beam', d: n(0, 50), n: n(1, 1), pierce: n(2, 0) > 0, r: n(3, 8), push: n(4, 0), style: s(5, 'laser' as 'zap' | 'laser'), spread: n(6, 0) }
    case 'shove': return { op: 'shove', mode: s<ShoveMode>(0, 'push'), r: n(1, 70), f: n(2, 6), d: n(3, 0) }
    case 'pull': return { op: 'pull', r: n(0, 140), life: n(1, 100), d: n(2, 2) }
    case 'cloud': return { op: 'cloud', r: n(0, 40), life: n(1, 120), d: n(2, 2), drift: n(3, 0.2) }
    case 'turret': return { op: 'turret', kind: s(0, 'bolt' as TurretKind), n: n(1, 8), gap: n(2, 8), r: n(3, 220), d: n(4, 7), hover: n(5, 10) }
    case 'swarm': return { op: 'swarm', n: n(0, 10), d: n(1, 5), life: n(2, 120), ghost: n(3, 0) > 0 }
    case 'strike': return { op: 'strike', kind: s(0, 'lightning' as StrikeKind), n: n(1, 5), r: n(2, 16), d: n(3, 12), width: n(4, 80) }
    case 'orbit': return { op: 'orbit', n: n(0, 5), r: n(1, 50), d: n(2, 5), life: n(3, 110) }
    case 'jump': return { op: 'jump', f: n(0, 1), back: n(1, 0) > 0, hop: n(2, 1) }
    case 'dash': return { op: 'dash', f: n(0, 160), d: n(1, 20) }
    case 'lift': return { op: 'lift', who: s(0, 'me' as 'me' | 'foe' | 'both'), h: n(1, 120) }
    case 'sink': return { op: 'sink', depth: n(0, 50) }
    case 'stick': return { op: 'stick' }
    case 'roar': return { op: 'roar', n: n(0, 8) }
    case 'wait': return { op: 'wait', t: n(0, 20) }
    case 'field': return { op: 'field', mode: s(0, 'tornado' as FieldMode), r: n(1, 50), life: n(2, 140), d: n(3, 2) }
    case 'trace': return { op: 'trace', n: n(0, 9), line: n(1, 0) > 0 }
    case 'chaos': return { op: 'chaos', n: n(0, 1) }
    case 'ifHit': return { op: 'onHit', fx: parseEffects(block(a[0])) }
    case 'me': return { op: 'my', fx: parseEffects(block(a[0])) }
    case 'foe': return { op: 'foe', fx: parseEffects(block(a[0])) }
    case 'rep': return { op: 'repeat', n: n(0, 3), gap: n(1, 10), fx: parseEffects(block(a[2])) }
    case 'rays': return { op: 'rays', n: n(0, 8), d: n(1, 10), len: n(2, 140), r: n(3, 5) }
    case 'hammer': return { op: 'hammer', n: n(0, 4), r: n(1, 20), d: n(2, 10) }
    case 'swap': return { op: 'exchange' }
    case 'tether': return { op: 'tether', d: n(0, 8), n: n(1, 5) }
    case 'land': return { op: 'safe', r: n(0, 40), d: n(1, 30) }
    case 'leap': return { op: 'leap', f: n(0, 1) }
    case 'rain': return { op: 'rain', kind: s(0, 'water' as Of<'rain'>['kind']), n: n(1, 30), d: n(2, 3), width: n(3, 80) }
    case 'lucky': return { op: 'lucky', r: n(0, 40), d: n(1, 80), chance: n(2, 0.1) }
    default:
      throw new Error(`Unknown effect ${op}`)
  }
}

type Of<K extends Effect['op']> = Extract<Effect, { op: K }>
type ChainPat = Of<'chain'>['pat']
type BurstPat = Of<'burst'>['pat']
type PelKind = Of<'pellets'>['kind']
type FlowKind = Of<'flow'>['kind']
type CutShape = Of<'cut'>['shape']
type TurretKind = Of<'turret'>['kind']
type StrikeKind = Of<'strike'>['kind']
type FieldMode = Of<'field'>['mode']

export function parsePayload(src: string): { flight: Flight; effects: Effect[] } {
  let depth = 0
  let at = -1
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (ch === '{') depth++
    else if (ch === '}') depth--
    else if (ch === '|' && depth === 0) {
      at = i
      break
    }
  }
  if (at < 0) return { flight: baseFlight(), effects: parseEffects(src) }
  return { flight: parseFlight(src.slice(0, at)), effects: parseEffects(src.slice(at + 1)) }
}

export function parseSpec(src: string, style?: BlastStyle): Spec {
  const [main, before] = split(src, '^')
  const p = parsePayload(main)
  return { ...p, style, before: before ? parseEffects(before) : [] }
}
