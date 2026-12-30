import { VOLLEYS, winner } from '../shared/game'
import { clamp, dirOf } from '../shared/math'
import type { Entity, ShotSim, SimEvent } from '../shared/sim'
import { weapon, type WeaponDef } from '../shared/weapons'
import { categoryOf, isTracer } from './armory'
import { audio, panAt, type Sfx } from './audio'
import type { MatchController, ShotResult } from './controller'
import { TEAM } from './gfx/biome'
import { WEATHER_GRADE, WEATHER_NAME, rayFan, type Weather } from './gfx/spectacle'
import { platform, type HapticTexture } from './platform'
import type { Renderer } from './renderer'
import { settings } from './settings'
import type { Loop } from './sound/sfx'

export interface Callout {
  id: number
  kind: 'intro' | 'turn' | 'hit' | 'great' | 'bad' | 'miss' | 'final' | 'end' | 'weapon'
  title: string
  sub?: string
  color: string
  /** Milliseconds on screen. */
  ms: number
}

export interface Stage {
  /** Wrapper around the scene canvases, moved by the camera. */
  cam: HTMLElement
  grade: HTMLElement
  rays: HTMLElement
  glow: HTMLElement
  hurt: HTMLElement
}

const WEATHER_SOUND: Partial<Record<Weather, Loop>> = { rain: 'rain', storm: 'rain', blizzard: 'wind', sand: 'wind', ash: 'lava' }

function launchSound(def: WeaponDef): Sfx {
  const cat = categoryOf(def)
  const look = def.spec?.flight.look
  if (cat === 'Energy') return 'charge'
  if (cat === 'Homing' || look === 'missile' || def.kind === 'cruiser') return 'rocket'
  if (cat === 'Terrain' || cat === 'Utility' || look === 'roller' || look === 'bomb') return 'thump'
  return 'cannon'
}

const praise = (n: number) => (n >= 100 ? 'Devastating!' : n >= 60 ? 'Massive hit!' : n >= 35 ? 'Great shot!' : n >= 15 ? 'Direct hit' : 'Nice hit')

/**
 * Stages a battle: turns simulation events into sound, touch, camera moves,
 * slow motion and callouts. It never changes the outcome of a shot.
 */
export class Director {
  private seed = -1
  private id = 0
  private timers: number[] = []
  private zoom = 1
  private zoomGoal = 1
  private fx = 0
  private fy = 0
  private gx = 0
  private gy = 0
  private kickX = 0
  private kickY = 0
  private punch = 0
  private moved = false
  private freeze = 0
  private slow = 0
  private slowUsed = false
  private stopUsed = 0
  private glow = 0
  private hurt = 0
  private owner = 0
  private def: WeaponDef | null = null
  private launch = { x: 0, y: 0 }
  private hits = 0
  private gained = 0
  private tier = 0
  private lastBoom = 0
  private lastBeam = 0
  private beamUntil = 0
  private fieldUntil = 0
  private fieldKind: HapticTexture = 'dig'
  private looping: Loop | null = null
  private nearest = Infinity
  private clock = 0
  private beat = 0
  private wind = 0
  private ended = false

  constructor(private ctl: MatchController, private r: Renderer, private stage: Stage, private say: (c: Callout) => void, private finale: (on: boolean) => void) {
    r.cue = (name, v, x = 480) => {
      if (name === 'thunder') audio.sound('thunder', { delay: v })
      else if (name === 'firework') audio.sound('firework', { pan: panAt(v), vol: 0.5 })
      else if (name === 'land') audio.play('land', { pan: panAt(x), vol: 0.4 + v * 0.6 })
      else audio.play('crumble', { pan: panAt(x), vol: Math.min(1, 0.5 + v * 0.2) })
    }
    ctl.onSettled = (res, skipped) => this.settled(res, skipped)
  }

  dispose() {
    this.clear()
    this.ctl.onSettled = null
    this.r.cue = null
    this.quiet()
    audio.scene(null)
  }

  private clear() {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
  }

  private later(ms: number, fn: () => void) {
    this.timers.push(window.setTimeout(fn, ms))
  }

  private call(kind: Callout['kind'], title: string, color: string, ms = 1500, sub?: string) {
    this.say({ id: ++this.id, kind, title, sub, color, ms })
  }

  /** The seat this device plays for, or null in Pass & Play. */
  private get me(): number | null {
    return this.ctl.link ? this.ctl.link.seat : this.ctl.cpuLevel !== null ? 0 : null
  }

  private get motion() {
    return settings().motion
  }

