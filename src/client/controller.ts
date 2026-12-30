import { aiShot } from '../shared/ai'
import { finishTurn, moveTank, restore, stateHash, validateShot, type GameState, type ShotInput, type Snapshot } from '../shared/game'
import { Rng, clamp, normAngle } from '../shared/math'
import { ShotSim } from '../shared/sim'
import { audio, panAt } from './audio'
import { isPaused, platform } from './platform'

export interface OnlineLink {
  seat: 0 | 1
  fire(shot: ShotInput, shots: number): void
  move(dir: -1 | 1, shots: number): void
  aim(angle: number, power: number, weapon: string): void
}

export interface MatchStats {
  best: { points: number; seat: number; weapon: string } | null
  hits: [number, number]
  self: [number, number]
  /** Points each shot scored, in order. */
  log?: { seat: number; points: number }[]
}

/** How a finished shot went. */
export interface ShotResult {
  seat: number
  points: number
  self: number
  weapon: string
  /** Scores before the shot. */
  before: [number, number]
}

const emptyStats = (): MatchStats => ({ best: null, hits: [0, 0], self: [0, 0], log: [] })

type Queued =
  | { kind: 'shot'; shot: ShotInput; before: number; after: number; state: Snapshot }
  | { kind: 'state'; state: Snapshot }

/** Drives one live match: local input, CPU turns and online reconciliation. */
export class MatchController {
  state: GameState
  sim: ShotSim | null = null
  angle = 45
  power = 60
  weapon = ''
  pending = false
  notice = ''
  private queue: Queued[] = []
  private after: { hash: number; state: Snapshot } | null = null
  private listeners = new Set<() => void>()
  private aimListeners = new Set<() => void>()
  private aiTimer: number | null = null
  private rng = new Rng(Date.now() >>> 0)
  private aimTimer: number | null = null
  private pendingTimer: number | null = null
  version = 0
  stats = emptyStats()
  private shotHits = { hit: false, self: 0 }
  private before: [number, number] = [0, 0]
  private aimAt = 0
  /** The local pause menu holds the match still. */
  held = false
  /** Called when a shot has played out. */
  onSettled: ((r: ShotResult, skipped: boolean) => void) | null = null

