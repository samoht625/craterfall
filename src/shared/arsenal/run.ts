import { TANK_HALF, TANK_HEIGHT, groundAt, tankCenter } from '../game'
import { clamp, dirOf, len, rotate, sinDeg } from '../math'
import type { BlastStyle, Entity, ShotSim, SoundName } from '../sim'
import { CANDY, CEILING, DIRT, EMPTY, GLUE, H, ICE, LEAF, METAL, RUBBER, TAR, W } from '../terrain'
import { parsePayload } from './parse'
import type { Effect, Flight, Mat, Spec } from './spec'

const MATS: Record<Mat, number> = { dirt: DIRT, rubber: RUBBER, glue: GLUE, ice: ICE, tar: TAR, metal: METAL, leaf: LEAF, candy: CANDY }

const subs = new Map<string, { flight: Flight; effects: Effect[] }>()
function sub(src: string) {
  let s = subs.get(src)
  if (!s) {
    s = parsePayload(src)
    subs.set(src, s)
  }
  return s
}

interface Ctx {
  x: number
  y: number
  vx: number
  vy: number
  hit: number
  depth: number
  color: string
  /** Anchored on the shooter, so zaps and bursts aim at the opponent. */
  mine?: boolean
}

/** Longest a payload keeps bouncing or homing in flight. */
const BOUNCE_LIMIT = 420
const HOMING_LIMIT = 240
const FLIGHT_LIMIT = 600

const RAINBOW = ['#ff5a5a', '#ffa53d', '#ffe14d', '#6ee36e', '#4dc3ff', '#a77bff', '#ff6fd8']

export function launchPack(sim: ShotSim) {
  const spec = sim.def.spec
  if (!spec) return
  new Runner(sim, spec).launch()
}

class Runner {
  private readonly color: string
  private readonly style: BlastStyle
  private readonly dir: number
  private blasts = 0

  constructor(
    private s: ShotSim,
    private spec: Spec,
  ) {
    this.color = s.def.color
    this.style = spec.style ?? 'fire'
    this.dir = dirOf(s.angle).x >= 0 ? 1 : -1
  }

  private tint(i: number) {
    return this.spec.style === 'firework' ? RAINBOW[i % RAINBOW.length] : this.color
  }

  launch() {
    const s = this.s
    const f = this.spec.flight
    const me = tankCenter(s.tank(s.owner))
    const foe = tankCenter(s.tank(s.enemy))
    if (this.spec.before.length) this.run(this.spec.before, { x: me.x, y: me.y, vx: this.dir, vy: 0, hit: s.owner, depth: 0, color: this.color })
    const fx = this.spec.effects
    const ctx = (x: number, y: number, hit: number): Ctx => {
      const d = dirOf(s.angle)
      return { x, y, vx: d.x * s.speed, vy: d.y * s.speed, hit, depth: 0, color: this.color }
    }
    switch (f.kind) {
      case 'self':
        s.sound(this.soundFor(fx))
        for (let i = 0; i < f.n; i++) s.after(i * Math.max(1, f.gap), () => {
          const c = tankCenter(s.tank(s.owner))
          this.run(fx, ctx(c.x, c.y, -1))
        })
        return
      case 'target':
        s.sound('zap')
        this.run(fx, ctx(foe.x, foe.y - 4, s.enemy))
        return
      case 'under': {
        s.sound('rumble')
        const y = Math.min(H - 4, foe.y + 120)
        this.payload({ ...f, kind: 'line', dig: 'straight', digTime: 120, digR: f.digR + 4 }, fx, foe.x, y, 0, -2.2, 0, this.color, true)
        return
      }
      case 'sky':
        s.sound('whistle')
        for (let i = 0; i < f.n; i++) s.after(1 + i * f.gap, () => {
          const x = clamp(foe.x + (i - (f.n - 1) / 2) * f.spread, 10, W - 10)
          this.payload({ ...f, kind: 'arc' }, fx, x, 8, 0, 5, 0, this.tint(i))
        })
        return
      case 'arc':
      case 'line':
        break
      default: {
        const never: never = f.kind
        throw new Error(never)
      }
    }
    // Beams and tracers fire straight from the barrel.
    if (fx.length && (fx[0].op === 'beam' || fx[0].op === 'trace')) {
      const m = s.muzzle()
      for (let i = 0; i < f.n; i++) s.after(i * f.gap, () => this.run(fx, ctx(m.x, m.y, -1)))
      return
    }
    s.sound(f.n > 6 && f.gap > 0 ? 'tommy' : this.soundFor(fx))
    for (let i = 0; i < f.n; i++) {
      const fire = () => {
        const k = f.n > 1 ? i - (f.n - 1) / 2 : 0
        const a = s.angle + k * f.spread + (f.jitter ? s.rng.range(-f.jitter, f.jitter) : 0)
        const mul = f.speed * (1 + k * f.range) * (f.jitter ? s.rng.range(0.94, 1.06) : 1)
        const m = s.muzzle(a)
        const d = dirOf(a)
        const v = f.kind === 'line' ? Math.max(s.speed, 6) * mul : s.speed * mul
        const off = f.line ? (k + (f.n - 1) / 2) * f.line * 0.5 : 0
        // A row formation stacks its shells above the barrel.
        const ox = off > 0 ? clamp(m.x - 0.4 * off * this.dir, 2, W - 2) : m.x
        const oy = m.y - off
        this.payload(f, fx, ox, oy, d.x * v, d.y * v, 0, this.tint(i))
        if (f.gap > 0 && i > 0 && i % 2 === 0) s.sound('tommy')
      }
      if (f.gap > 0 && i > 0) s.after(i * f.gap, fire)
      else fire()
    }
  }

  private soundFor(fx: Effect[]): SoundName {
    switch (fx[0]?.op) {
      case 'build':
        return 'dirt'
      case 'zap':
      case 'beam':
      case 'rays':
        return 'zap'
      case 'flow':
        return 'sizzle'
      case 'jump':
      case 'lift':
      case 'dash':
        return 'whistle'
      case 'cut':
      case 'roar':
        return 'rumble'
      case 'pellets':
        return 'hail'
      default:
        return 'cannon'
    }
  }

  private mark(e: Entity, shape: Flight['shape']) {
    if (shape !== 'orb') e.shape = shape
    return e
  }

