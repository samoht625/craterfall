import { BARREL, isBuried, pivot, tankCenter, type Draft, type GameState, type ShotInput, type Tank } from './game'
import { Rng, clamp, dirOf, len, normAngle } from './math'
import { GRAVITY, WIND_ACCEL, launchSpeed } from './sim'
import { H, W } from './terrain'
import { weapon } from './weapons'

/** Closest approach of a plain ballistic shot to the target. */
export function evaluateShot(state: GameState, shooter: number, angle: number, power: number, useWind = true, g = 1, speedMul = 1): number {
  const t = state.tanks[shooter]
  const target = tankCenter(state.tanks[1 - shooter])
  const p = pivot(t)
  const d = dirOf(angle)
  let x = p.x + d.x * BARREL
  let y = p.y + d.y * BARREL
  const s = launchSpeed(power) * speedMul
  let vx = d.x * s
  let vy = d.y * s
  const wind = useWind ? state.wind * WIND_ACCEL : 0
  let best = Infinity
  for (let i = 0; i < 600; i++) {
    vy += GRAVITY * g
    vx += wind
    const steps = Math.max(1, Math.ceil(len(vx, vy) / 4))
    for (let k = 0; k < steps; k++) {
      x += vx / steps
      y += vy / steps
      if (x < 0 || x >= W || y >= H) return best
      const dist = len(x - target.x, y - target.y)
      if (dist < best) best = dist
      if (dist < 8 || state.terrain.solid(x, y)) return best
    }
  }
  return best
}

export function solveAim(state: GameState, shooter: number, useWind = true, g = 1, speedMul = 1): { angle: number; power: number; error: number } {
  const t = state.tanks[shooter]
  const o = state.tanks[1 - shooter]
  const right = o.x >= t.x
  let best = { angle: right ? 45 : 135, power: 60, error: Infinity }
  const consider = (a: number, p: number) => {
    const angle = right ? a : 180 - a
    const err = evaluateShot(state, shooter, angle, p, useWind, g, speedMul)
    if (err < best.error) best = { angle, power: p, error: err }
  }
  for (let a = 15; a <= 80; a += 5) for (let p = 20; p <= 100; p += 5) consider(a, p)
  const base = right ? best.angle : 180 - best.angle
  const bp = best.power
  for (let a = base - 4; a <= base + 4; a++) for (let p = Math.max(5, bp - 4); p <= Math.min(100, bp + 4); p++) consider(a, p)
  return best
}

export function chooseWeapon(state: GameState, level: number, rng: Rng): string {
  const me = state.tanks[state.turn]
  const list = me.weapons
  const buried = isBuried(state, state.turn)
  if (buried && level >= 4) {
    for (const id of ['dirt-mover', 'mountain-mover', 'ground-hog', 'worm', 'homing-worm']) if (list.includes(id)) return id
    const escape = list.find((id) => {
      const d = weapon(id)
      return d.kind === 'pack' && (d.utility === 'clear' || d.cat === 'Burrowing' || d.spec?.flight.ghost)
    })
    if (escape) return escape
  }
  const foe = state.tanks[1 - state.turn]
  const far = Math.abs(foe.x - me.x) > 140
  const offensive = list.filter((id) => {
    const d = weapon(id)
    if (d.utility) return false
    // Self-centered attacks only pay off up close.
    const sp = d.spec
    if (far && sp?.flight.kind === 'self' && sp.effects.every((e) => e.op !== 'turret' && e.op !== 'foe')) return false
    if (sp && d.cat === 'Utility' && far && sp.effects.some((e) => e.op === 'leap')) return false
    return true
  })
  const pool = offensive.length ? offensive : list
  if (level <= 3) return rng.pick(pool)
  const sorted = pool.slice().sort((a, b) => weapon(b).value - weapon(a).value)
  if (level >= 8) return sorted[0]
  return sorted[rng.int(Math.min(3, sorted.length))]
}