  private begin() {
    const s = this.ctl.state
    this.clear()
    this.seed = s.seed
    this.ended = false
    this.wind = s.wind
    this.finale(false)
    const b = this.r.scene
    const w = this.r.weather
    this.stage.grade.style.background = WEATHER_GRADE[w] ?? 'none'
    this.stage.rays.replaceChildren()
    if (w === 'rays') {
      const fan = rayFan(b.glow)
      this.stage.rays.append(fan)
    }
    this.stage.rays.style.display = w === 'rays' ? '' : 'none'
    audio.scene(b.id, WEATHER_SOUND[w])
    this.pace()
    if (s.over) {
      this.ended = true
      return
    }
    if (s.shots === 0) {
      this.zoom = this.motion ? 1.22 : 1
      const t = s.tanks[s.turn]
      this.focus(t.x, t.y)
      this.call('intro', b.name, '#ffd27a', 2400, WEATHER_NAME[w] || (s.practice ? 'Target Practice' : `${s.tanks[0].name} vs ${s.tanks[1].name}`))
      audio.play('start')
      this.later(2300, () => !this.ctl.sim && this.ctl.state.shots === 0 && this.turn())
    } else this.later(300, () => this.turn())
  }

  private pace() {
    const s = this.ctl.state
    if (s.practice) return audio.setEnergy(0.4)
    const left = VOLLEYS * 2 - s.shots
    const close = Math.abs(s.tanks[0].score - s.tanks[1].score) < 60
    audio.setEnergy(left <= 2 ? 1 : left <= 6 ? 0.85 : 0.4 + (s.shots / 20) * 0.4 + (close && s.shots > 6 ? 0.1 : 0))
  }

  private turn() {
    const s = this.ctl.state
    if (s.over || this.ctl.sim) return
    this.r.announce(s.turn)
    if (s.practice) return
    const left = VOLLEYS * 2 - s.shots
    const t = s.tanks[s.turn]
    const mine = this.me === null || this.me === s.turn
    const who = this.me === null ? `${t.name}'s turn` : mine ? 'Your turn' : `${t.name} is aiming`
    if (left === 2) {
      this.call('final', 'Final volley', '#ff5a4a', 2000, who)
      audio.play('final')
    } else if (left === 1) {
      this.call('final', 'Last shot', '#ff5a4a', 1600, who)
      audio.play(mine ? 'turn' : 'enemy')
    } else {
      this.call('turn', who, TEAM[s.turn], 1300)
      audio.play(mine ? 'turn' : 'enemy')
    }
    if (s.wind !== this.wind && Math.abs(s.wind) >= 4) audio.sound('gust', { pan: Math.sign(s.wind) * 0.5 })
    this.wind = s.wind
  }

  private focus(x: number, y: number) {
    const p = this.r.toScreen(x, y)
    this.gx = p.x
    this.gy = p.y
    if (!this.moved) {
      this.fx = p.x
      this.fy = p.y
    }
  }

  private light(x: number, y: number, color: string, a: number) {
    if (a < this.glow) return
    const p = this.r.toScreen(x, y)
    this.stage.glow.style.background = `radial-gradient(circle at ${p.x}px ${p.y}px, ${color}, transparent 65%)`
    this.glow = a
  }

  /** Freezes or slows the simulation briefly. Online matches keep real time. */
  private hold(ms: number) {
    if (this.ctl.link || !this.motion || this.stopUsed > 250) return
    this.freeze = Math.max(this.freeze, ms)
    this.stopUsed += ms
  }