  private payload(f: Flight, fx: Effect[], x: number, y: number, vx: number, vy: number, depth: number, color: string, digging = false, falling = false) {
    const s = this.s
    let bounces = f.bounce
    let mode: 'fly' | 'roll' | 'dig' | 'drop' = digging ? 'dig' : 'fly'
    let timer = 0
    let inside = 0
    let homing = 0
    const explode = (e: Entity, hit: number) => {
      e.dead = true
      this.run(fx, { x: e.x, y: e.y, vx: e.vx, vy: e.vy, hit, depth, color })
    }
    const fireNow = (list: Effect[], e: Entity) => {
      if (list.length) this.run(list, { x: e.x, y: e.y, vx: e.vx, vy: e.vy, hit: -1, depth: depth + 1, color })
    }
    const e = s.spawn(x, y, vx, vy, f.look, (e) => {
      if (f.every && e.age % f.every === 0) fireNow(f.trail, e)
      if (f.fuse && e.age >= f.fuse) return explode(e, -1)
      if ((mode === 'fly' || mode === 'drop') && e.age >= FLIGHT_LIMIT) return explode(e, -1)
      if (mode === 'fly' && (f.kind === 'line' || f.g < 0.6) && e.y < CEILING && e.vy < 0) {
        // Out of the sky for good; fizzled shots do not detonate off the map.
        e.dead = true
        return
      }
      if (f.prox && mode !== 'dig') {
        const t = s.nearTank(e, f.prox)
        if (t >= 0) {
          explode(e, t)
          // Proximity fuses discharge into the tank that set them off.
          const tc = tankCenter(s.tank(t))
          this.beam(e.x, e.y, tc.x, tc.y, 'laser', color, 2)
          const first = fx.find((x) => x.op === 'blast')
          if (first && first.op === 'blast' && first.r < s.distTo(t, e.x, e.y)) s.damage(t, first.d * 0.6)
          return
        }
      }
      if (mode === 'dig') {
        timer++
        const tgt = this.target(e, depth)
        if (f.dig === 'seek') {
          const c = tankCenter(s.tank(tgt))
          s.steer(e, c.x, c.y, 0.08)
        } else if (f.dig === 'arc') e.vy += 0.05
        s.tunnel(e, f.digR)
        if (timer % 12 === 0) s.sound('rumble')
        const hit = s.tankAt(e.x, e.y, e, f.digR)
        if (hit >= 0 || timer >= f.digTime || e.y > H - 3 || e.x < 2 || e.x > W - 2) explode(e, hit)
        return
      }
      if (mode === 'roll') {
        timer++
        if (f.roll === 'down') {
          const sl = s.slope(e.x, e.y)
          e.vx = clamp(e.vx * 0.97 + sl * 0.06, -4, 4)
          if (Math.abs(e.vx) < 0.3 && timer > 40) e.vx *= 0.9
        }
        const ok = s.roll(e, f.through ? 40 : 10)
        if (e.dead) return
        if (!ok) {
          if (f.through) s.terrain.carve(e.x + e.vx * 3, e.y, f.digR + 6)
          else e.vx = -e.vx * 0.6
        }
        if (f.through && timer % 3 === 0) s.terrain.carve(e.x + e.vx, e.y - 4, f.digR + 4, false)
        const hit = s.tankAt(e.x, e.y, e, 4)
        if (hit >= 0 || timer >= f.rollTime) explode(e, hit)
        return
      }
      if (f.kind !== 'line' && mode !== 'drop') s.gravity(e, f.g)
      if (f.drag) {
        e.vx *= 1 - f.drag
        e.vy *= 1 - f.drag
      }
      if (f.wobble) {
        const r = rotate(e.vx, e.vy, sinDeg(e.age * 9) * f.wobble)
        e.vx = r.x
        e.vy = r.y
      }
      if (f.home && e.age > 4 && homing < HOMING_LIMIT) {
        const i = this.target(e, depth)
        if (s.distTo(i, e.x, e.y) < f.home) {
          homing++
          const c = tankCenter(s.tank(i))
          const sp = len(e.vx, e.vy)
          if (sp < 2 && f.g >= 0.3 && f.kind !== 'line') {
            // Keep enough speed to close in instead of hovering.
            if (sp < 0.01) {
              e.vx = c.x >= e.x ? 1 : -1
              e.vy = 0
            }
            const k = Math.min(2, len(e.vx, e.vy) + 0.15) / len(e.vx, e.vy)
            e.vx *= k
            e.vy *= k
          }
          s.steer(e, c.x, c.y, 0.12)
          if (falling && e.vy < 4) {
            // Strikes from the sky keep falling even when they overshoot.
            e.vy = 4
          }
          if (f.kind !== 'line' && mode !== 'drop') e.vy -= 0.12 * f.g
        }
      }
      if (f.drop && mode === 'fly') {
        for (const i of [s.enemy, s.owner]) {
          if (i === s.owner && (!e.cleared || e.age < 25)) continue
          const t = s.tank(i)
          if (Math.abs(t.x - e.x) < 6 && e.y < t.y - 20) {
            mode = 'drop'
            e.vy = Math.max(6, len(e.vx, e.vy))
            e.vx = 0
            break
          }
        }
      }
      if (f.air && e.vy > 0 && s.ahead(e, f.air)) return explode(e, -1)
      if (f.apex && e.vy > 0.3 && e.age > 6) return explode(e, -1)
      if (f.wrap) {
        if (e.x + e.vx < 0) e.x += W - 2
        else if (e.x + e.vx >= W) e.x -= W - 2
      } else if (f.walls && (e.x + e.vx < 1 || e.x + e.vx > W - 2)) e.vx = -e.vx
      if (f.ghost || f.pierce) {
        const steps = clamp(Math.ceil(len(e.vx, e.vy) / 6) || 1, 1, 24)
        let hit = -1
        for (let k = 0; k < steps && hit < 0; k++) {
          e.x += e.vx / steps
          e.y += e.vy / steps
          hit = s.tankAt(e.x, e.y, e, f.ghost ? 6 : 2)
        }
        if (hit >= 0) return explode(e, hit)
        if (e.x < 0 || e.x >= W || e.y >= H - 2) {
          if (e.y >= H - 2 && e.x >= 0 && e.x < W) return explode(e, -1)
          e.dead = true
          return
        }
        if (f.pierce) {
          if (s.terrain.solid(e.x, e.y)) {
            inside++
            s.terrain.carve(e.x, e.y, f.digR, false)
            if (inside >= f.pierce) explode(e, -1)
          } else if (inside > 0) inside += 0.5
          if (inside >= f.pierce + 20) explode(e, -1)
        }
        return
      }
      const hit = s.fly(e)
      if (e.dead || hit === -1) return
      if (hit >= 0) return explode(e, hit)
      const mat = s.terrain.at(e.x, e.y)
      if (e.age >= BOUNCE_LIMIT || (bounces > 0 && f.bounce - bounces >= 4 && len(e.vx, e.vy) < 1.6 && !f.fuse)) bounces = 0
      if (mat === GLUE) {
        fireNow(f.onBounce, e)
        return explode(e, -1)
      }
      if (f.direct && bounces <= 0) {
        e.dead = true
        s.emit({ type: 'explode', x: e.x, y: e.y, r: 6, color, style: 'tiny' })
        return
      }
      if (bounces > 0) {
        bounces--
        fireNow(f.onBounce, e)
        s.bounce(e, mat === RUBBER ? 0.95 : f.spring)
        if (len(e.vx, e.vy) < 1.6) {
          e.vy = -2.5
          e.vx = (e.vx || this.dir) * 1.2
        }
        s.sound('bounce')
        return
      }
      if (mat === RUBBER && f.roll === 'none' && f.dig === 'none' && e.age < 400 && depth < 3) {
        s.bounce(e, 0.85)
        if (len(e.vx, e.vy) < 1.5) e.vy = -2
        s.sound('bounce')
        return
      }
      if (f.dig !== 'none') {
        mode = 'dig'
        const sp = Math.max(2.2, Math.min(4, len(e.vx, e.vy)))
        const l = len(e.vx, e.vy) || 1
        e.vx = (e.vx / l) * sp
        e.vy = (e.vy / l) * sp
        if (f.dig === 'down') {
          e.vx = 0
          e.vy = sp
        }
        e.look = 'worm'
        return
      }
      if (f.roll !== 'none') {
        mode = 'roll'
        const sgn = f.roll === 'back' ? -1 : 1
        const dirx = e.vx === 0 ? this.dir : e.vx > 0 ? 1 : -1
        e.vx = f.roll === 'down' ? e.vx * 0.4 : dirx * sgn * 2.4
        e.x = clamp(e.x, 2, W - 3)
        while (s.terrain.solid(e.x, e.y) && e.y > 0) e.y--
        return
      }
      explode(e, -1)
    }, f.size, color)
    if (depth > 0) e.cleared = s.distTo(s.owner, x, y) > 60
    return this.mark(e, f.shape)
  }

  private target(e: Entity, depth: number) {
    const s = this.s
    if (depth > 0 && s.distTo(s.owner, e.x, e.y) < s.distTo(s.enemy, e.x, e.y) && e.cleared) return s.owner
    return s.enemy
  }

  private blast(x: number, y: number, r: number, d: number, color: string, o: { carve?: boolean; kick?: number; style?: BlastStyle } = {}) {
    if (x < 0 || x >= W || y > H + r) return
    this.blasts++
    const st = o.style ?? (r <= 9 && this.style === 'fire' ? 'tiny' : this.style)
    this.s.explode(x, y, r, d, { carve: o.carve, kick: o.kick, style: st, color })
  }