export function aiShot(state: GameState, level: number, rng: Rng): ShotInput {
  const i = state.turn
  const id = chooseWeapon(state, level, rng)
  const def = weapon(id)
  const me = state.tanks[i]
  const o = state.tanks[1 - i]
  const right = o.x >= me.x
  if (def.kind === 'dirtmover') {
    const a = isBuried(state, i) ? (right ? 60 : 120) : right ? 10 : 170
    return { weapon: id, angle: a, power: 100 }
  }
  if (def.kind === 'mountainmover' && isBuried(state, i)) return { weapon: id, angle: 90, power: 10 }
  if (def.kind === 'homingworm' && level >= 5) return { weapon: id, angle: right ? 70 : 110, power: 25 }

  const spec = def.spec
  const spread = (10 - level) / 9
  if (spec) {
    const f = spec.flight
    const op0 = spec.effects[0]?.op
    if (f.kind === 'self') return { weapon: id, angle: op0 === 'cut' && isBuried(state, i) ? (right ? 60 : 120) : right ? (op0 === 'cut' ? 0 : 45) : op0 === 'cut' ? 180 : 135, power: 70 }
    if (f.kind === 'line' || op0 === 'beam') {
      return { weapon: id, angle: normAngle(lineAim(me, o) + (rng.next() * 2 - 1) * spread * 8), power: 80 }
    }
    if (def.utility === 'clear' && isBuried(state, i)) return { weapon: id, angle: 90, power: 10 }
  }
  const f = spec?.flight
  const sol = solveAim(state, i, level >= 5, f?.g ?? 1, f?.speed ?? 1)
  const angleErr = (rng.next() * 2 - 1) * spread * 12
  const powerErr = (rng.next() * 2 - 1) * spread * 14
  let angle = sol.angle + angleErr
  let power = sol.power + powerErr
  if (def.kind === 'sniper') {
    // Sniper rounds fly flatter; solve with its own ballistics.
    const s = solveSniper(state, i)
    angle = s.angle + angleErr
    power = s.power + powerErr
  }
  if (def.kind === 'homingmissile' || def.kind === 'zapper' || def.kind === 'heatseeker' || (f && (f.home || f.drop))) power += 3
  return { weapon: id, angle: normAngle(angle), power: clamp(Math.round(power), 1, 100) }
}

function solveSniper(state: GameState, shooter: number) {
  const t = state.tanks[shooter]
  const target = tankCenter(state.tanks[1 - shooter])
  const right = target.x >= t.x
  const p = pivot(t)
  let best = { angle: right ? 30 : 150, power: 80, err: Infinity }
  for (let a = 5; a <= 70; a += 2) {
    const angle = right ? a : 180 - a
    const d = dirOf(angle)
    for (let pw = 20; pw <= 100; pw += 4) {
      let x = p.x + d.x * BARREL
      let y = p.y + d.y * BARREL
      const s = launchSpeed(pw) * 1.7
      let vx = d.x * s
      let vy = d.y * s
      let err = Infinity
      for (let k = 0; k < 400; k++) {
        vy += GRAVITY * 0.35
        vx += state.wind * WIND_ACCEL
        x += vx
        y += vy
        if (x < 0 || x >= W || y >= H) break
        err = Math.min(err, len(x - target.x, y - target.y))
        if (err < 8 || state.terrain.solid(x, y)) break
      }
      if (err < best.err) best = { angle, power: pw, err }
    }
  }
  return best
}

export function aiDraftPick(d: Draft, level: number, rng: Rng): string {
  if (level <= 3) return rng.pick(d.pool)
  const scored = d.pool.map((id) => ({ id, s: weapon(id).value + rng.next() * (11 - level) * 0.8 }))
  scored.sort((a, b) => b.s - a.s)
  return scored[0].id
}

function lineAim(me: Tank, o: Tank): number {
  const a = pivot(me)
  const b = tankCenter(o)
  const dx = b.x - a.x
  const dy = b.y - a.y
  let best = 0
  let dot = -Infinity
  for (let ang = 0; ang < 360; ang++) {
    const d = dirOf(ang)
    const v = d.x * dx + d.y * dy
    if (v > dot) {
      dot = v
      best = ang
    }
  }
  return best
}