  handle(events: SimEvent[]) {
    const s = this.ctl.state
    const fired = events.some((e) => e.type === 'fire')
    for (const e of events) {
      switch (e.type) {
        case 'fire': {
          this.clear()
          this.owner = e.tank
          this.def = weapon(e.weapon)
          this.launch = { x: e.x, y: e.y }
          this.hits = this.gained = this.tier = this.stopUsed = 0
          this.slowUsed = false
          this.nearest = Infinity
          const t = s.tanks[e.tank]
          const mine = this.me === null || this.me === e.tank
          platform.haptic('fire', (mine ? 0.5 : 0.25) + t.power / 200)
          const d = dirOf(t.angle)
          this.kickX -= d.x * 5
          this.kickY -= d.y * 5
          this.punch = Math.max(this.punch, 0.012)
          this.focus(e.x, e.y)
          this.light(e.x, e.y, '#ffb347', 0.18)
          this.call('weapon', this.def.name, TEAM[e.tank], 1400)
          break
        }
        case 'sound': {
          const pan = panAt(fired ? this.launch.x : this.where())
          if (e.name === 'whistle') {
            // A live whistle follows the shell; only sky strikes keep the canned one.
            const kind = this.def?.spec?.flight.kind ?? 'arc'
            if (fired && kind === 'arc') break
            audio.play(fired && kind === 'self' ? 'rocket' : 'whistle', { pan })
          } else if (e.name === 'cannon') {
            const snd = this.def ? launchSound(this.def) : 'cannon'
            const heavy = clamp((this.def?.radius ?? 30) / 60, 0, 1)
            audio.play(snd, { pan, rate: 1.12 - heavy * 0.25, vol: 0.75 + heavy * 0.25 })
          } else {
            if (e.name === 'sniper' || e.name === 'zap') this.lastBeam = this.clock
            audio.play(e.name, { pan })
          }
          break
        }
        case 'explode': {
          if (!Number.isFinite(e.x + e.y)) break
          const foe = s.tanks[1 - this.owner]
          if (Math.hypot(e.x - this.launch.x, e.y - this.launch.y) > 60) this.nearest = Math.min(this.nearest, Math.hypot(e.x - foe.x, e.y - foe.y) - e.r)
          if (this.clock - this.lastBoom >= 70 || e.r >= 40) {
            audio.explode(e.r, e.style, e.x)
            this.lastBoom = this.clock
          }
          if (e.r >= 24 && e.style !== 'dirt' && e.style !== 'tiny') {
            const k = clamp(e.r / 80, 0, 1)
            this.punch = Math.max(this.punch, 0.015 + k * 0.045)
            this.focus(e.x, e.y)
            const night = this.r.scene.moon || this.r.scene.stars
            this.light(e.x, e.y, e.style === 'fire' || e.style === 'nuke' ? '#ff9a3c' : e.color, (night ? 0.4 : 0.22) * (0.5 + k * 0.5))
            if (e.r >= 45) this.hold(40 + k * 50)
          }
          if (e.style === 'nuke') {
            this.hold(120)
            this.punch = 0.08
          }
          break
        }
        case 'score': {
          const victim = e.tank
          const hurting = this.me === null ? e.points < 0 : victim === this.me
          if (hurting) {
            this.hurt = Math.min(1, this.hurt + 0.35 + Math.abs(e.points) / 40)
            audio.sound('hurt', { pan: panAt(e.x) })
            platform.haptic('hurt')
          }
          if (e.points > 0) {
            this.hits++
            this.gained += e.points
            if (!hurting) {
              audio.sound('hit', { pan: panAt(e.x), vol: clamp(0.5 + e.points / 50, 0.5, 1) })
              audio.score(e.x)
              platform.haptic('hit', clamp(e.points / 50, 0.3, 1))
            }
            if (e.points >= 20) {
              this.hold(50 + Math.min(70, e.points))
              this.punch = Math.max(this.punch, 0.05)
              this.focus(e.x, e.y)
            }
            if (this.gained >= 60 && this.tier < 2) {
              this.tier = 2
              this.call('great', praise(this.gained), '#ffc94a', 1600)
              if (!hurting) audio.play('big')
              if (!this.ctl.link && this.motion) this.slow = 500
            } else if (this.hits === 5 && this.tier < 1) {
              this.tier = 1
              this.call('hit', 'Combo!', '#7dffa8', 1100)
              if (!hurting) audio.sound('combo')
            }
          }
          break
        }
        case 'beam':
          this.beamUntil = this.clock + 250
          if (this.clock - this.lastBeam > 150) {
            this.lastBeam = this.clock
            const pan = panAt(e.x1)
            if (e.style === 'laser') audio.play('laser', { pan })
            else if (e.style === 'zap') audio.play('zap', { pan })
            else if (e.style === 'sniper') audio.play('sniper', { pan })
            else audio.play('dirt', { pan })
          }
          break
        case 'field':
          this.fieldUntil = this.clock + Math.min(4000, e.life * 16)
          this.fieldKind = e.kind === 'quake' || e.kind === 'grind' ? 'dig' : e.kind === 'cloud' ? 'burn' : 'beam'
          audio.play(e.kind === 'wave' ? 'splash' : e.kind === 'nova' ? 'charge' : e.kind === 'quake' || e.kind === 'grind' ? 'rumble' : 'whoosh', { pan: panAt(e.x) })
          break
        case 'dirt':
          audio.play('dirt', { pan: panAt(e.x) })
          break
        case 'web':
          audio.play('pop', { pan: panAt(e.x) })
          break
        case 'tracer':
          audio.sound('star', { pan: panAt(e.x) })
          platform.haptic('detent')
          break
        default: {
          const never: never = e
          void never
        }
      }
    }
  }