  private run(list: Effect[], c: Ctx) {
    if (c.depth > 4) return
    let delay = 0
    for (const fx of list) {
      if (fx.op === 'wait') {
        delay += fx.t
        continue
      }
      if (delay === 0) this.effect(fx, c)
      else this.s.after(delay, () => this.effect(fx, c))
    }
  }

  private firing(x: number, y: number) {
    return this.s.tick < 12 && this.s.distTo(this.s.owner, x, y) < 80
  }

  private near(x: number, y: number, r: number): number[] {
    const out: number[] = []
    for (let i = 0; i < 2; i++) if (this.s.distTo(i, x, y) < r) out.push(i)
    return out
  }

  private beam(x0: number, y0: number, x1: number, y1: number, style: 'zap' | 'laser', color: string, width = 3) {
    this.s.emit({ type: 'beam', x0, y0, x1, y1, color, style, width })
  }

  private effect(fx: Effect, c: Ctx) {
    const s = this.s
    const T = s.terrain
    const { x, y } = c
    const col = c.color
    switch (fx.op) {
      case 'blast':
        if (fx.d === 0 && fx.carve) {
          T.carve(x, y, fx.r)
          if (this.blasts++ % 2 === 0 || fx.r > 20) s.emit({ type: 'explode', x, y, r: fx.r, color: col, style: 'dirt' })
          return
        }
        this.blast(x, y, fx.r, fx.d, col, { carve: fx.carve, kick: fx.kick, style: fx.style })
        return
      case 'chain': {
        const d0 = c.vx >= 0 ? 1 : -1
        for (let i = 0; i < fx.n; i++) {
          const go = () => {
            let px = x
            let py = y
            const cc = this.tint(i)
            const pat0 = fx.pat
            switch (pat0) {
              case 'ring': {
                const v = dirOf((i * 360) / fx.n)
                px += v.x * fx.step
                py += v.y * fx.step
                break
              }
              case 'spiral': {
                const v = dirOf(i * 40)
                px += v.x * fx.step * (i + 1) * 0.35
                py += v.y * fx.step * (i + 1) * 0.35
                break
              }
              case 'down': py += (i + 1) * fx.step; break
              case 'up': py -= (i + 1) * fx.step; break
              case 'column': py += (i % 2 ? 1 : -1) * Math.ceil((i + 1) / 2) * fx.step; break
              case 'line': {
                px = clamp(x + d0 * (i + 1) * fx.step, 2, W - 2)
                py = T.floorBelow(px, y - 60)
                break
              }
              case 'wave': {
                const k = Math.floor(i / 2) + 1
                px = clamp(x + (i % 2 ? 1 : -1) * k * fx.step, 2, W - 2)
                py = T.floorBelow(px, y - 80)
                break
              }
              case 'cross': {
                const v = dirOf((i % 4) * 90 + 45)
                const k = Math.floor(i / 4) + 1
                px += v.x * fx.step * k
                py += v.y * fx.step * k
                break
              }
              case 'scatter':
                px += s.rng.range(-fx.step, fx.step)
                py += s.rng.range(-fx.step, fx.step)
                break
              default: {
                const never: never = pat0
                throw new Error(never)
              }
            }
            this.blast(px, Math.min(py, H - 2), fx.r, fx.d, cc)
          }
          s.after(1 + i * fx.gap, go)
        }
        return
      }
      case 'burst': {
        const p = sub(fx.sub)
        for (let i = 0; i < fx.n; i++) {
          const go = () => {
            const k = fx.n > 1 ? i / (fx.n - 1) - 0.5 : 0
            let ox = x
            let oy = y - 6
            let v = { x: 0, y: 0 }
            const sp = fx.spd * s.rng.range(0.85, 1.1)
            const pat0 = fx.pat
            switch (pat0) {
              case 'up': {
                const d = dirOf(90 + k * 110 + s.rng.range(-8, 8))
                v = { x: d.x * sp, y: d.y * sp }
                break
              }
              case 'fountain': {
                const d = dirOf(90 + s.rng.range(-30, 30))
                v = { x: d.x * sp, y: d.y * sp }
                break
              }
              case 'radial': {
                const d = dirOf((i * 360) / fx.n + 11)
                v = { x: d.x * sp, y: d.y * sp }
                break
              }
              case 'down': {
                const d = dirOf(270 + k * 120)
                v = { x: d.x * sp, y: d.y * sp }
                break
              }
              case 'rain':
                ox = clamp(x + k * 160 + s.rng.range(-10, 10), 4, W - 4)
                v = { x: k * 1.5, y: sp }
                break
              case 'sky':
                ox = clamp(x + k * 180 + s.rng.range(-12, 12), 4, W - 4)
                oy = 10
                v = { x: s.rng.range(-0.6, 0.6), y: sp }
                break
              case 'forward': {
                const d = dirOf((c.vx >= 0 ? 1 : -1) > 0 ? 45 + k * 50 : 135 + k * 50)
                v = { x: d.x * sp, y: d.y * sp }
                break
              }
              case 'aim': {
                const l = len(c.vx, c.vy) || 1
                const r = rotate(c.vx / l, c.vy / l, k * 14)
                v = { x: r.x * sp, y: r.y * sp }
                oy = y
                break
              }
              case 'seek': {
                const i2 = c.mine || this.firing(x, y) ? s.enemy : s.closest(x, y)
                const tc = tankCenter(s.tank(s.distTo(i2, x, y) < 300 ? i2 : s.enemy))
                const l = len(tc.x - x, tc.y - y) || 1
                // Leave on an upward angle so nearby ground does not catch the launch.
                const up = c.mine ? (tc.x >= x ? 55 : 125) : -1
                const r = up >= 0 ? dirOf(up + k * 20) : rotate((tc.x - x) / l, (tc.y - y) / l, k * 70)
                v = { x: r.x * sp, y: r.y * sp }
                oy = y - 8
                break
              }
              default: {
                const never: never = pat0
                throw new Error(never)
              }
            }
            if (T.solid(ox, oy) && p.flight.dig === 'none' && !p.flight.ghost && !p.flight.pierce) {
              // Pop children out of the crater floor.
              let n = 0
              while (T.solid(ox, oy) && oy > 0 && n++ < 40) oy--
            }
            const digging = p.flight.dig !== 'none' && fx.pat === 'radial' && T.solid(ox + v.x * 6, oy + v.y * 6)
            this.payload(p.flight, p.effects, clamp(ox, 1, W - 2), oy, v.x, v.y, c.depth + 1, this.tint(i + 1), digging)
          }
          if (fx.gap) s.after(1 + i * fx.gap, go)
          else go()
        }
        return
      }
      case 'pellets': {
        const look = fx.kind === 'fire' ? 'fire' : fx.kind === 'snow' || fx.kind === 'glass' ? 'ice' : fx.kind === 'rock' ? 'dirt' : 'spark'
        const shape = fx.kind === 'gold' ? 'coin' : fx.kind === 'glass' ? 'crystal' : fx.kind === 'rock' ? 'rock' : fx.kind === 'bubble' ? 'bubble' : fx.kind === 'snow' ? 'ball' : 'star'
        for (let i = 0; i < fx.n; i++) {
          const cc = fx.kind === 'candy' ? RAINBOW[i % 7] : fx.kind === 'gold' ? '#ffc83d' : fx.kind === 'snow' ? '#eef8ff' : fx.kind === 'fire' ? '#ff8a3d' : col
          const e = s.spawn(x, y - 8, s.rng.range(-2.6, 2.6), s.rng.range(-5, -1.5), look, (e) => {
            if (e.age > fx.life) {
              e.dead = true
              return
            }
            e.vy = Math.min(e.vy + (fx.kind === 'bubble' ? 0.03 : 0.1), fx.kind === 'snow' ? 2.5 : 8)
            e.vx += s.state.wind * 0.004
            if (fx.kind === 'fire' && e.age % 6 === 0) T.carve(e.x, e.y + 2, 2, true)
            const hit = s.fly(e)
            if (e.dead) return
            if (hit >= 0) {
              s.damage(hit, fx.d)
              e.dead = true
            } else if (hit === -2) {
              if (fx.kind === 'rock') T.fill(e.x, e.y, 3)
              if (fx.kind === 'snow' || fx.kind === 'rock') {
                e.dead = true
                return
              }
              s.bounce(e, 0.55)
              e.vx *= 0.95
            }
          }, 2.2, cc)
          e.cleared = true
          e.shape = shape
        }
        return
      }
      case 'flow': {
        const looks = { fire: '#ff7a2a', lava: '#ff4d1a', water: '#4fb8ff', acid: '#8dff3a', goo: '#b6ff5a', mud: '#8a5a32', paint: col, oil: '#3a3430' } as const
        const solidify = fx.kind === 'mud' || fx.kind === 'goo'
        const coat = fx.coat ? MATS[fx.coat] : 0
        const burn = [0, 0]
        if (fx.kind === 'fire' || fx.kind === 'lava' || fx.kind === 'acid') s.sound('sizzle')
        for (let i = 0; i < fx.n; i++) {
          const cc = fx.kind === 'paint' ? RAINBOW[i % 7] : looks[fx.kind]
          let grounded = false
          const e = s.spawn(x, y - 6, s.rng.range(-fx.force, fx.force), s.rng.range(-fx.force * 1.6, -0.5), fx.kind === 'fire' || fx.kind === 'lava' ? 'fire' : 'ice', (e) => {
            if (e.age > fx.life) {
              e.dead = true
              if (solidify) T.fill(e.x, e.y, 5, coat || (fx.kind === 'goo' ? GLUE : DIRT))
              return
            }
            if (!grounded) {
              e.vy += 0.14
              const hit = s.fly(e)
              if (e.dead) return
              if (hit >= 0) {
                s.damage(hit, fx.d)
                e.dead = true
                return
              }
              if (hit === -2) {
                grounded = true
                while (T.solid(e.x, e.y) && e.y > 0) e.y--
                e.vx *= 0.6
              }
              return
            }
            const sl = s.slope(e.x, e.y)
            e.vx = clamp(e.vx * 0.96 + sl * 0.07 + s.rng.range(-0.15, 0.15), -3.5, 3.5)
            if (fx.kind === 'water') e.vx *= 1.03
            if (!s.roll(e, 6) && !e.dead) e.vx = -e.vx * 0.5
            if (e.dead) return
            if (e.age % 5 === 0) {
              if (fx.kind === 'lava' || fx.kind === 'acid') T.carve(e.x, e.y + 1, fx.kind === 'acid' ? 4 : 3, fx.kind === 'lava')
              if (fx.kind === 'water') T.carve(e.x, e.y + 1, 1.6, false)
              if (coat && !solidify) T.coat(e.x, e.y + 2, 5, coat)
              for (const t of this.near(e.x, e.y, 14)) {
                burn[t] += fx.d * 0.15
                if (burn[t] >= 1) {
                  s.damage(t, Math.floor(burn[t]))
                  burn[t] -= Math.floor(burn[t])
                }
                if (fx.kind === 'water') s.tank(t).vx = clamp(s.tank(t).vx + e.vx * 0.5, -6, 6)
                if (fx.kind === 'water') s.tank(t).vy = Math.min(s.tank(t).vy, -0.4)
              }
            }
          }, 3, cc)
          e.cleared = s.distTo(s.owner, x, y) > 60
          if (e.look !== 'fire') e.shape = 'bead'
        }
        return
      }
      case 'build':
        this.build(fx, c)
        return
      case 'cut':
        this.cut(fx, c)
        return
      case 'zap': {
        for (let i = 0; i < fx.n; i++) s.after(1 + i * 7, () => {
          const t = c.mine ? s.enemy : s.closest(x, y)
          const idx = s.distTo(t, x, y) < fx.r ? t : -1
          if (idx < 0) {
            const d = dirOf(s.rng.range(0, 180))
            this.beam(x, y, x + d.x * fx.r * 0.6, y + d.y * fx.r * 0.6, fx.style, col)
            return
          }
          const tc = tankCenter(s.tank(idx))
          this.beam(x, y - 4, tc.x, tc.y, fx.style, this.tint(i))
          s.sound('zap')
          const f = 1 - (s.distTo(idx, x, y) / fx.r) * 0.5
          s.damage(idx, fx.d * f)
          this.blast(tc.x, tc.y, 14, 0, col, { style: fx.style === 'zap' ? 'electric' : 'plasma', carve: false })
        })
        return
      }
      case 'beam': {
        for (let i = 0; i < fx.n; i++) s.after(i * 6, () => {
          const a = s.angle + (i - (fx.n - 1) / 2) * fx.spread
          const m = s.muzzle(a)
          const d = dirOf(a)
          let ex = m.x
          let ey = m.y
          let hit = -1
          for (let k = 0; k < 1400; k += 3) {
            const nx = m.x + d.x * k
            const ny = m.y + d.y * k
            if (nx < 0 || nx >= W || ny >= H || ny < -200) break
            ex = nx
            ey = ny
            if (fx.r > 0 && k % 6 === 0 && T.solid(nx, ny)) T.carve(nx, ny, fx.r)
            if (!fx.pierce && T.solid(nx + d.x * (fx.r + 3), ny + d.y * (fx.r + 3)) && k > 6) {
              if (fx.r <= 12) break
            }
            if (s.distTo(s.enemy, nx, ny) < 12 + fx.r * 0.5) {
              hit = s.enemy
              if (!fx.pierce) break
            }
          }
          if (fx.pierce && hit >= 0) {
            const tc = tankCenter(s.tank(hit))
            ex = tc.x
            ey = tc.y
          }
          s.sound('zap')
          this.beam(m.x, m.y, ex, ey, fx.style, this.tint(i), Math.max(3, fx.r))
          if (hit >= 0) {
            s.damage(hit, fx.d)
            if (fx.push) {
              const t = s.tank(hit)
              t.vx = clamp(d.x * fx.push, -9, 9)
              t.vy = -Math.min(8, fx.push * 0.6)
            }
            this.blast(ex, ey, Math.max(12, fx.r), 0, col, { style: 'plasma', carve: fx.r > 0 })
          } else if (fx.r > 0) this.blast(ex, ey, fx.r * 1.5, fx.d * 0.4, col, { style: 'plasma' })
        })
        return
      }
      case 'shove':
        for (const i of this.near(x, y, fx.r)) {
          const t = s.tank(i)
          const k = (fx.f * Math.max(30, s.state.options.kick)) / 100
          const away = t.x >= x ? 1 : -1
          const toMe = s.tank(s.owner).x >= t.x ? 1 : -1
          const mode0 = fx.mode
          switch (mode0) {
            case 'push': t.vx = away * k; t.vy = -k * 0.7; break
            case 'up': t.vx = away * k * 0.2; t.vy = -k * 1.4; break
            case 'pull': t.vx = -away * k * 0.8; t.vy = -k * 0.6; break
            case 'toward': t.vx = toMe * k; t.vy = -k * 0.8; break
            case 'down': t.vx = 0; t.vy = k; break
            case 'random': t.vx = s.rng.range(-k, k); t.vy = -k; break
            case 'toss': t.vx = (c.vx >= 0 ? 1 : -1) * k; t.vy = -k; break
            default: {
              const never: never = mode0
              throw new Error(never)
            }
          }
          t.vx = clamp(t.vx, -12, 12)
          t.vy = clamp(t.vy, -12, 12)
          if (fx.d) s.damage(i, fx.d)
        }
        s.emit({ type: 'field', x, y, r: fx.r, life: 26, kind: 'nova', color: col })
        return
      case 'pull': {
        this.anchor(x, y, fx.life, 'ring', 8, col, (e) => {
          for (const i of this.near(x, y, fx.r)) {
            const t = s.tank(i)
            const tc = tankCenter(t)
            t.vx = clamp((x - tc.x) * 0.04, -4, 4)
            t.vy = clamp((y - tc.y) * 0.04 - 0.2, -4, 4)
            if (e.age % 8 === 0 && s.distTo(i, x, y) < fx.r * 0.5) s.damage(i, fx.d)
          }
          if (e.age % 10 === 0) T.carve(x, y, Math.min(30, 6 + e.age * 0.25), false)
        })
        s.emit({ type: 'field', x, y, r: fx.r, life: fx.life, kind: 'vortex', color: col })
        return
      }
      case 'cloud': {
        const e = this.anchor(x, y - 8, fx.life, 'fog', fx.r, col, (e) => {
          e.x = clamp(e.x + s.state.wind * fx.drift * 0.3 + (c.vx >= 0 ? 1 : -1) * fx.drift, 2, W - 3)
          e.y += sinDeg(e.age * 5) * 0.3
          if (e.age % 8 === 0) for (const i of this.near(e.x, e.y, fx.r + 8)) s.damage(i, fx.d)
        })
        e.vx = 0
        return
      }
      case 'turret': {
        const base = tankCenter(s.tank(s.owner))
        const isSelf = this.spec.flight.kind === 'self' && c.depth === 0
        const ax = isSelf ? base.x : x
        const ay = Math.max(10, (isSelf ? base.y : y) - fx.hover)
        const shape = fx.kind === 'flame' || fx.kind === 'spray' ? 'turret' : fx.hover > 30 ? 'saucer' : 'turret'
        const total = fx.n * fx.gap + 10
        let fired = 0
        this.anchor(ax, ay, total, shape, 6, col, (e) => {
          e.y = ay + sinDeg(e.age * 8) * 2
          if (e.age % fx.gap !== 0 || fired >= fx.n) return
          fired++
          const cc = this.tint(fired)
          const tgt = isSelf ? s.enemy : s.closest(ax, ay)
          const tc = tankCenter(s.tank(tgt))
          const inRange = s.distTo(tgt, ax, ay) < fx.r
          const tx = inRange ? tc.x + s.rng.range(-14, 14) : ax + s.rng.range(-120, 120)
          const ty = inRange ? tc.y + s.rng.range(-8, 8) : ay + 60
          const kind0 = fx.kind
          switch (kind0) {
            case 'laser': {
              s.sound('zap')
              const hh = inRange ? Math.round(fx.d) : 0
              this.beam(ax, e.y, tx, ty + 6, 'laser', cc, 2)
              T.carve(tx, ty + 10, 6)
              if (hh && Math.abs(tx - tc.x) < 10) s.damage(tgt, hh)
              this.blast(tx, ty + 10, 7, 0, cc, { carve: false, style: 'plasma' })
              break
            }
            case 'missile':
            case 'bolt': {
              const l = len(tx - ax, ty - e.y) || 1
              const sp = fx.kind === 'bolt' ? 9 : 5
              const p = fx.kind === 'missile' ? sub(`line look=missile home=120 fuse=120|b(${10 + fx.d * 0.6},${fx.d},0.6)`) : sub(`line look=bullet size=2 fuse=140|b(7,${fx.d},0.4)`)
              const pe = this.payload(p.flight, p.effects, ax, e.y, ((tx - ax) / l) * sp, ((ty - e.y) / l) * sp, c.depth + 1, cc)
              if (isSelf) pe.cleared = false
              break
            }
            case 'bomb': {
              const p = sub(`ball|b(16,${fx.d})`)
              const dx = tx - ax
              const tt = 45
              this.payload(p.flight, p.effects, ax, e.y, dx / tt, (ty - e.y - 0.06 * tt * tt) / tt, c.depth + 1, cc)
              break
            }
            case 'flame': {
              const d = dirOf(isSelf ? s.angle : 90 + sinDeg(fired * 30) * 70)
              this.effect({ op: 'flow', kind: 'fire', n: 3, d: fx.d, life: 70, force: 1.2 }, { ...c, x: ax + d.x * fired * 6, y: e.y + d.y * fired * 6 })
              break
            }
            case 'spray': {
              const p = sub(`bead|b(9,${fx.d},0.3)`)
              const d = dirOf(90 + sinDeg(fired * 23) * 65)
              this.payload(p.flight, p.effects, ax, e.y, d.x * 4.5, d.y * 4.5, c.depth + 1, cc)
              break
            }
            default: {
              const never: never = kind0
              throw new Error(never)
            }
          }
        })
        return
      }
      case 'swarm': {
        for (let i = 0; i < fx.n; i++) {
          const d = dirOf((i * 360) / fx.n)
          const e = s.spawn(x, y - 10, d.x * 3, d.y * 3 - 1, 'spark', (e) => {
            if (e.age > fx.life) {
              e.dead = true
              this.blast(e.x, e.y, 8, fx.d, e.color)
              return
            }
            const tgt = s.closest(e.x, e.y)
            const tc = tankCenter(s.tank(tgt))
            if (s.distTo(tgt, e.x, e.y) < 220 && e.age > 10) s.steer(e, tc.x, tc.y, 0.09)
            else {
              const r = rotate(e.vx, e.vy, 3)
              e.vx = r.x
              e.vy = r.y
              s.steer(e, x, y - 40, 0.04)
            }
            if (fx.ghost) {
              e.x += e.vx
              e.y += e.vy
              const hit = s.tankAt(e.x, e.y, e, 3)
              if (hit >= 0) {
                e.dead = true
                this.blast(e.x, e.y, 10, fx.d, e.color)
              }
            } else {
              const hit = s.fly(e)
              if (hit >= 0) {
                e.dead = true
                this.blast(e.x, e.y, 10, fx.d, e.color)
              } else if (hit === -2) s.bounce(e, 1)
            }
          }, 2.4, this.tint(i))
          e.cleared = s.distTo(s.owner, x, y) > 30
          e.shape = fx.ghost ? 'ghost' : 'orb'
        }
        return
      }
      case 'strike': {
        for (let i = 0; i < fx.n; i++) s.after(1 + i * 8, () => {
          const px = clamp(x + (fx.n === 1 ? 0 : s.rng.range(-fx.width, fx.width)), 4, W - 4)
          const py = T.surface(px)
          const cc = this.tint(i)
          if (fx.kind === 'lightning' || fx.kind === 'laser') {
            this.beam(fx.kind === 'laser' ? x : px + s.rng.range(-30, 30), fx.kind === 'laser' ? Math.max(20, y - 160) : -20, px, py, fx.kind === 'laser' ? 'laser' : 'zap', cc, 4)
            s.sound('zap')
            this.blast(px, py, fx.r, fx.d, cc, { style: fx.kind === 'laser' ? 'plasma' : 'electric' })
          } else {
            const p = fx.kind === 'meteor' ? sub(`line rock size=${Math.max(4, Math.min(12, fx.r / 4))} fuse=100|b(${fx.r},${fx.d})`) : sub(`line look=missile home=80 fuse=100|b(${fx.r},${fx.d})`)
            const sx = clamp(px - 80 * this.dir, 2, W - 3)
            const l = len(px - sx, py - 6) || 1
            this.payload(p.flight, p.effects, sx, 6, ((px - sx) / l) * 9, (Math.max(20, py - 6) / l) * 9, c.depth + 1, cc, false, true)
          }
        })
        return
      }
      case 'orbit': {
        for (let i = 0; i < fx.n; i++) {
          const cc = this.tint(i)
          const e = s.spawn(x, y - 20, 0, 0, 'spark', (e) => {
            const d = dirOf((i * 360) / fx.n + e.age * 6)
            const rr = fx.r * (0.4 + (e.age / fx.life))
            const nx = x + d.x * rr
            const ny = y - 15 + d.y * rr
            e.vx = nx - e.x
            e.vy = ny - e.y
            e.x = clamp(nx, 1, W - 2)
            e.y = Math.min(ny, H - 3)
            if (e.age % 4 === 0) T.carve(e.x, e.y, 5, false)
            if (e.age % 6 === 0) for (const t of this.near(e.x, e.y, 16)) s.damage(t, fx.d)
            if (e.age >= fx.life) {
              e.dead = true
              this.blast(e.x, e.y, 12, fx.d * 2, cc)
            }
          }, 3.2, cc)
          e.shape = 'star'
        }
        return
      }
      case 'jump': {
        const t = s.tank(s.owner)
        const d = dirOf(s.angle)
        const sp = (s.speed * 0.9 + 1.5) * fx.f
        const go = () => {
          t.vx = clamp((fx.back ? -1 : 1) * d.x * sp, -12, 12)
          t.vy = clamp(Math.min(-2, d.y * sp) * (d.y > 0 ? -1 : 1), -12, -2)
          if (d.y > 0) t.vy = -3
          s.emit({ type: 'field', x: t.x, y: t.y, r: 24, life: 20, kind: 'nova', color: col })
        }
        go()
        for (let i = 1; i < fx.hop; i++) s.after(i * 40, go)
        return
      }
      case 'dash': {
        const t = s.tank(s.owner)
        const dirx = this.dir
        const steps = Math.round(fx.f)
        const e = s.spawn(t.x, t.y, 0, 0, 'roller', (e) => {
          for (let k = 0; k < 4; k++) t.x = clamp(t.x + dirx, TANK_HALF + 2, W - TANK_HALF - 2)
          T.carve(t.x + dirx * 8, t.y - 10, 18, false)
          t.y = Math.min(t.y, groundAt(T, t.x, t.y))
          if (t.y > groundAt(T, t.x, t.y)) t.y = groundAt(T, t.x, t.y)
          e.x = t.x
          e.y = t.y - 8
          if (s.distTo(s.enemy, t.x, t.y - 8) < 28) {
            s.damage(s.enemy, fx.d)
            const o = s.tank(s.enemy)
            o.vx = dirx * 6
            o.vy = -5
            e.dead = true
          }
          if (e.age * 4 >= steps || t.x <= TANK_HALF + 2 || t.x >= W - TANK_HALF - 2) e.dead = true
        }, 4)
        e.hidden = true
        s.emit({ type: 'dirt', x: t.x, y: t.y, r: 30 })
        return
      }
      case 'lift': {
        const who = fx.who === 'me' ? [s.owner] : fx.who === 'foe' ? [s.enemy] : [s.owner, s.enemy]
        for (const i of who) {
          const t = s.tank(i)
          const start = t.y
          const h = fx.h * (0.5 + s.speed / 14)
          const e = s.spawn(t.x, t.y, 0, 0, 'dirt', (e) => {
            const k = Math.min(1, e.age / 40)
            const top = Math.max(60, start - h * k)
            T.fillRect(t.x - 20, top, t.x + 20, start + 4, fx.who === 'me' ? METAL : DIRT)
            t.y = top
            t.vx = 0
            t.vy = 0
            e.y = top - 20
            if (k >= 1) e.dead = true
          })
          e.hidden = true
          s.emit({ type: 'dirt', x: t.x, y: t.y, r: 24 })
        }
        return
      }
      case 'sink':
        for (const i of this.near(x, y, 60)) {
          const t = s.tank(i)
          T.clearRect(t.x - 18, t.y - TANK_HEIGHT - 4, t.x + 18, Math.min(H - 4, t.y + fx.depth))
        }
        return
      case 'stick':
        for (const i of this.near(x, y, 60)) {
          const t = s.tank(i)
          T.coat(t.x, t.y + 4, 30, GLUE)
          T.fill(t.x - 16, t.y - 2, 8, GLUE)
          T.fill(t.x + 16, t.y - 2, 8, GLUE)
        }
        return
      case 'roar':
        s.sound('rumble')
        s.emit({ type: 'field', x, y, r: 200, life: 80, kind: 'quake', color: col })
        for (let i = 0; i < fx.n; i++) s.after(i * 8, () => {
          for (let k = 0; k < 2; k++) {
            const t = s.tank(k)
            if (Math.abs(t.x - x) > 320) continue
            t.vy = -s.rng.range(1.5, 3.5)
            t.vx = s.rng.range(-2, 2)
            s.damage(k, 4)
          }
          const px = clamp(x + s.rng.range(-160, 160), 5, W - 5)
          T.carve(px, T.surface(px), 10, false)
          s.emit({ type: 'dirt', x: px, y: T.surface(px), r: 14 })
        })
        return
      case 'wait':
        return
      case 'field': {
        s.emit({ type: 'field', x, y, r: fx.r, life: fx.life, kind: fx.mode, color: col })
        let dirx = c.vx >= 0 ? 1 : -1
        const shape = fx.mode === 'grind' ? 'saw' : 'vortex'
        const e = this.anchor(x, y - 10, fx.life, shape, Math.min(20, fx.r * 0.4), col, (e) => {
          if (fx.mode === 'tornado' || fx.mode === 'wave') {
            e.x += dirx * (fx.mode === 'wave' ? 3 : 1.4)
            if (e.x < 20 || e.x > W - 20) dirx = -dirx
            e.y = T.surface(e.x) - 6
          } else if (fx.mode === 'grind') {
            e.x = clamp(e.x + dirx * 1.6, 2, W - 3)
            e.y += 0.25
          }
          if (e.age % 3 === 0) {
            if (fx.mode === 'grind') T.carve(e.x, e.y, fx.r * 0.4)
            if (fx.mode === 'wave') T.carve(e.x, e.y + 8, fx.r * 0.3, false)
            if (fx.mode === 'vortex') {
              const d = dirOf(e.age * 13)
              T.carve(e.x + d.x * fx.r * 0.5, e.y + d.y * fx.r * 0.5, 8)
            }
          }
          if (e.age % 6 === 0) for (const i of this.near(e.x, e.y, fx.r + 10)) {
            const t = s.tank(i)
            s.damage(i, fx.d)
            t.vx = fx.mode === 'tornado' ? sinDeg(e.age * 20) * 5 : dirx * 4
            t.vy = fx.mode === 'grind' ? -3 : -5
          }
          if (e.age % 20 === 0 && fx.mode !== 'vortex' && e.age > 0) s.emit({ type: 'field', x: e.x, y: e.y, r: fx.r, life: 24, kind: fx.mode, color: col })
        })
        e.vy = 0
        return
      }
      case 'trace': {
        s.sound('tommy')
        for (let i = 0; i < fx.n; i++) {
          const offset = Math.round((i - (fx.n - 1) / 2) * 2)
          s.shell('tracer', (e) => {
            if (!fx.line) s.gravity(e)
            const hit = s.fly(e)
            if (fx.line && e.y < CEILING && e.vy < 0) e.dead = true
            if (hit === -1 && !e.dead) return
            e.dead = true
            const hint = { x: clamp(Math.round(e.x), 8, W - 8), y: clamp(Math.round(e.y), 8, H - 8), offset }
            s.tank(s.owner).hints.push(hint)
            s.emit({ type: 'tracer', ...hint })
          }, offset, 1, 2)
        }
        return
      }
      case 'chaos': {
        const menu = [
          'b(45,40)',
          'chain(spiral,12,14,8,18,3)',
          'burst(up,8,4,0,{b=2|b(12,10)})',
          'flow(lava,16,4,140)',
          'strike(lightning,6,16,14,90)',
          'swarm(10,6,110)',
          'pel(40,3,160,candy)',
          'orbit(6,50,5,100)',
          'shove(random,120,8,15)',
          'rays(10,10,140,6)',
          'cut(spiral,60,0)',
          'build(forest,60,90,leaf)',
        ]
        for (let i = 0; i < fx.n; i++) {
          const p = sub(s.rng.pick(menu))
          s.after(i * 25, () => this.run(p.effects, { ...c, depth: c.depth + 1, color: RAINBOW[s.rng.int(7)] }))
        }
        return
      }
      case 'onHit':
        if (c.hit >= 0) this.run(fx.fx, c)
        return
      case 'my': {
        const m = tankCenter(s.tank(s.owner))
        this.run(fx.fx, { ...c, x: m.x, y: m.y, hit: -1, mine: true })
        return
      }
      case 'foe': {
        const m = tankCenter(s.tank(s.enemy))
        this.run(fx.fx, { ...c, x: m.x, y: m.y, hit: s.enemy })
        return
      }
      case 'repeat':
        for (let i = 0; i < fx.n; i++) s.after(i * fx.gap, () => this.run(fx.fx, { ...c, color: this.tint(i) }))
        return
      case 'rays': {
        s.sound('zap')
        for (let i = 0; i < fx.n; i++) {
          const d = dirOf((i * 360) / fx.n + 7)
          let ex = x
          let ey = y
          for (let k = 0; k <= fx.len; k += 4) {
            ex = x + d.x * k
            ey = y + d.y * k
            if (fx.r > 0) T.carve(ex, ey, fx.r)
            for (let t = 0; t < 2; t++) if (k > 0 && s.distTo(t, ex, ey) < 12 + fx.r * 0.5 && (k === 4 || s.distTo(t, ex - d.x * 4, ey - d.y * 4) >= 12 + fx.r * 0.5)) s.damage(t, fx.d)
          }
          this.beam(x, y, ex, ey, 'laser', this.tint(i), Math.max(2, fx.r * 0.6))
        }
        return
      }
      case 'hammer': {
        for (let i = 0; i < fx.n; i++) s.after(i * 14, () => {
          const gy = T.floorBelow(x, y - 30)
          this.blast(x, gy, fx.r, fx.d, col, { kick: 1.4 })
          s.sound('rumble')
        })
        this.anchor(x, y - 30, fx.n * 14 + 4, 'hammer', 9, col, (e) => {
          e.y = y - 30 + Math.abs(sinDeg((e.age % 14) * 12.8)) * 26
        })
        return
      }
      case 'exchange': {
        const a = s.tank(0)
        const b = s.tank(1)
        ;[a.x, b.x] = [b.x, a.x]
        ;[a.y, b.y] = [b.y, a.y]
        return
      }
      case 'tether': {
        const i = c.hit >= 0 ? c.hit : s.closest(x, y)
        if (s.distTo(i, x, y) > 80) return
        for (let k = 0; k < fx.n; k++) s.after(4 + k * 22, () => {
          const t = s.tank(i)
          t.vy = -8
          t.vx = (k % 2 ? 1 : -1) * 2.5
          s.damage(i, fx.d)
          const tc = tankCenter(t)
          this.beam(x, y, tc.x, tc.y, 'laser', col, 2)
          s.sound('bounce')
        })
        return
      }
      case 'safe': {
        s.explosions++
        const dd = s.distTo(s.enemy, x, y)
        if (dd < fx.r) {
          const f = 1 - dd / fx.r
          s.damage(s.enemy, fx.d * Math.max(0.35, f))
          s.kick(s.enemy, x, y, 3 + fx.r * 0.06 * f)
        }
        s.emit({ type: 'explode', x, y, r: fx.r, color: col, style: this.style === 'fire' ? 'fire' : this.style })
        return
      }
      case 'leap': {
        const t = s.tank(s.owner)
        const o = s.tank(s.enemy)
        const back = Math.abs(x - o.x) < 30 ? -Math.sign(o.x - t.x || 1) * 30 : 0
        const tx = clamp(x + back, TANK_HALF + 2, W - TANK_HALF - 2)
        const sx = t.x
        const sy = t.y
        const e = s.spawn(sx, sy, 0, 0, 'missile', (e) => {
          const k = Math.min(1, e.age / (50 * fx.f))
          t.x = sx + (tx - sx) * k
          const ty = T.floorBelow(tx, y - 10)
          const h = 80 + Math.abs(tx - sx) * 0.25
          t.y = Math.max(20, sy + (ty - sy) * k - sinDeg(k * 180) * h)
          t.vx = 0
          t.vy = 0
          T.carve(t.x, t.y - 10, 14, false)
          e.x = t.x
          e.y = t.y - 8
          if (k >= 1) {
            t.y = groundAt(T, t.x, t.y)
            e.dead = true
          }
        })
        e.hidden = true
        s.sound('whistle')
        return
      }
      case 'rain': {
        for (let i = 0; i < fx.n; i++) s.after(i * 2, () => {
          const px = clamp(x + s.rng.range(-fx.width, fx.width), 4, W - 4)
          const colr = fx.kind === 'water' ? '#4fb8ff' : fx.kind === 'acid' ? '#8dff3a' : fx.kind === 'fire' ? '#ff8a3d' : '#eef8ff'
          const e = s.spawn(px, Math.max(8, y - 200), s.state.wind * 0.1, 6, fx.kind === 'fire' ? 'fire' : 'ice', (e) => {
            e.vy = Math.min(9, e.vy + 0.12)
            const h = s.fly(e)
            if (e.dead || h === -1) return
            e.dead = true
            if (h >= 0) s.damage(h, fx.d * 2)
            else for (const t of this.near(e.x, e.y, 16)) s.damage(t, fx.d)
            if (fx.kind === 'acid') T.carve(e.x, e.y, 5, false)
            if (fx.kind === 'fire') T.carve(e.x, e.y, 3, true)
            if (fx.kind === 'snow' && this.near(e.x, e.y, 18).length === 0) T.fill(e.x, e.y - 1, 2.5, ICE)
            if (i % 4 === 0) s.emit({ type: 'explode', x: e.x, y: e.y, r: 5, color: colr, style: fx.kind === 'acid' ? 'acid' : fx.kind === 'fire' ? 'tiny' : fx.kind === 'snow' ? 'ice' : 'water' })
          }, 2.2, colr)
          e.cleared = true
          if (fx.kind !== 'fire') e.shape = fx.kind === 'snow' ? 'crystal' : 'bead'
        })
        return
      }
      case 'lucky':
        if (s.rng.next() < fx.chance) this.blast(x, y, fx.r, fx.d, '#ffc83d', { style: 'nuke' })
        return
      default: {
        const never: never = fx
        throw new Error(String(never))
      }
    }
  }

