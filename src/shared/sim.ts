import { launchPack } from './arsenal/run'
import type { Shape } from './arsenal/spec'
import { BARREL, TANK_HALF, bodyBlocked, finishTurn, groundAt, pivot, tankCenter, type GameState, type ShotInput, type Tank } from './game'
import { clamp, dirOf, len, rotate } from './math'
import { CEILING, H, W } from './terrain'
import { weapon, type WeaponDef } from './weapons'

export const GRAVITY = 0.12
export const WIND_ACCEL = 0.0022
export const MAX_TICKS = 1500
const TANK_RADIUS = 12
/** Substeps of one movement call, so a runaway speed cannot stall the game. */
const MAX_STEPS = 64

export function launchSpeed(power: number): number {
  return 1.2 + power * 0.118
}

export type SimEvent =
  | { type: 'fire'; x: number; y: number; tank: number; weapon: string }
  | { type: 'explode'; x: number; y: number; r: number; color: string; style: BlastStyle }
  | { type: 'score'; tank: number; points: number; x: number; y: number }
  | { type: 'beam'; x0: number; y0: number; x1: number; y1: number; color: string; style: BeamStyle;
        width?: number
      }
  | { type: 'field'; x: number; y: number; r: number; life: number; kind: FieldKind; color: string }
  | { type: 'web'; x: number; y: number; r: number }
  | { type: 'dirt'; x: number; y: number; r: number }
  | { type: 'sound'; name: SoundName }
  | { type: 'tracer'; x: number; y: number; offset: number }

export type BeamStyle = 'zap' | 'dirt' | 'sniper' | 'laser'
export type FieldKind = 'cloud' | 'vortex' | 'tornado' | 'grind' | 'wave' | 'quake' | 'nova'
export type BlastStyle = 'fire' | 'ice' | 'electric' | 'dirt' | 'plasma' | 'tiny' | 'nuke' | 'acid' | 'water' | 'firework'
export type SoundName = 'cannon' | 'whistle' | 'tommy' | 'zap' | 'sizzle' | 'rumble' | 'bounce' | 'sniper' | 'dirt' | 'hail' | 'pop'

export type Look = 'shell' | 'bullet' | 'missile' | 'tracer' | 'worm' | 'fire' | 'ice' | 'spark' | 'roller' | 'dirt' | 'spider' | 'zap' | 'bomb'

export interface Entity {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  dead: boolean
  look: Look
  color: string
  size: number
  hidden: boolean
  /** Ignore collisions with the shooter until it has cleared. */
  cleared: boolean
  trail: number[]
  /** Optional expanded-arsenal sprite. */
  shape?: Shape
  update: (e: Entity) => void
}

interface BlastOpts {
  style?: BlastStyle
  kick?: number
  carve?: boolean
  color?: string
}

export class ShotSim {
  readonly entities: Entity[] = []
  readonly events: SimEvent[] = []
  readonly def: WeaponDef
  readonly owner: 0 | 1
  readonly enemy: 0 | 1
  tick = 0
  done = false
  /** Points awarded to the shooter this shot. */
  total = 0
  explosions = 0
  private readonly timers: { at: number; fn: () => void }[] = []
  readonly angle: number
  readonly speed: number

  constructor(readonly state: GameState, shot: ShotInput, private readonly record = true) {
    this.def = weapon(shot.weapon)
    this.owner = state.turn
    this.enemy = state.turn === 0 ? 1 : 0
    const t = state.tanks[this.owner]
    t.angle = shot.angle
    t.power = shot.power
    t.hints = []
    if (!state.practice) t.weapons.splice(t.weapons.indexOf(shot.weapon), 1)
    this.angle = shot.angle
    this.speed = launchSpeed(shot.power)
    const m = this.muzzle()
    this.emit({ type: 'fire', x: m.x, y: m.y, tank: this.owner, weapon: shot.weapon })
    this.launch()
  }

  // ---------- infrastructure ----------

  emit(e: SimEvent) {
    if (this.record) this.events.push(e)
  }
  sound(name: SoundName) {
    this.emit({ type: 'sound', name })
  }
  get rng() {
    return this.state.rng
  }
  get terrain() {
    return this.state.terrain
  }
  tank(i: number): Tank {
    return this.state.tanks[i]
  }
  after(ticks: number, fn: () => void) {
    this.timers.push({ at: this.tick + (Number.isFinite(ticks) ? Math.max(0, ticks) : 0), fn })
  }

  muzzle(angle = this.angle) {
    const p = pivot(this.tank(this.owner))
    const d = dirOf(angle)
    // A buried barrel detonates where it meets the dirt.
    for (let s = 4; s < BARREL; s++) {
      const x = p.x + d.x * s
      const y = p.y + d.y * s
      if (this.terrain.solid(x, y)) return { x, y }
    }
    return { x: p.x + d.x * BARREL, y: p.y + d.y * BARREL }
  }

