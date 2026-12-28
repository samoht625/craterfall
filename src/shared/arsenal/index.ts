import type { BlastStyle } from '../sim'
import type { Category, WeaponDef } from '../weapons'
import { CLASSIC } from './classic'
import { MOBILE } from './mobile'
import { parsePayload, parseSpec } from './parse'
import type { Effect, Spec } from './spec'

export interface PackDef {
  id: string
  name: string
  color: string
  era: 'classic' | 'mobile'
  size: number
  /** Weapons known to exist whose pack could not be confirmed. */
  mixed?: boolean
}

/** [pack name, color, default blast style, rows of "Name :: description :: spec"] */
export type PackSource = [string, string, BlastStyle, string]

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/\+/g, 'and')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export const PACKS: PackDef[] = [{ id: 'original', name: 'Original', color: '#fbbf24', era: 'classic', size: 30 }]
export const EXPANSION: WeaponDef[] = []

function estimate(list: Effect[]): { r: number; d: number } {
  let r = 0
  let d = 0
  for (const e of list) {
    switch (e.op) {
      case 'blast':
        r = Math.max(r, e.r)
        d += e.d
        break
      case 'chain':
        r = Math.max(r, e.r + Math.min(e.step, 40))
        d += e.d * Math.min(e.n, 4)
        break
      case 'burst': {
        const k = estimate(parsePayload(e.sub).effects)
        r = Math.max(r, 40, k.r)
        d += k.d * Math.min(e.n, 6)
        break
      }
      case 'dash':
        d += e.d
        r = Math.max(r, 20)
        break
      case 'pellets':
      case 'flow':
        r = Math.max(r, 40)
        d += e.d * Math.min(e.n, 12)
        break
      case 'zap':
      case 'beam':
        r = Math.max(r, e.op === 'zap' ? e.r * 0.6 : 14)
        d += e.d * e.n
        break
      case 'turret':
        r = Math.max(r, 60)
        d += e.d * e.n * 0.5
        break
      case 'swarm':
      case 'strike':
      case 'orbit':
      case 'rays':
        r = Math.max(r, 50)
        d += e.d * e.n * 0.5
        break
      case 'shove':
        r = Math.max(r, e.r * 0.6)
        d += e.d
        break
      case 'pull':
      case 'cloud':
      case 'field':
        r = Math.max(r, Math.min(e.r, 70))
        d += e.d * 8
        break
      case 'repeat': {
        const s = estimate(e.fx)
        r = Math.max(r, s.r)
        d += s.d * e.n
        break
      }
      case 'onHit':
      case 'foe':
      case 'my': {
        const s = estimate(e.fx)
        r = Math.max(r, s.r)
        d += s.d
        break
      }
      case 'build':
      case 'cut':
        r = Math.max(r, e.r)
        break
      case 'chaos':
        d += 50
        r = Math.max(r, 40)
        break
      case 'roar':
        d += e.n * 3
        r = Math.max(r, 80)
        break
      case 'hammer':
        r = Math.max(r, e.r)
        d += e.d * e.n
        break
      case 'tether':
        d += e.d * e.n
        r = Math.max(r, 30)
        break
      case 'safe':
        r = Math.max(r, e.r)
        d += e.d * 0.5
        break
      case 'rain':
        r = Math.max(r, e.width * 0.5)
        d += e.d * 8
        break
      case 'lucky':
        r = Math.max(r, e.r)
        d += e.d * e.chance * 2
        break
      case 'leap':
      case 'jump':
      case 'lift':
      case 'sink':
      case 'stick':
      case 'wait':
      case 'trace':
      case 'exchange':
        break
      default: {
        const never: never = e
        throw new Error(String(never))
      }
    }
  }
  return { r, d }
}

function flatten(list: Effect[]): Effect[] {
  const out: Effect[] = []
  for (const e of list) {
    out.push(e)
    if (e.op === 'repeat' || e.op === 'onHit' || e.op === 'my' || e.op === 'foe') out.push(...flatten(e.fx))
    if (e.op === 'burst') out.push(...flatten(parsePayload(e.sub).effects))
  }
  return out
}