  private anchor(x: number, y: number, life: number, shape: Flight['shape'], size: number, color: string, fn: (e: Entity) => void) {
    const e = this.s.spawn(clamp(x, 2, W - 3), Math.min(y, H - 4), 0, 0, 'bomb', (e) => {
      if (e.age >= life) {
        e.dead = true
        return
      }
      fn(e)
    }, size, color)
    e.shape = shape
    return e
  }

  private build(fx: Extract<Effect, { op: 'build' }>, c: Ctx) {
    const s = this.s
    const T = s.terrain
    const m = MATS[fx.mat]
    const { x, y } = c
    const r = fx.r
    const g = T.floorBelow(x, y - 2)
    s.sound('dirt')
    s.emit({ type: 'dirt', x, y: Math.min(y, g), r })
    const col = (cx: number, top: number, bot: number, w: number, mat = m) => T.fillRect(cx - w / 2, top, cx + w / 2, bot, mat)
    switch (fx.shape) {
      case 'ball':
        T.fill(x, y, r, m)
        return
      case 'mound':
        for (let i = 0; i < 10; i++) s.after(i * 2, () => {
          for (let dx = -r; dx <= r; dx += 2) {
            const hh = (1 - (dx / r) * (dx / r)) * fx.h * ((i + 1) / 10)
            const base = T.floorBelow(x + dx, g - fx.h)
            col(x + dx, Math.max(10, base - hh * 0.25), base + 2, 3)
          }
        })
        return
      case 'cone':
        for (let dy = 0; dy < fx.h; dy += 2) col(x, g - dy, g - dy + 2, Math.max(2, (1 - dy / fx.h) * r * 2))
        return
      case 'wall':
        for (let i = 0; i < 10; i++) s.after(i * 2, () => col(x, g - (fx.h * (i + 1)) / 10, g + 6, r))
        return
      case 'walls':
        for (let i = 0; i < 10; i++) s.after(i * 2, () => {
          col(x - r, g - (fx.h * (i + 1)) / 10, g + 10, 10)
          col(x + r, g - (fx.h * (i + 1)) / 10, g + 10, 10)
        })
        return
      case 'tower': {
        const t = s.closest(x, y)
        const tk = s.tank(t)
        const cx = s.distTo(t, x, y) < 60 ? tk.x : x
        const top = Math.max(40, tk.y - fx.h)
        col(cx, top, tk.y + 10, r)
        if (s.distTo(t, x, y) < 60 || (Math.abs(tk.x - cx) < r)) {
          tk.y = top
          tk.vx = 0
          tk.vy = 0
        }
        return
      }
      case 'dome': {
        const cy = g
        for (let dy = -r - 8; dy <= 0; dy++)
          for (let dx = -r - 8; dx <= r + 8; dx++) {
            const d = dx * dx + dy * dy
            if (d >= r * r && d <= (r + 8) * (r + 8)) {
              const px = Math.floor(x + dx)
              const py = Math.floor(cy + dy)
              if (px >= 0 && px < W && py >= 0 && py < H && T.data[py * W + px] === EMPTY) T.data[py * W + px] = m
            }
          }
        T.mark(x - r - 8, cy - r - 8, x + r + 8, cy)
        return
      }
      case 'box': {
        const t = s.closest(x, y)
        const cx = s.distTo(t, x, y) < 70 ? s.tank(t).x : x
        const cy = (s.distTo(t, x, y) < 70 ? s.tank(t).y : g) + 2
        col(cx - r, cy - fx.h, cy + 8, 10)
        col(cx + r, cy - fx.h, cy + 8, 10)
        T.fillRect(cx - r - 5, cy - fx.h - 10, cx + r + 5, cy - fx.h, m)
        return
      }
      case 'funnel': {
        const t = s.closest(x, y)
        const cx = s.distTo(t, x, y) < 80 ? s.tank(t).x : x
        const cy = s.distTo(t, x, y) < 80 ? s.tank(t).y : g
        for (let k = 0; k < fx.h; k += 3) {
          const spread = 24 + (k / fx.h) * r
          T.fill(cx - spread, cy - k, 6, m)
          T.fill(cx + spread, cy - k, 6, m)
        }
        return
      }
      case 'forest':
        for (let i = 0; i < 6; i++) s.after(i * 6, () => {
          const px = clamp(x + (i - 2.5) * (r / 3), 6, W - 6)
          const gy = T.floorBelow(px, y - 80)
          const hh = fx.h * s.rng.range(0.6, 1.1)
          col(px, gy - hh, gy + 4, 6, m === LEAF ? DIRT : m)
          T.fill(px, gy - hh, 14, m)
          T.fill(px - 8, gy - hh + 10, 9, m)
          T.fill(px + 8, gy - hh + 10, 9, m)
        })
        return
      case 'spike':
        for (let i = 0; i < 7; i++) {
          const px = clamp(x + (i - 3) * (r / 3.5), 4, W - 4)
          const gy = T.floorBelow(px, y - 60)
          const hh = fx.h * s.rng.range(0.5, 1)
          for (let k = 0; k < hh; k += 2) col(px, gy - k, gy - k + 2, Math.max(1, 10 * (1 - k / hh)))
        }
        return
      case 'bridge': {
        const o = s.tank(s.owner)
        const steps = 40
        for (let i = 0; i < steps; i++) s.after(i, () => {
          const f = i / steps
          const px = x + (o.x - x) * f * 0.9
          const py = y + (o.y - y) * f * 0.9
          T.fill(px, py, r, m)
        })
        return
      }
      case 'lollipop':
        col(x, g - fx.h, g + 6, 8, m === CANDY ? DIRT : m)
        T.fill(x, g - fx.h, r, m)
        return
      case 'ring': {
        const t = s.closest(x, y)
        const tc = s.distTo(t, x, y) < 90 ? tankCenter(s.tank(t)) : { x, y: y - r * 0.5 }
        for (let a = 0; a < 360; a += 4) {
          const d = dirOf(a)
          for (let k = r; k < r + 10; k += 5) T.fill(tc.x + d.x * k, tc.y + d.y * k, 5, m)
        }
        return
      }
      case 'rubble':
        for (let i = 0; i < 8; i++) s.after(i * 4, () => {
          const px = clamp(x + s.rng.range(-r, r), 4, W - 4)
          const gy = T.surface(px)
          T.fill(px, gy - 4, s.rng.range(r * 0.2, r * 0.4), m)
        })
        return
      case 'float':
        for (let i = 0; i < 5; i++) {
          const px = clamp(x + (i - 2) * (r * 1.3), 10, W - 10)
          const py = Math.max(20, y - fx.h - (i % 2) * r)
          T.fillRect(px - r / 2, py - r / 2, px + r / 2, py + r / 2, m)
        }
        return
      case 'coat':
        T.coat(x, y, r, m)
        return
      default: {
        const never: never = fx.shape
        throw new Error(never)
      }
    }
  }