  private lead(sim: ShotSim | null): Entity | null {
    if (!sim) return null
    for (const e of sim.entities) if (!e.hidden && !e.dead && Number.isFinite(e.x + e.y)) return e
    return null
  }

  private where() {
    return this.lead(this.ctl.sim)?.x ?? this.launch.x
  }

  private quiet() {
    if (this.looping) audio.loop('shot', this.looping, 0)
    this.looping = null
    platform.texture('flight', 0)
  }

  private follow(sim: ShotSim) {
    const e = this.lead(sim)
    const s = this.ctl.state
    const foe = s.tanks[sim.enemy]
    let loop: Loop | null = null
    let tex: HapticTexture = 'flight'
    let level = 0
    let vol = 0
    let rate = 1
    let x = this.launch.x
    if (e) {
      x = e.x
      const speed = Math.hypot(e.vx, e.vy)
      const dist = Math.hypot(e.x - foe.x, e.y - foe.y)
      const near = clamp(1 - dist / 320, 0, 1)
      if (e.look === 'worm' || (e.y > 0 && s.terrain.solid(e.x, e.y))) {
        loop = 'burn'
        tex = 'dig'
        vol = 0.3
        rate = 0.6
        level = 0.7
      } else if (e.look === 'fire') {
        loop = 'burn'
        tex = 'burn'
        vol = 0.22
        level = 0.5
      } else if (e.look === 'zap' || e.look === 'spark') {
        loop = 'hum'
        tex = 'beam'
        vol = 0.1
        level = 0.4
      } else if (speed > 1.5 && e.look !== 'bullet') {
        loop = 'flight'
        vol = 0.05 + near * 0.07
        rate = clamp(1.5 - e.vy * 0.07, 0.7, 2.2)
        // Tension builds as the shell closes in.
        level = e.vy > -1 ? 0.12 + near * near * 0.7 : 0
        // The camera leans in on a shell about to land.
        if (near > 0.3 && e.vy > 0 && this.hits === 0) {
          this.zoomGoal = 1 + (near - 0.3) * 0.12
          this.focus(foe.x, foe.y - 20)
        }
        const last = !s.practice && s.shots >= VOLLEYS * 2 - 2
        if (last && !this.slowUsed && dist < 110 && e.vy > 0 && !this.ctl.link && this.motion) {
          this.slowUsed = true
          this.slow = 700
        }
      }
    }
    if (!loop && this.clock < this.beamUntil) {
      loop = 'hum'
      tex = 'beam'
      vol = 0.08
      level = 0.6
    } else if (!loop && this.clock < this.fieldUntil) {
      tex = this.fieldKind
      loop = tex === 'beam' ? 'hum' : 'burn'
      vol = tex === 'beam' ? 0.08 : 0.2
      rate = 0.7
      level = 0.6
    }
    if (loop) {
      audio.loop('shot', loop, vol, rate, x)
      this.looping = loop
    } else if (this.looping) {
      audio.loop('shot', this.looping, 0)
      this.looping = null
    }
    platform.texture(tex, level)
  }

  private settled(res: ShotResult, skipped: boolean) {
    this.quiet()
    this.beamUntil = this.fieldUntil = 0
    this.freeze = this.slow = 0
    const s = this.ctl.state
    this.pace()
    if (s.over) return this.end(skipped)
    if (skipped) return
    const def = weapon(res.weapon)
    const mine = this.me === null || this.me === res.seat
    const col = TEAM[res.seat]
    const was = Math.sign(res.before[res.seat] - res.before[1 - res.seat])
    const now = Math.sign(s.tanks[res.seat].score - s.tanks[1 - res.seat].score)
    let wait = 500
    if (res.points > 0) {
      const lead = !s.practice && was <= 0 && now > 0 && s.shots > 2
      const great = res.points >= 60
      this.call(great ? 'great' : 'hit', `+${res.points}`, great ? '#ffc94a' : col, 1400, lead ? (this.me === null ? `${s.tanks[res.seat].name} takes the lead` : mine ? 'You take the lead!' : `${s.tanks[res.seat].name} takes the lead`) : praise(res.points))
      if (lead && mine) audio.sound('lead')
      wait = 1300
    } else if (res.points < 0) {
      this.call('bad', 'Friendly fire!', '#ff6b6b', 1300, `${res.points}`)
      wait = 1200
    } else if (!def.utility && !isTracer(def) && categoryOf(def) !== 'Terrain') {
      this.call('miss', this.nearest < 40 ? 'So close!' : 'Miss', '#c8d0dc', 1000)
      if (mine) audio.sound('miss')
      wait = 900
    }
    this.later(wait, () => this.turn())
  }

