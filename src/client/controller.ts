import { aiShot } from '../shared/ai'
import { moveTank, restore, stateHash, validateShot, type GameState, type ShotInput, type Snapshot } from '../shared/game'
import { Rng, clamp, normAngle } from '../shared/math'
import { ShotSim } from '../shared/sim'
import { audio } from './audio'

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
}

const emptyStats = (): MatchStats => ({ best: null, hits: [0, 0], self: [0, 0] })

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
  private aiTimer: number | null = null
  private rng = new Rng(Date.now() >>> 0)
  private aimTimer: number | null = null
  version = 0
  stats = emptyStats()
  private shotHits = { hit: false, self: 0 }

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

  private scheduleCpu() {
    if (!this.isCpuTurn || this.state.over || this.sim) return
    this.clearCpu()
    this.aiTimer = window.setTimeout(() => {
      this.aiTimer = null
      const shot = aiShot(this.state, this.cpuLevel!, this.rng)
      this.angle = shot.angle
      this.power = shot.power
      this.weapon = shot.weapon
      this.changed()
      this.aiTimer = window.setTimeout(() => {
        this.aiTimer = null
        this.start(shot)
      }, 600)
    }, 500)
  }

  private clearCpu() {
    if (this.aiTimer !== null) clearTimeout(this.aiTimer)
    this.aiTimer = null
  }

  dispose() {
    this.clearCpu()
    if (this.aimTimer !== null) clearTimeout(this.aimTimer)
  }

  resume() {
    if (this.aiTimer === null) this.scheduleCpu()
  }

  setAim(angle: number, power: number) {
    if (!this.canAct) return
    this.angle = normAngle(angle)
    this.power = clamp(Math.round(power), 0, 100)
    this.changed()
    this.syncAim()
  }

  selectWeapon(id: string) {
    if (!this.canAct) return
    this.weapon = id
    audio.play('click')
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
    this.weapon = weapon
    this.changed()
  }

  move(dir: -1 | 1) {
    if (!this.canAct) return
    if (this.link) {
      this.link.move(dir, this.state.shots)
      return
    }
    if (moveTank(this.state, dir)) {
      audio.play('move')
      this.notice = ''
    } else this.flash("Can't move that way")
    this.changed()
  }

  flash(msg: string) {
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
      this.link.fire(shot, this.state.shots)
      return
    }
    this.start(shot)
  }

  private start(shot: ShotInput) {
    this.angle = shot.angle
    this.power = shot.power
    this.weapon = shot.weapon
    this.sim = new ShotSim(this.state, shot)
    this.shotHits = { hit: false, self: 0 }
    this.changed()
  }

  /** Advance the simulation one fixed tick. */
  tick(): ShotSim | null {
    const sim = this.sim
    if (!sim) return null
    sim.step()
    this.tally(sim)
    if (sim.done) {
      this.closeStats(sim)
      this.sim = null
      if (this.after) {
        if (stateHash(this.state) !== this.after.hash) this.state = restore(this.after.state)
        this.after = null
      }
      if (this.state.over) audio.play('win')
      this.loadTurn()
      this.drain()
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
          this.pending = false
          this.loadTurn()
        }
        continue
      }
      this.pending = false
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
    this.sim.run()
    this.tally(this.sim)
    this.closeStats(this.sim)
    this.sim = null
    if (this.after) {
      this.state = restore(this.after.state)
      this.after = null
    }
    this.loadTurn()
    this.drain()
  }

  replace(state: GameState) {
    this.clearCpu()
    this.sim = null
    this.queue = []
    this.after = null
    this.pending = false
    this.state = state
    this.stats = emptyStats()
    this.loadTurn()
  }

  reject(message: string) {
    this.pending = false
    this.flash(message)
  }
}