  spawn(x: number, y: number, vx: number, vy: number, look: Look, update: (e: Entity) => void, size = 3, color = this.def.color): Entity {
    const e: Entity = { x, y, vx, vy, age: 0, dead: false, look, color, size, hidden: false, cleared: false, trail: [], update }
    this.entities.push(e)
    return e
  }

  shell(look: Look, update: (e: Entity) => void, offset = 0, speedMul = 1, size = 3.2): Entity {
    const a = this.angle + offset
    const m = this.muzzle(a)
    const d = dirOf(a)
    const s = this.speed * speedMul
    return this.spawn(m.x, m.y, d.x * s, d.y * s, look, update, size)
  }

  step() {
    if (this.done) return
    this.tick++
    for (let i = 0; i < this.timers.length; ) {
      if (this.timers[i].at <= this.tick) {
        const [tm] = this.timers.splice(i, 1)
        tm.fn()
      } else i++
    }
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i]
      if (e.dead) continue
      e.age++
      e.update(e)
      if (!e.dead && !(e.x >= 0 && e.x < W && e.y < H && Number.isFinite(e.y + e.vx + e.vy))) e.dead = true
      if (this.record && !e.dead && !e.hidden) {
        e.trail.push(e.x, e.y)
        if (e.trail.length > 36) e.trail.splice(0, 2)
      }
    }
    if (this.entities.some((e) => e.dead)) {
      const live = this.entities.filter((e) => !e.dead)
      this.entities.length = 0
      this.entities.push(...live)
    }
    const moving = this.stepTanks()
    if ((this.entities.length === 0 && this.timers.length === 0 && !moving) || this.tick >= MAX_TICKS) this.finish()
  }

  /** Ends the shot now and hands over the turn. */
  finish() {
    if (this.done) return
    this.done = true
    for (const e of this.entities) e.dead = true
    this.entities.length = 0
    this.timers.length = 0
    finishTurn(this.state)
  }

  run() {
    while (!this.done) this.step()
  }

  // ---------- physics helpers ----------

  gravity(e: Entity, g = 1) {
    e.vy += GRAVITY * g
    e.vx += this.state.wind * WIND_ACCEL
  }

  tankAt(x: number, y: number, e?: Entity, pad = 0): number {
    for (let i = 0; i < 2; i++) {
      const c = tankCenter(this.tank(i))
      const d = len(c.x - x, c.y - y)
      if (i === this.owner && e && !e.cleared) {
        if (d > TANK_RADIUS + 10) e.cleared = true
        continue
      }
      if (d < TANK_RADIUS + pad) return i
    }
    return -1
  }

  /** Advance an entity with substeps. Returns -2 on terrain, tank index on tank, -1 otherwise. */
  fly(e: Entity, tanks = true): number {
    const steps = clamp(Math.ceil(len(e.vx, e.vy) / 2) || 1, 1, MAX_STEPS)
    const sx = e.vx / steps
    const sy = e.vy / steps
    if (this.terrain.solid(e.x, e.y)) return -2
    for (let i = 0; i < steps; i++) {
      const nx = e.x + sx
      const ny = e.y + sy
      if (nx < 0 || nx >= W || ny >= H) {
        e.x = nx
        e.y = ny
        e.dead = true
        return -1
      }
      if (this.terrain.solid(nx, ny)) {
        e.x = nx
        e.y = ny
        return -2
      }
      e.x = nx
      e.y = ny
      if (tanks) {
        const hit = this.tankAt(nx, ny, e)
        if (hit >= 0) return hit
      }
    }
    return -1
  }

  private ballistic(onHit: (e: Entity, hit: number) => void, pre?: (e: Entity) => void, g = 1) {
    return (e: Entity) => {
      pre?.(e)
      if (e.dead) return
      this.gravity(e, g)
      if (g < 0.6 && e.y < CEILING && e.vy < 0) {
        e.dead = true
        return
      }
      const hit = this.fly(e)
      if (hit !== -1 && !e.dead) onHit(e, hit)
    }
  }

  private simple(r: number, dmg: number, opts: BlastOpts = {}) {
    return this.ballistic((e) => {
      e.dead = true
      this.explode(e.x, e.y, r, dmg, opts)
    })
  }

  distTo(i: number, x: number, y: number) {
    const c = tankCenter(this.tank(i))
    return len(c.x - x, c.y - y)
  }

  closest(x: number, y: number): number {
    return this.distTo(0, x, y) <= this.distTo(1, x, y) ? 0 : 1
  }

  nearTank(e: Entity, r: number): number {
    for (const i of [this.enemy, this.owner]) {
      if (i === this.owner && (!e.cleared || e.age < 20)) continue
      if (this.distTo(i, e.x, e.y) < r) return i
    }
    return -1
  }

  damage(target: number, points: number) {
    const p = Math.round(points)
    if (!(p > 0)) return
    const shooter = this.tank(this.owner)
    const signed = target === this.owner ? -p : p
    shooter.score += signed
    this.total += signed
    const c = tankCenter(this.tank(target))
    this.emit({ type: 'score', tank: target, points: signed, x: c.x, y: c.y - 14 })
  }

  explode(x: number, y: number, r: number, dmg: number, opts: BlastOpts = {}) {
    if (!Number.isFinite(x + y + r)) return
    this.explosions++
    if (opts.carve !== false && r > 0) this.terrain.carve(x, y, r, opts.style !== 'dirt')
    if (dmg > 0 && r > 0) {
      for (let i = 0; i < 2; i++) {
        const d = Math.max(0, this.distTo(i, x, y) - TANK_RADIUS * 0.6)
        if (d >= r) continue
        const f = 1 - d / r
        this.damage(i, dmg * f)
        this.kick(i, x, y, (opts.kick ?? 1) * f * (1.5 + r * 0.08))
      }
    }
    this.emit({ type: 'explode', x, y, r, color: opts.color ?? this.def.color, style: opts.style ?? 'fire' })
  }

  kick(i: number, x: number, y: number, force: number) {
    const k = (force * this.state.options.kick) / 100
    if (!(k > 0) || !Number.isFinite(x + y)) return
    const t = this.tank(i)
    const c = tankCenter(t)
    let dx = c.x - x
    let dy = c.y - y
    const l = len(dx, dy) || 1
    dx /= l
    dy /= l
    t.vx += dx * k
    t.vy -= Math.min(k, Math.abs(dy) * k + k * 0.6)
    t.vx = clamp(t.vx, -9, 9)
    t.vy = clamp(t.vy, -9, 9)
  }

  private stepTanks(): boolean {
    let moving = false
    for (const t of this.state.tanks) {
      const airborne = t.vx !== 0 || t.vy !== 0
      if (!airborne) {
        if (groundAt(this.terrain, t.x, t.y) > t.y) t.vy = 0.5
        else continue
      }
      moving = true
      t.vy = Math.min(t.vy + GRAVITY * 1.6, 10)
      if (t.vx !== 0) {
        const nx = clamp(t.x + t.vx, TANK_HALF + 2, W - TANK_HALF - 2)
        if (nx === t.x || bodyBlocked(this.terrain, nx, t.y)) t.vx = 0
        else t.x = nx
      }
      const ny = t.y + t.vy
      if (t.vy < 0) {
        if (bodyBlocked(this.terrain, t.x, ny)) t.vy = 0
        else t.y = ny
      } else {
        const g = groundAt(this.terrain, t.x, t.y)
        if (ny >= g) {
          t.y = g
          t.vy = 0
          t.vx = 0
        } else t.y = ny
      }
      if (t.vy === 0 && t.vx !== 0) t.vx = 0
    }
    return moving
  }

  bounce(e: Entity, restitution: number) {
    const n = this.terrain.normal(e.x, e.y)
    const dot = e.vx * n.x + e.vy * n.y
    if (dot < 0) {
      e.vx = (e.vx - 2 * dot * n.x) * restitution
      e.vy = (e.vy - 2 * dot * n.y) * restitution
    } else {
      e.vx *= restitution
      e.vy = -Math.abs(e.vy) * restitution
    }
    for (let i = 0; i < 12 && this.terrain.solid(e.x, e.y); i++) {
      e.x += n.x
      e.y += n.y
    }
    if (this.terrain.solid(e.x, e.y)) e.y = this.terrain.surface(e.x) - 1
  }

  /** Roll along the terrain contour. Returns false when blocked. */
  roll(e: Entity, climb: number): boolean {
    const steps = clamp(Math.ceil(Math.abs(e.vx)) || 1, 1, MAX_STEPS)
    const sx = e.vx / steps
    for (let s = 0; s < steps; s++) {
      const nx = e.x + sx
      if (nx < 0 || nx >= W) {
        e.dead = true
        return false
      }
      let ny = e.y
      let up = 0
      while (this.terrain.solid(nx, ny) && up < climb) {
        ny--
        up++
      }
      if (this.terrain.solid(nx, ny)) return false
      e.x = nx
      e.y = ny
    }
    const floor = this.terrain.floorBelow(e.x, e.y) - 1
    if (floor > e.y + 2) {
      e.vy += GRAVITY * 2
      e.y = Math.min(floor, e.y + e.vy)
    } else {
      e.y = floor
      e.vy = 0
    }
    return true
  }

  slope(x: number, y: number): number {
    const l = this.terrain.floorBelow(x - 4, y - 8)
    const r = this.terrain.floorBelow(x + 4, y - 8)
    return clamp(r - l, -8, 8)
  }

  steer(e: Entity, tx: number, ty: number, amount: number) {
    const sp = len(e.vx, e.vy) || 1
    const dx = tx - e.x
    const dy = ty - e.y
    const d = len(dx, dy) || 1
    const nx = e.vx / sp + (dx / d - e.vx / sp) * amount
    const ny = e.vy / sp + (dy / d - e.vy / sp) * amount
    const nl = len(nx, ny) || 1
    e.vx = (nx / nl) * sp
    e.vy = (ny / nl) * sp
  }

  tunnel(e: Entity, r: number) {
    const steps = clamp(Math.ceil(len(e.vx, e.vy) / 2) || 1, 1, MAX_STEPS)
    for (let i = 0; i < steps; i++) {
      e.x += e.vx / steps
      e.y += e.vy / steps
      this.terrain.carve(e.x, e.y, r, false)
    }
  }

  ahead(e: Entity, dist: number): boolean {
    const sp = len(e.vx, e.vy) || 1
    return this.terrain.solid(e.x + (e.vx / sp) * dist, e.y + (e.vy / sp) * dist)
  }

  // ---------- weapons ----------

  private launch() {
    const d = this.def
    const r = d.radius
    const dmg = d.damage
    switch (d.kind) {
      case 'pack':
        launchPack(this)
        return
      case 'shell':
        this.sound('cannon')
        this.sound('whistle')
        this.shell(d.id === 'big-shot' ? 'bomb' : 'shell', this.simple(r, dmg), 0, 1, d.id === 'big-shot' ? 5 : 3.2)
        return
      case 'spread': {
        this.sound('cannon')
        const gap = d.count === 3 ? 3 : 2.5
        for (let i = 0; i < d.count; i++) this.shell('shell', this.simple(r, dmg), (i - (d.count - 1) / 2) * gap, 1, 2.6)
        return
      }
      case 'jackhammer': {
        this.sound('cannon')
        let left = d.count
        this.shell('bomb', this.ballistic((e) => {
          this.explode(e.x, e.y, r, dmg)
          left--
          if (left <= 0) {
            e.dead = true
            return
          }
          e.y -= r * 0.5
          e.vx = 0
          e.vy = -4.2
          e.cleared = true
        }), 0, 1, 4)
        return
      }
      case 'heatseeker': {
        this.sound('cannon')
        this.sound('whistle')
        let locked = false
        this.shell('missile', (e) => {
          const c = tankCenter(this.tank(this.enemy))
          if (!locked && e.age > 8 && len(c.x - e.x, c.y - e.y) < 170) locked = true
          if (locked) {
            const sp = Math.max(5, len(e.vx, e.vy))
            const cur = len(e.vx, e.vy) || 1
            e.vx *= sp / cur
            e.vy *= sp / cur
            this.steer(e, c.x, c.y, 0.09)
            e.vy += GRAVITY * 0.25
          } else this.gravity(e)
          const hit = this.fly(e)
          if (hit !== -1 && !e.dead) {
            e.dead = true
            this.explode(e.x, e.y, r, dmg)
          }
        }, 0, 1, 3.6)
        return
      }
      case 'tracer': {
        this.sound('tommy')
        for (let i = 0; i < d.count; i++) {
          const offset = (i - 2) * 3
          this.shell('tracer', (e) => {
            this.gravity(e)
            const hit = this.fly(e)
            if (hit === -1 && !e.dead) return
            e.dead = true
            const hint = { x: clamp(Math.round(e.x), 8, W - 8), y: clamp(Math.round(e.y), 8, H - 8), offset }
            this.tank(this.owner).hints.push(hint)
            this.emit({ type: 'tracer', ...hint })
          }, offset, 1, 2)
        }
        return
      }
      case 'piledriver': {
        this.sound('cannon')
        this.shell('bomb', this.ballistic((e) => {
          e.dead = true
          const x = e.x
          let y = e.y
          for (let i = 0; i < d.count; i++) {
            this.after(1 + i * 7, () => {
              this.explode(x, y, r, dmg, { kick: 0.15 })
              y += 13
            })
          }
        }), 0, 1, 4)
        return
      }
      case 'dirtmover': {
        this.sound('rumble')
        const p = pivot(this.tank(this.owner))
        const dir = dirOf(this.angle)
        const reach = 90 + this.tank(this.owner).power * 2.2
        this.emit({ type: 'beam', x0: p.x, y0: p.y, x1: p.x + dir.x * reach, y1: p.y + dir.y * reach, color: d.color, style: 'dirt' })
        this.terrain.carve(p.x, p.y - 2, 16, false)
        const segments = 12
        for (let s = 0; s < segments; s++) {
          this.after(1 + s * 2, () => {
            for (let k = 0; k < 4; k++) {
              const f = (s * 4 + k) / (segments * 4)
              const dist = f * reach
              this.terrain.carve(p.x + dir.x * dist, p.y + dir.y * dist, 8 + f * 26, false)
            }
          })
        }
        return
      }
      case 'crazyivan': {
        this.sound('cannon')
        const burst = (e: Entity) => {
          e.dead = true
          this.explode(e.x, e.y, r, dmg, { style: 'plasma' })
          for (let i = 0; i < d.count; i++) {
            const v = dirOf(this.rng.range(0, 360))
            const s = this.rng.range(1.5, 3.5)
            const fuse = 12 + this.rng.int(30)
            this.spawn(e.x, e.y - 2, v.x * s, v.y * s, 'spark', (c) => {
              const rv = rotate(c.vx, c.vy, this.rng.range(-25, 25))
              c.vx = rv.x
              c.vy = rv.y + GRAVITY * 0.4
              c.x += c.vx
              c.y += c.vy
              if (c.age >= fuse) {
                c.dead = true
                this.explode(c.x, c.y, r, dmg, { style: 'plasma' })
              }
            }, 2.5)
          }
        }
        this.shell('missile', this.ballistic(burst, (e) => {
          if (this.nearTank(e, 70) >= 0) burst(e)
        }))
        return
      }
      case 'spider': {
        this.sound('cannon')
        this.shell('spider', this.ballistic((e) => {
          e.dead = true
          const x = e.x
          const y = e.y - 6
          this.emit({ type: 'web', x, y, r: 40 })
          this.sound('pop')
          const target = this.closest(x, y)
          for (let i = 0; i < d.count; i++) {
            this.after(6 + i * 4, () => {
              const c = tankCenter(this.tank(target))
              const dx = c.x - x
              const dy = c.y - y
              const l = len(dx, dy) || 1
              const v = rotate((dx / l) * 7, (dy / l) * 7, this.rng.range(-10, 10))
              const pop = (b: Entity) => {
                b.dead = true
                this.explode(b.x, b.y, r, dmg, { style: 'tiny' })
              }
              const fuse = Math.ceil(l / 7) + 2 + this.rng.int(4)
              const s = this.spawn(x, y, v.x, v.y, 'spark', this.ballistic(pop, (b) => {
                if (b.age >= fuse) pop(b)
              }, 0.1), 2)
              s.cleared = true
            })
          }
        }), 0, 1, 3.6)
        return
      }
      case 'sniper': {
        this.sound('sniper')
        const m = this.muzzle()
        this.shell('bullet', this.ballistic((e, hit) => {
          e.dead = true
          this.emit({ type: 'beam', x0: m.x, y0: m.y, x1: e.x, y1: e.y, color: d.color, style: 'sniper' })
          if (hit >= 0) {
            this.damage(hit, dmg)
            const sp = len(e.vx, e.vy) || 1
            this.kick(hit, e.x - (e.vx / sp) * 10, e.y - (e.vy / sp) * 10 + 6, 9)
            this.emit({ type: 'explode', x: e.x, y: e.y, r: 10, color: '#ffffff', style: 'tiny' })
          } else this.emit({ type: 'explode', x: e.x, y: e.y, r: 4, color: '#cbd5e1', style: 'tiny' })
        }, undefined, 0.35), 0, 1.7, 2)
        return
      }
      case 'magicwall': {
        this.sound('cannon')
        this.shell('dirt', this.ballistic((e) => {
          e.dead = true
          this.sound('dirt')
          const x = e.x
          const base = Math.min(H - 1, this.terrain.floorBelow(x, e.y - 2) + 4)
          for (let i = 0; i < 20; i++) {
            this.after(1 + i * 2, () => {
              const top = base - (i + 1) * 9
              this.terrain.fillRect(x - 7, top, x + 7, top + 10)
              if (i % 4 === 0) this.emit({ type: 'dirt', x, y: top, r: 8 })
            })
          }
        }), 0, 1, 3.5)
        return
      }
      case 'dirtslinger': {
        this.sound('cannon')
        this.shell('dirt', this.ballistic((e) => {
          e.dead = true
          this.sound('dirt')
          const x = e.x
          const y = e.y
          this.emit({ type: 'dirt', x, y, r: 30 })
          for (let i = 0; i <= 14; i++) {
            this.after(1 + i * 2, () => {
              const off = i * 5
              const up = i * 4.5
              const rad = 16 - i * 0.6
              this.terrain.fill(x - off, y - up, rad)
              this.terrain.fill(x + off, y - up, rad)
            })
          }
        }), 0, 1, 4)
        return
      }
      case 'zapper': {
        this.sound('cannon')
        let zapped = false
        this.shell('zap', this.ballistic((e) => {
          e.dead = true
          this.explode(e.x, e.y, r, zapped ? 0 : 10, { style: 'electric' })
        }, (e) => {
          if (zapped) return
          const i = this.nearTank(e, 110)
          if (i < 0) return
          zapped = true
          const c = tankCenter(this.tank(i))
          this.sound('zap')
          this.emit({ type: 'beam', x0: e.x, y0: e.y, x1: c.x, y1: c.y, color: d.color, style: 'zap' })
          this.damage(i, dmg)
          this.kick(i, e.x, e.y, 2)
          e.color = '#94a3b8'
        }), 0, 1, 3.6)
        return
      }
      case 'napalm': {
        this.sound('cannon')
        this.shell('bomb', this.ballistic((e) => {
          e.dead = true
          this.explode(e.x, e.y, 14, 8)
          this.sound('sizzle')
          for (let i = 0; i < d.count; i++) {
            const life = 120 + this.rng.int(90)
            let grounded = false
            this.spawn(e.x, e.y - 8, this.rng.range(-2.4, 2.4), this.rng.range(-3.5, -1), 'fire', (f) => {
              if (f.age > life) {
                f.dead = true
                return
              }
              if (!grounded) {
                this.gravity(f)
                if (this.fly(f, false) === -2) {
                  grounded = true
                  while (this.terrain.solid(f.x, f.y) && f.y > 0) f.y--
                  f.vy = 0
                }
              } else {
                f.vx = clamp(f.vx * 0.97 + this.slope(f.x, f.y) * 0.05, -2.2, 2.2)
                if (!this.roll(f, 3)) f.vx = -f.vx * 0.5
              }
              if (f.age % 8 === 0) {
                const hit = this.tankAt(f.x, f.y, undefined, 3)
                if (hit >= 0) this.damage(hit, dmg)
              }
            }, 3)
          }
        }), 0, 1, 4)
        return
      }
      case 'hail': {
        this.sound('cannon')
        const release = (e: Entity) => {
          e.dead = true
          this.sound('hail')
          for (let i = 0; i < d.count; i++) {
            const life = 150 + this.rng.int(80)
            const p = this.spawn(e.x, e.y - 4, e.vx * 0.3 + this.rng.range(-3, 3), this.rng.range(-4, 0), 'ice', (h) => {
              if (h.age > life) {
                h.dead = true
                return
              }
              this.gravity(h)
              const hit = this.fly(h)
              if (hit >= 0) {
                h.dead = true
                this.damage(hit, dmg)
                this.emit({ type: 'explode', x: h.x, y: h.y, r, color: d.color, style: 'ice' })
              } else if (hit === -2) {
                this.bounce(h, 0.55)
                h.vx += this.slope(h.x, h.y) * 0.06
                if (Math.abs(h.vy) < 0.8) h.vy = 0
              }
            }, 1.8)
            p.cleared = true
          }
        }
        this.shell('bomb', this.ballistic(release, (e) => {
          // Release in the air once descending near the ground.
          if (e.vy > 0 && e.y > 0 && this.terrain.floorBelow(e.x, e.y) - e.y < 90) release(e)
        }), 0, 1, 4)
        return
      }
      case 'groundhog': {
        this.sound('cannon')
        let digging = false
        let dug = 0
        this.shell('worm', (e) => {
          if (!digging) {
            this.gravity(e)
            const hit = this.fly(e)
            if (hit >= 0) {
              e.dead = true
              this.explode(e.x, e.y, r, dmg)
            } else if (hit === -2) {
              digging = true
              this.sound('rumble')
              const sp = len(e.vx, e.vy) || 1
              e.vx = (e.vx / sp) * 4
              e.vy = (e.vy / sp) * 4
            }
            return
          }
          this.tunnel(e, 6)
          dug++
          if (e.y >= H - 8 || dug > 220 || this.tankAt(e.x, e.y, e) >= 0 || (dug > 3 && !this.ahead(e, 9))) {
            e.dead = true
            this.explode(e.x, e.y, r, dmg)
          }
        }, 0, 1, 3.6)
        return
      }
      case 'worm': {
        this.sound('cannon')
        let digging = false
        let dug = 0
        let turn = 1
        this.shell('worm', (e) => {
          if (!digging) {
            this.gravity(e)
            const hit = this.fly(e)
            if (hit >= 0) {
              e.dead = true
              this.explode(e.x, e.y, r, dmg)
            } else if (hit === -2) {
              digging = true
              turn = e.vx >= 0 ? 1 : -1
              this.sound('rumble')
              const sp = len(e.vx, e.vy) || 1
              e.vx = (e.vx / sp) * 3.5
              e.vy = (e.vy / sp) * 3.5
            }
            return
          }
          if (dug > 6) {
            const v = rotate(e.vx, e.vy, 2.6 * turn)
            e.vx = v.x
            e.vy = v.y
          }
          this.tunnel(e, 6)
          dug++
          if (e.y >= H - 8 || dug > 160 || this.tankAt(e.x, e.y, e) >= 0 || (dug > 12 && !this.ahead(e, 9))) {
            e.dead = true
            this.explode(e.x, e.y, r, dmg)
          }
        }, 0, 1, 3.6)
        return
      }
      case 'homingworm': {
        this.sound('cannon')
        let phase: 'air' | 'dig' | 'rise' = 'air'
        let dug = 0
        this.shell('worm', (e) => {
          const c = tankCenter(this.tank(this.enemy))
          if (phase === 'air') {
            this.gravity(e)
            const hit = this.fly(e)
            if (hit >= 0) {
              e.dead = true
              this.explode(e.x, e.y, r, dmg)
            } else if (hit === -2) {
              phase = 'dig'
              this.sound('rumble')
              const sp = len(e.vx, e.vy) || 1
              e.vx = (e.vx / sp) * 5
              e.vy = (e.vy / sp) * 5
            }
            return
          }
          dug++
          const depth = Math.min(H - 14, c.y + 55)
          if (phase === 'dig') {
            this.steer(e, c.x, depth, dug < 10 ? 0.05 : 0.12)
            if (Math.abs(e.x - c.x) < 4 || len(e.x - c.x, e.y - depth) < 8) {
              phase = 'rise'
              e.x = c.x
              e.vx = 0
              e.vy = -5
            }
          }
          this.tunnel(e, 5)
          if (this.tankAt(e.x, e.y, e) >= 0 || (phase === 'rise' && e.y <= c.y) || dug > 320) {
            e.dead = true
            this.explode(e.x, e.y, r, dmg)
          }
        }, 0, 1, 3.6)
        return
      }
      case 'skipper': {
        this.sound('cannon')
        let left = d.count
        this.shell('roller', this.ballistic((e, hit) => {
          if (hit >= 0 || left <= 0) {
            e.dead = true
            this.explode(e.x, e.y, r, dmg)
            return
          }
          left--
          this.bounce(e, 0.72)
          e.vy = Math.min(e.vy, -3)
          this.sound('bounce')
          this.emit({ type: 'explode', x: e.x, y: e.y, r: 5, color: d.color, style: 'tiny' })
        }), 0, 1, 3.4)
        return
      }
      case 'chain': {
        this.sound('cannon')
        this.shell('shell', this.ballistic((e) => {
          e.dead = true
          this.explode(e.x, e.y, r + 6, dmg + 6)
          for (let i = 0; i < d.count; i++) {
            const v = dirOf((i * 360) / d.count + this.rng.range(-15, 15))
            const dist = this.rng.range(18, 48)
            this.after(6 + i * 5, () => this.explode(e.x + v.x * dist, e.y + v.y * dist * 0.7, r, dmg))
          }
        }), 0, 1, 3.6)
        return
      }
      case 'pineapple': {
        this.sound('cannon')
        const burst = (e: Entity) => {
          e.dead = true
          this.sound('pop')
          const target = this.closest(e.x, e.y)
          const c = tankCenter(this.tank(target))
          for (let i = 0; i < d.count; i++) {
            const dx = c.x - e.x + this.rng.range(-14, 14)
            const dy = c.y - e.y + this.rng.range(-10, 10)
            const l = len(dx, dy) || 1
            const s = this.rng.range(3, 6)
            const fuse = 8 + this.rng.int(16)
            const b = this.spawn(e.x, e.y - 2, (dx / l) * s, (dy / l) * s, 'spark', (m) => {
              const hit = this.fly(m)
              if (hit !== -1 || m.age >= fuse) {
                m.dead = true
                this.explode(m.x, m.y, r, dmg, { style: 'tiny', kick: 0.3 })
              }
            }, 1.8)
            b.cleared = true
          }
        }
        this.shell('bomb', this.ballistic(burst, (e) => {
          if (this.nearTank(e, 60) >= 0) burst(e)
        }), 0, 1, 4)
        return
      }
      case 'firecracker': {
        this.sound('cannon')
        this.shell('shell', this.ballistic((e) => {
          e.dead = true
          this.explode(e.x, e.y, r, dmg)
          for (const dir of [-1, 1]) {
            let y = e.y
            for (let i = 1; i <= d.count; i++) {
              const x = e.x + dir * i * 15
              if (x < 0 || x >= W) break
              this.after(i * 5, () => {
                let top = y - 20
                while (top > 0 && this.terrain.solid(x, top)) top -= 4
                y = this.terrain.floorBelow(x, top)
                this.explode(x, y, r, dmg, { kick: 0.5 })
              })
            }
          }
        }), 0, 1, 3.4)
        return
      }
      case 'homingmissile': {
        this.sound('cannon')
        this.sound('whistle')
        let dropping = false
        this.shell('missile', (e) => {
          if (!dropping) {
            this.gravity(e)
            for (const i of [this.enemy, this.owner]) {
              if (i === this.owner && !e.cleared) continue
              const c = tankCenter(this.tank(i))
              if (e.y < c.y && Math.abs(e.x - c.x) < Math.max(4, Math.abs(e.vx) / 2 + 1) && (i === this.enemy || e.age > 30)) {
                dropping = true
                e.x = c.x
                e.vx = 0
                e.vy = Math.max(e.vy, 3)
                break
              }
            }
          } else e.vy = Math.min(e.vy + GRAVITY * 2, 12)
          const hit = this.fly(e)
          if (hit !== -1 && !e.dead) {
            e.dead = true
            this.explode(e.x, e.y, r, dmg)
          }
        }, 0, 1, 3.8)
        return
      }
      case 'dirtball': {
        this.sound('cannon')
        this.shell('dirt', this.ballistic((e) => {
          e.dead = true
          this.sound('dirt')
          this.emit({ type: 'dirt', x: e.x, y: e.y, r })
          for (let i = 1; i <= 6; i++) this.after(i * 2, () => this.terrain.fill(e.x, e.y, (r * i) / 6))
        }), 0, 1, 4.5)
        return
      }
      case 'tommygun': {
        for (let i = 0; i < d.count; i++) {
          this.after(1 + i * 4, () => {
            this.sound('tommy')
            this.shell('bullet', this.simple(r, dmg, { style: 'tiny', kick: 0.2 }), this.rng.range(-1.2, 1.2), this.rng.range(0.98, 1.02), 1.8)
          })
        }
        return
      }
      case 'mountainmover': {
        this.sound('cannon')
        this.shell('bomb', this.simple(r, 0, { style: 'dirt' }), 0, 1, 5.5)
        return
      }
      case 'scatter': {
        this.sound('cannon')
        this.shell('shell', this.ballistic((e) => {
          e.dead = true
          this.explode(e.x, e.y, 12, 8)
          this.sound('pop')
          for (let i = 0; i < d.count; i++) {
            const v = dirOf(60 + i * 15)
            const s = this.spawn(e.x, e.y - 8, v.x * 3.2, v.y * 3.2, 'shell', this.simple(r, dmg), 2.4)
            s.cleared = true
          }
        }), 0, 1, 3.6)
        return
      }
      case 'cruiser': {
        this.sound('cannon')
        let rolling = -1
        this.shell('roller', (e) => {
          if (rolling < 0) {
            this.gravity(e)
            const hit = this.fly(e)
            if (hit >= 0) {
              e.dead = true
              this.explode(e.x, e.y, r, dmg)
            } else if (hit === -2) {
              rolling = 0
              while (this.terrain.solid(e.x, e.y) && e.y > 0) e.y--
              e.vx = (e.vx >= 0 ? 1 : -1) * clamp(Math.abs(e.vx), 2, 3.5)
              e.vy = 0
            }
            return
          }
          rolling++
          e.vx = clamp(e.vx + this.slope(e.x, e.y) * 0.02, -4, 4)
          if (Math.abs(e.vx) < 1.2) e.vx = e.vx < 0 ? -1.2 : 1.2
          const ok = this.roll(e, 5)
          if (e.dead) return
          if (!ok || rolling > 150 || this.tankAt(e.x, e.y, e, 2) >= 0) {
            e.dead = true
            this.explode(e.x, e.y, r, dmg)
          }
        }, 0, 1, 4.5)
        return
      }
      default: {
        const never: never = d.kind
        throw new Error(`Unhandled weapon ${never}`)
      }
    }
  }
}

export function playShot(state: GameState, shot: ShotInput): ShotSim {
  const sim = new ShotSim(state, shot, false)
  sim.run()
  return sim
}