  private end(skipped: boolean) {
    if (this.ended) return
    this.ended = true
    this.clear()
    const s = this.ctl.state
    const w = winner(s)
    audio.endScore()
    const lost = w !== null && this.me !== null && w !== this.me
    const snd: Sfx = w === null ? 'draw' : lost ? 'lose' : 'win'
    if (skipped) {
      audio.play(snd)
      return
    }
    this.r.champion = w
    if (!lost) this.r.show.celebrate(w)
    if (this.ctl.link) {
      audio.play(snd)
      return
    }
    if (w !== null) {
      this.focus(s.tanks[w].x, s.tanks[w].y - 20)
      this.zoomGoal = 1.08
    }
    this.finale(true)
    this.call('end', w === null ? 'Draw' : this.me === null ? `${s.tanks[w].name} wins` : lost ? 'Defeat' : 'Victory!', w === null ? '#ffffff' : lost ? '#ff6b6b' : '#ffd166', 3000, `${s.tanks[0].score} – ${s.tanks[1].score}`)
    audio.play(snd)
    this.later(3100, () => this.finale(false))
  }

  /** Advances the staging and returns the simulation's time scale. */
  frame(dt: number) {
    this.clock += dt
    const s = this.ctl.state
    if (s.seed !== this.seed || (!s.over && this.ended)) return 1
    const k = dt / 16.67
    this.zoomGoal = this.ended && this.r.champion !== null ? this.zoomGoal : 1
    if (this.ctl.sim) this.follow(this.ctl.sim)
    else if (!s.over && !s.practice && s.shots >= VOLLEYS * 2 - 2 && this.ctl.canAct) {
      this.beat -= dt
      if (this.beat <= 0) {
        this.beat = 1300
        platform.haptic('heartbeat')
      }
    }

    let scale = 1
    if (this.freeze > 0) {
      this.freeze -= dt
      scale = 0
    } else if (this.slow > 0) {
      this.slow -= dt
      scale = this.slow > 200 ? 0.35 : 0.35 + (1 - this.slow / 200) * 0.65
    }

    if (this.glow > 0) {
      this.glow = this.glow < 0.01 ? 0 : this.glow * 0.9 ** k
      this.stage.glow.style.opacity = this.glow.toFixed(3)
    }
    if (this.hurt > 0) {
      this.hurt = this.hurt < 0.01 ? 0 : this.hurt * 0.93 ** k
      this.stage.hurt.style.opacity = this.hurt.toFixed(3)
    }
    if (this.r.weather === 'rays') {
      const sun = this.r.sunAt
      this.stage.rays.style.transform = `translate(${sun.sx.toFixed(1)}px, ${sun.sy.toFixed(1)}px)`
    }
    this.camera(k)
    return scale
  }

  /** Silences anything that was mid-flight when the menu opened. */
  pause() {
    this.quiet()
  }

  /** Starts staging once the scene has drawn its first frame. */
  after() {
    const s = this.ctl.state
    if (s.seed === this.seed && (s.over || !this.ended)) return
    this.begin()
    this.camera(1)
  }

  /** Moves the composited scene, which costs the renderer nothing. */
  private camera(k: number) {
    const el = this.stage.cam
    if (!this.motion) {
      this.zoom = 1
      this.punch = this.kickX = this.kickY = 0
    }
    const ease = 1 - 0.85 ** k
    this.fx += (this.gx - this.fx) * ease
    this.fy += (this.gy - this.fy) * ease
    this.zoom += (this.zoomGoal - this.zoom) * (1 - 0.95 ** k)
    this.punch *= 0.88 ** k
    this.kickX *= 0.8 ** k
    this.kickY *= 0.8 ** k
    const kick = Math.max(Math.abs(this.kickX), Math.abs(this.kickY))
    if (Math.abs(this.zoom - 1) < 0.001 && this.zoomGoal === 1 && this.punch < 0.001 && kick < 0.1) {
      this.zoom = 1
      if (this.moved) el.style.transform = ''
      this.moved = false
      return
    }
    const w = el.clientWidth
    const h = el.clientHeight
    const z = Math.max(this.zoom + this.punch, 1 + (kick * 2.2) / Math.min(w, h))
    // Zoom about the focus, never exposing an edge.
    const tx = clamp(this.fx * (1 - z) + this.kickX, w * (1 - z), 0)
    const ty = clamp(this.fy * (1 - z) + this.kickY, h * (1 - z), 0)
    el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${z.toFixed(4)})`
    this.moved = true
  }
}