  constructor(state: GameState, readonly cpuLevel: number | null = null, readonly link: OnlineLink | null = null) {
    this.state = state
    this.loadTurn()
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  getVersion = () => this.version
  changed() {
    this.version++
    for (const l of this.listeners) l()
    this.aimChanged()
  }
  /** Aim changes only notify the controls that show the aim. */
  subscribeAim = (fn: () => void) => {
    this.aimListeners.add(fn)
    return () => this.aimListeners.delete(fn)
  }
  getAngle = () => this.angle
  getPower = () => this.power
  private aimChanged() {
    for (const l of this.aimListeners) l()
  }

  get isCpuTurn() {
    return this.cpuLevel !== null && this.state.turn === 1
  }

  get canAct() {
    if (this.sim || this.pending || this.state.over) return false
    if (this.link) return this.state.turn === this.link.seat
    return !this.isCpuTurn
  }

  private loadTurn() {
    const t = this.state.tanks[this.state.turn]
    this.angle = t.angle
    this.power = t.power
    if (!t.weapons.includes(this.weapon) || !this.state.practice) this.weapon = t.weapons[0] ?? ''
    this.changed()
    this.scheduleCpu()
  }

  private get frozen() {
    return isPaused() || this.held
  }

  private scheduleCpu(delay = 700) {
    if (!this.isCpuTurn || this.state.over || this.sim) return
    this.clearCpu()
    this.aiTimer = window.setTimeout(() => {
      this.aiTimer = null
      if (!this.isCpuTurn || this.state.over || this.sim) return
      if (this.frozen) return this.scheduleCpu(400)
      let shot: ShotInput
      try {
        shot = aiShot(this.state, this.cpuLevel!, this.rng)
      } catch (err) {
        console.error(err)
        shot = { weapon: this.state.tanks[this.state.turn].weapons[0], angle: this.angle, power: this.power }
      }
      this.weapon = shot.weapon
      audio.sound('equip', { vol: 0.6 })
      this.changed()
      this.aimCpu(shot)
    }, delay)
  }

  /** Swings the barrel and charges the shot the way a player would. */
  private aimCpu(shot: ShotInput) {
    const a0 = this.angle
    const p0 = this.power
    const da = ((shot.angle - a0 + 540) % 360) - 180
    const dp = shot.power - p0
    const steps = Math.max(8, Math.min(28, Math.round(Math.abs(da) * 0.6 + Math.abs(dp) * 0.5)))
    let i = 0
    const next = () => {
      this.aiTimer = null
      if (!this.isCpuTurn || this.state.over || this.sim) return
      if (this.frozen) {
        this.aiTimer = window.setTimeout(next, 200)
        return
      }
      i++
      if (i > steps) return this.start(shot)
      const u = i / steps
      const e = u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2
      this.angle = normAngle(Math.round(a0 + da * e))
      this.power = Math.round(p0 + dp * e)
      this.aimChanged()
      if (i % 4 === 0) audio.sound('tick', { vol: 0.6, rate: 0.8 + u * 0.3 })
      this.aiTimer = window.setTimeout(next, i === steps ? 350 : 25)
    }
    this.aiTimer = window.setTimeout(next, 200)
  }

  private clearCpu() {
    if (this.aiTimer !== null) clearTimeout(this.aiTimer)
    this.aiTimer = null
  }

  dispose() {
    this.clearCpu()
    if (this.aimTimer !== null) clearTimeout(this.aimTimer)
    this.aimTimer = null
    this.clearPending()
  }

  private clearPending() {
    if (this.pendingTimer !== null) clearTimeout(this.pendingTimer)
    this.pendingTimer = null
    this.pending = false
  }

  resume() {
    this.drain()
    if (this.aiTimer === null) this.scheduleCpu()
  }

  setAim(angle: number, power: number) {
    if (!this.canAct) return
    const a = normAngle(angle)
    const p = clamp(Math.round(power), 0, 100)
    if (a !== this.angle || p !== this.power) this.feelAim(a, p)
    this.angle = a
    this.power = p
    this.aimChanged()
    this.syncAim()
  }

  /** Detents on the dial and a rising charge on the power meter. */
  private feelAim(a: number, p: number) {
    const now = performance.now()
    const slow = now - this.aimAt > 120
    this.aimAt = now
    if (a !== this.angle) {
      const d = ((a - this.angle + 540) % 360) - 180
      const crossed = (n: number) => Math.floor((this.angle + (d < 0 ? -1 : 0)) / n) !== Math.floor((this.angle + d + (d < 0 ? -1 : 0)) / n)
      if (crossed(45)) {
        platform.haptic('detent')
        audio.sound('tick', { vol: 2, rate: 0.7 })
      } else if (slow || crossed(3)) {
        platform.haptic('tick', 0.3)
        audio.sound('tick', { rate: 0.9 })
      }
    }
    if (p !== this.power) {
      const k = p / 100
      if (p === 0 || p === 100) {
        platform.haptic('limit')
        audio.sound('tick', { vol: 2.2, rate: 0.6 })
      } else if (Math.floor(p / 25) !== Math.floor(this.power / 25) || p % 25 === 0) {
        platform.haptic('detent')
        audio.sound('tick', { vol: 1.8, rate: 0.8 + k })
      } else if (slow || Math.floor(p / 2) !== Math.floor(this.power / 2)) {
        platform.haptic('tick', 0.2 + k * 0.8)
        audio.sound('tick', { rate: 0.8 + k })
      }
    }
  }

  selectWeapon(id: string) {
    if (!this.canAct) return
    this.weapon = id
    audio.play('equip')
    this.changed()
    this.syncAim()
  }

  cycleWeapon(dir: 1 | -1) {
    const list = this.state.tanks[this.state.turn].weapons
    if (!list.length) return
    const i = list.indexOf(this.weapon)
    this.selectWeapon(list[(i + dir + list.length) % list.length])
  }

  private syncAim() {
    if (!this.link || this.aimTimer !== null) return
    this.aimTimer = window.setTimeout(() => {
      this.aimTimer = null
      if (this.canAct && this.weapon) this.link!.aim(this.angle, this.power, this.weapon)
    }, 80)
  }

  remoteAim(seat: number, angle: number, power: number, weapon: string) {
    if (this.sim || seat !== this.state.turn) return
    this.angle = angle
    this.power = power
    if (weapon === this.weapon) this.aimChanged()
    else {
      this.weapon = weapon
      this.changed()
    }
  }

  move(dir: -1 | 1) {
    if (!this.canAct) return
    if (this.link) {
      this.link.move(dir, this.state.shots)
      return
    }
    if (moveTank(this.state, dir)) {
      audio.play('move', { pan: panAt(this.state.tanks[this.state.turn].x) })
      this.notice = ''
    } else this.flash("Can't move that way")
    this.changed()
  }

  flash(msg: string) {
    audio.play('deny')
    this.notice = msg
    this.changed()
    setTimeout(() => {
      if (this.notice === msg) {
        this.notice = ''
        this.changed()
      }
    }, 1800)
  }

  fire() {
    if (!this.canAct) return
    const shot = { weapon: this.weapon, angle: this.angle, power: this.power }
    if (validateShot(this.state, shot)) return
    if (this.link) {
      this.pending = true
      this.changed()
      this.pendingTimer = window.setTimeout(() => this.reject('Shot did not go through. Try again.'), 8000)
      this.link.fire(shot, this.state.shots)
      return
    }
    this.start(shot)
  }

  private start(shot: ShotInput) {
    this.angle = shot.angle
    this.power = shot.power
    this.weapon = shot.weapon
    this.shotHits = { hit: false, self: 0 }
    this.before = [this.state.tanks[0].score, this.state.tanks[1].score]
    try {
      this.sim = new ShotSim(this.state, shot)
    } catch (err) {
      console.error(err)
      this.sim = null
      if (!this.after) finishTurn(this.state)
      this.settle()
      return
    }
    this.changed()
  }

  /** Closes out a finished shot and starts the next turn. */
  private settle(force = false) {
    const sim = this.sim
    this.sim = null
    if (this.after) {
      if (force || stateHash(this.state) !== this.after.hash) this.state = restore(this.after.state)
      this.after = null
    }
    if (sim) this.onSettled?.({ seat: sim.owner, points: sim.total, self: this.shotHits.self, weapon: sim.def.id, before: this.before }, force)
    this.loadTurn()
    this.drain()
  }

  private step(sim: ShotSim) {
    try {
      sim.step()
    } catch (err) {
      console.error(err)
      sim.finish()
    }
  }

  /** Advance the simulation one fixed tick. */
  tick(): ShotSim | null {
    const sim = this.sim
    if (!sim) return null
    this.step(sim)
    this.tally(sim)
    if (sim.done) {
      this.closeStats(sim)
      this.settle()
    }
    return sim
  }

  private tally(sim: ShotSim) {
    for (const e of sim.events) {
      if (e.type !== 'score') continue
      if (e.points > 0) this.shotHits.hit = true
      else this.shotHits.self -= e.points
    }
  }

  private closeStats(sim: ShotSim) {
    const s = this.stats
    if (!this.state.practice) (s.log ??= []).push({ seat: sim.owner, points: sim.total })
    if (this.shotHits.hit) s.hits[sim.owner]++
    s.self[sim.owner] += this.shotHits.self
    if (sim.total > 0 && (!s.best || sim.total > s.best.points)) s.best = { points: sim.total, seat: sim.owner, weapon: sim.def.id }
  }

  remoteShot(shot: ShotInput, before: number, after: number, state: Snapshot) {
    this.queue.push({ kind: 'shot', shot, before, after, state })
    this.drain()
  }

  remoteState(state: Snapshot) {
    this.queue.push({ kind: 'state', state })
    this.drain()
  }

  private drain() {
    while (!this.sim && this.queue.length) {
      const q = this.queue.shift()!
      if (q.kind === 'state') {
        const sameTurn = q.state.shots === this.state.shots && q.state.seed === this.state.seed
        this.state = restore(q.state)
        if (sameTurn) {
          audio.play('move')
          this.changed()
        } else {
          this.clearPending()
          this.loadTurn()
        }
        continue
      }
      this.clearPending()
      if (stateHash(this.state) !== q.before || document.hidden) {
        this.state = restore(q.state)
        this.loadTurn()
        continue
      }
      this.after = { hash: q.after, state: q.state }
      this.start(q.shot)
    }
  }

  /** Finish any running animation immediately, e.g. when the tab is hidden. */
  skip() {
    if (!this.sim) return
    const sim = this.sim
    while (!sim.done) this.step(sim)
    this.tally(sim)
    this.closeStats(sim)
    this.settle(true)
  }

  replace(state: GameState) {
    this.clearCpu()
    this.sim = null
    this.queue = []
    this.after = null
    this.clearPending()
    this.state = state
    this.stats = emptyStats()
    this.loadTurn()
  }

  reject(message: string) {
    this.clearPending()
    this.flash(message)
  }
}