function categoryFor(s: Spec, d: number): Category {
  const f = s.flight
  const all = flatten(s.effects.concat(f.onBounce, f.trail))
  const ops = new Set(all.map((e) => e.op))
  if (ops.has('trace')) return 'Precision'
  if (ops.has('jump') || ops.has('leap') || ops.has('dash') || ops.has('lift') || (ops.has('shove') && !ops.has('blast')) || ops.has('tether') || ops.has('sink') || (ops.has('pull') && !ops.has('blast')) || ops.has('exchange')) return 'Utility'
  if (d < 12 && (ops.has('build') || ops.has('cut') || ops.has('blast'))) return 'Terrain'
  if (f.home || f.drop || f.dig === 'seek' || f.kind === 'under' || ops.has('swarm')) return 'Homing'
  if (f.dig !== 'none' || f.pierce) return 'Burrowing'
  if (ops.has('beam') || ops.has('zap') || ops.has('rays') || ops.has('turret') || ops.has('orbit') || all.some((e) => e.op === 'strike' && (e.kind === 'laser' || e.kind === 'lightning')) || s.style === 'electric') return 'Energy'
  if (ops.has('flow') || ops.has('cloud') || ops.has('rain') || ops.has('field') || s.style === 'water' || s.style === 'ice' || s.style === 'acid') return 'Elemental'
  if (f.kind === 'line' || f.direct) return 'Precision'
  if (f.n > 2 || ops.has('burst') || ops.has('pellets') || ops.has('chain') || ops.has('strike')) return 'Spread'
  return 'Explosive'
}

function utilityFor(s: Spec, d: number): WeaponDef['utility'] {
  const ops = s.effects.map((e) => e.op)
  if (ops.includes('trace')) return 'aim'
  if (d >= 12) return undefined
  if (ops.includes('cut') && !ops.includes('build')) return 'clear'
  if (ops.includes('blast') && !ops.includes('build') && !ops.includes('cut') && !ops.includes('jump')) return 'clear'
  if (ops.includes('build') || ops.includes('flow')) return 'dirt'
  return 'move'
}

function add(src: PackSource, era: PackDef['era']) {
  const [name, color, style, rows] = src
  const id = slug(name)
  const lines = rows
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  PACKS.push({ id, name: name === 'Mobile Mix' ? 'Mobile Expansions' : name, color, era, size: lines.length, mixed: name === 'Mobile Mix' || undefined })
  for (const line of lines) {
    const parts = line.split('::').map((p) => p.trim())
    const [raw, desc, body, st] = parts
    const approx = raw.endsWith('~')
    const wname = approx ? raw.slice(0, -1) : raw
    const [colr, shapeStyle] = (st ?? '').split('/')
    const spec = parseSpec(body, (colr && !colr.startsWith('#') ? colr : shapeStyle || style) as BlastStyle)
    const f = spec.flight
    const e = estimate(spec.effects.concat(f.onBounce, f.trail, spec.before))
    const dmg = Math.round(Math.min(150, e.d * (f.n > 1 ? Math.min(4, 1 + f.n * 0.4) : 1)))
    const radius = Math.round(Math.max(8, Math.min(120, e.r || 20)))
    const utility = utilityFor(spec, dmg)
    let value = dmg <= 0 ? 3 : Math.max(3, Math.min(10, Math.round(2 + dmg / 16 + radius / 60)))
    if (f.home) value += 1
    EXPANSION.push({
      id: slug(wname),
      name: wname,
      kind: 'pack',
      desc,
      radius,
      damage: dmg,
      color: colr?.startsWith('#') ? colr : color,
      count: f.n,
      value: Math.min(10, value),
      utility,
      pack: id,
      cat: categoryFor(spec, dmg),
      spec,
      approx: approx || undefined,
    })
  }
}

for (const p of CLASSIC) add(p, 'classic')
for (const p of MOBILE) add(p, 'mobile')