  private cut(fx: Extract<Effect, { op: 'cut' }>, c: Ctx) {
    const s = this.s
    const T = s.terrain
    const { x, y } = c
    const r = fx.r
    s.sound('rumble')
    s.emit({ type: 'dirt', x, y, r: Math.min(80, r) })
    const g = T.floorBelow(x, y - 4)
    switch (fx.shape) {
      case 'pit':
        T.carve(x, y, r)
        return
      case 'shaft':
        for (let i = 0; i < 12; i++) s.after(i * 2, () => T.clearRect(x - r, y - 10, x + r, Math.min(H - 6, y + (fx.h * (i + 1)) / 12)))
        return
      case 'vee':
        for (let k = 0; k < fx.h; k += 3) T.clearRect(x - r * (1 - k / fx.h), g + k, x + r * (1 - k / fx.h), g + k + 3)
        T.clearRect(x - r, g - 20, x + r, g)
        return
      case 'strip': {
        const o = s.tank(s.owner)
        const dirx = this.dir
        for (let i = 0; i < 30; i++) s.after(i * 2, () => {
          const px = o.x + dirx * ((fx.h * i) / 30)
          T.clearRect(px - 8, 0, px + 8, o.y)
        })
        return
      }
      case 'cave':
        T.carve(x, g + fx.h, r, false)
        T.fillRect(x - r, g + fx.h + r * 0.5, x + r, g + fx.h + r, DIRT)
        return
      case 'cone':
        for (let k = 0; k <= fx.h; k += 6) {
          const d = dirOf(s.angle)
          const o = tankCenter(s.tank(s.owner))
          T.carve(o.x + d.x * k, o.y + d.y * k, r * (0.4 + (k / fx.h) * 0.8), false)
        }
        return
      case 'tube': {
        const d = dirOf(s.angle)
        const o = tankCenter(s.tank(s.owner))
        for (let k = 0; k <= fx.h; k += 5) T.carve(o.x + d.x * k, o.y + d.y * k, r, false)
        return
      }
      case 'spiral':
        for (let i = 0; i < 30; i++) s.after(i, () => {
          for (let a = 0; a < 3; a++) {
            const d = dirOf(i * 24 + a * 120)
            const rr = (i / 30) * r + 8
            T.carve(x + d.x * rr, y + d.y * rr, 7, false)
          }
        })
        return
      case 'bowl':
        for (let i = 0; i < 8; i++) s.after(i * 4, () => T.carve(x, g + 8, (r * (i + 1)) / 8, false))
        return
      case 'island': {
        const t = s.closest(x, y)
        const cx = s.distTo(t, x, y) < 80 ? s.tank(t).x : x
        const cy = s.distTo(t, x, y) < 80 ? s.tank(t).y : g
        for (let k = 0; k < 360; k += 10) {
          const d = dirOf(k)
          T.carve(cx + d.x * r, cy + 18 + d.y * r, fx.h, false)
        }
        for (const i of this.near(cx, cy, r)) s.damage(i, 8)
        return
      }
      case 'crack':
        for (let a = 0; a < 4; a++) {
          let px = x
          let py = y
          const d = dirOf(200 + a * 45)
          for (let k = 0; k < fx.h; k += 4) s.after(k / 4, () => {
            px += d.x * 4 + s.rng.range(-2, 2)
            py += Math.abs(d.y) * 4
            T.carve(px, py, r, false)
          })
        }
        return
      default: {
        const never: never = fx.shape
        throw new Error(never)
      }
    }
  }
}
