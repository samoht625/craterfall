import { BARREL, pivot, type GameState, type Tank } from '../shared/game'
import { Rng, dirOf } from '../shared/math'
import { GRAVITY, WIND_ACCEL, launchSpeed, type Entity, type ShotSim, type SimEvent } from '../shared/sim'
import { DIRT, EMPTY, H, SCORCH, W } from '../shared/terrain'
import { audio } from './audio'

export const TEAM = ['#f97316', '#38bdf8']
const TEAM_DARK = ['#9a3412', '#075985']
const TEAM_LIGHT = ['#fdba74', '#bae6fd']

type RGB = [number, number, number]
interface Biome {
  sky: [string, string, string]
  sun: string
  far: string
  near: string
  cloud: string
  stars: boolean
  crust: RGB
  soil: RGB[]
  rock: RGB
}

const BIOMES: Biome[] = [
  { sky: ['#2f7fe0', '#7cc4f5', '#d8f1ff'], sun: '#fff7d6', far: '#8fb8d8', near: '#5f8fa8', cloud: '#ffffff', stars: false, crust: [92, 184, 72], soil: [[150, 102, 62], [128, 86, 54], [166, 118, 72]], rock: [104, 96, 92] },
  { sky: ['#3b2a6b', '#d9605a', '#fbbf6a'], sun: '#ffe2a0', far: '#a35a78', near: '#6e3d62', cloud: '#ffd2b8', stars: false, crust: [232, 196, 120], soil: [[196, 140, 84], [176, 118, 70], [210, 160, 98]], rock: [140, 92, 70] },
  { sky: ['#0b1030', '#26306b', '#6a4c93'], sun: '#e8ecff', far: '#3b3f78', near: '#262a55', cloud: '#a0aae6', stars: true, crust: [236, 244, 255], soil: [[96, 104, 132], [82, 90, 118], [110, 118, 146]], rock: [62, 66, 88] },
  { sky: ['#1f9e9a', '#8fdcc4', '#f3f7d0'], sun: '#ffffff', far: '#86c2b0', near: '#4f9a86', cloud: '#ffffff', stars: false, crust: [140, 200, 60], soil: [[120, 84, 70], [104, 72, 62], [138, 98, 80]], rock: [90, 80, 84] },
]

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  color: string
  g: number
  kind: 'dot' | 'smoke' | 'shard' | 'clod'
}
interface Flash {
  x: number
  y: number
  r: number
  life: number
  max: number
  color: string
}
interface Popup {
  x: number
  y: number
  points: number
  life: number
  tank: number
}
interface Beam {
  x0: number
  y0: number
  x1: number
  y1: number
  life: number
  max: number
  color: string
  style: 'zap' | 'dirt' | 'sniper'
}

export interface View {
  state: GameState
  sim: ShotSim | null
  aim: { angle: number; power: number } | null
  showArc: boolean
}

export class Renderer {
  private ctx: CanvasRenderingContext2D
  private terrainCanvas = document.createElement('canvas')
  private tctx: CanvasRenderingContext2D
  private img: ImageData
  private base = new Uint8ClampedArray(W * H * 3)
  private crustDepth = new Int16Array(W)
  private seed = -1
  private biome = BIOMES[0]
  private bg = document.createElement('canvas')
  private cloud = document.createElement('canvas')
  private clouds: { x: number; y: number; s: number; v: number }[] = []
  private particles: Particle[] = []
  private flashes: Flash[] = []
  private popups: Popup[] = []
  private beams: Beam[] = []
  private webs: Flash[] = []
  private shake = 0
  private recoil = [0, 0]
  private hit = [0, 0]
  private tilt = [0, 0]
  private time = 0
  scale = 1
  offsetY = 0
  offsetX = 0

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!
    this.terrainCanvas.width = W
    this.terrainCanvas.height = H
    this.tctx = this.terrainCanvas.getContext('2d')!
    this.img = this.tctx.createImageData(W, H)
    this.bg.width = W
    this.bg.height = H
    this.cloud.width = 120
    this.cloud.height = 60
  }

  resize(cw: number, ch: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    this.canvas.width = Math.max(1, Math.round(cw * dpr))
    this.canvas.height = Math.max(1, Math.round(ch * dpr))
    this.scale = Math.min(cw / W, ch / H)
    this.offsetX = (cw - W * this.scale) / 2
    this.offsetY = ch - H * this.scale
  }

  toWorld(cx: number, cy: number) {
    return { x: (cx - this.offsetX) / this.scale, y: (cy - this.offsetY) / this.scale }
  }

  private setup(state: GameState) {
    this.seed = state.seed
    const rng = new Rng(state.seed ^ 0xabcdef)
    this.biome = BIOMES[rng.int(BIOMES.length)]
    const b = this.biome
    const ph = rng.range(0, 6)
    for (let x = 0; x < W; x++) this.crustDepth[x] = state.terrain.surface(x)
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const band = y + Math.sin(x * 0.012 + ph) * 14 + Math.sin(x * 0.041 + ph * 2) * 4
        const layer = Math.floor(band / 22)
        const depth = Math.min(1, Math.max(0, (y - this.crustDepth[x]) / 260))
        const s = b.soil[((layer % 3) + 3) % 3]
        let h = Math.imul(x >> 1, 0x27d4eb2d) ^ Math.imul(y >> 1, 0x165667b1)
        h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
        h ^= h >>> 13
        const n = ((h & 255) / 255 - 0.5) * 14
        const i = (y * W + x) * 3
        for (let k = 0; k < 3; k++) this.base[i + k] = (s[k] + (b.rock[k] - s[k]) * depth) * (1 - depth * 0.25) + n
      }
    }
    this.paintTerrain(state, 0, 0, W - 1, H - 1)
    state.terrain.dirty = null
    this.paintBackground(rng)
    this.clouds = Array.from({ length: 7 }, () => ({ x: rng.range(0, W), y: rng.range(-200, 200), s: rng.range(0.6, 1.5), v: rng.range(0.05, 0.18) }))
    this.particles = []
    this.flashes = []
    this.popups = []
    this.beams = []
    this.webs = []
  }

  private paintBackground(rng: Rng) {
    const c = this.bg.getContext('2d')!
    const b = this.biome
    c.clearRect(0, 0, W, H)
    const cc = this.cloud.getContext('2d')!
    cc.clearRect(0, 0, 120, 60)
    cc.fillStyle = b.cloud
    cc.beginPath()
    cc.ellipse(60, 40, 50, 12, 0, 0, Math.PI * 2)
    cc.moveTo(70, 30)
    cc.arc(52, 30, 18, 0, Math.PI * 2)
    cc.moveTo(92, 34)
    cc.arc(78, 34, 14, 0, Math.PI * 2)
    cc.fill()
    if (b.stars) {
      c.fillStyle = 'rgba(255,255,255,0.8)'
      for (let i = 0; i < 120; i++) c.fillRect(rng.range(0, W), rng.range(0, H * 0.6), rng.range(0.8, 2), rng.range(0.8, 2))
    }
    const sx = rng.range(150, W - 150)
    const sy = rng.range(70, 160)
    const glow = c.createRadialGradient(sx, sy, 10, sx, sy, 140)
    glow.addColorStop(0, b.sun)
    glow.addColorStop(0.2, b.sun + '88')
    glow.addColorStop(1, b.sun + '00')
    c.fillStyle = glow
    c.fillRect(0, 0, W, H)
    c.fillStyle = b.sun
    c.beginPath()
    c.arc(sx, sy, 30, 0, Math.PI * 2)
    c.fill()
    const ridge = (color: string, base: number, amp: number, f: number) => {
      const p = rng.range(0, 10)
      c.fillStyle = color
      c.beginPath()
      c.moveTo(0, H)
      for (let x = 0; x <= W; x += 8) c.lineTo(x, base - Math.abs(Math.sin(x * f + p)) * amp - Math.sin(x * f * 3.1 + p) * amp * 0.25)
      c.lineTo(W, H)
      c.fill()
    }
    ridge(b.far, 400, 130, 0.006)
    ridge(b.near, 450, 90, 0.011)
  }

  private paintTerrain(state: GameState, x0: number, y0: number, x1: number, y1: number) {
    x0 = Math.max(0, x0 - 3)
    y0 = Math.max(0, y0 - 3)
    x1 = Math.min(W - 1, x1 + 3)
    y1 = Math.min(H - 1, y1 + 8)
    const d = state.terrain.data
    const out = this.img.data
    const crust = this.biome.crust
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x
        const o = i * 4
        const v = d[i]
        if (v === EMPTY) {
          out[o + 3] = 0
          continue
        }
        let r = this.base[i * 3]
        let g = this.base[i * 3 + 1]
        let b = this.base[i * 3 + 2]
        const edge = (y > 0 && d[i - W] === EMPTY) || (y < H - 1 && d[i + W] === EMPTY) || (x > 0 && d[i - 1] === EMPTY) || (x < W - 1 && d[i + 1] === EMPTY)
        if (v === DIRT) {
          r = r * 0.55 + 70
          g = g * 0.55 + 45
          b = b * 0.55 + 25
        } else if (v === SCORCH) {
          r *= 0.45
          g *= 0.4
          b *= 0.38
        } else if (y - this.crustDepth[x] < 6 && y >= this.crustDepth[x]) {
          const f = (y - this.crustDepth[x]) / 6
          r = crust[0] * (1 - f * 0.3)
          g = crust[1] * (1 - f * 0.3)
          b = crust[2] * (1 - f * 0.3)
        }
        if (edge) {
          const top = y > 0 && d[i - W] === EMPTY
          const k = top ? 1.25 : 0.7
          r *= k
          g *= k
          b *= k
        }
        out[o] = r
        out[o + 1] = g
        out[o + 2] = b
        out[o + 3] = 255
      }
    }
    this.tctx.putImageData(this.img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1)
  }

  handle(events: SimEvent[]) {
    for (const e of events) {
      switch (e.type) {
        case 'fire':
          this.recoil[e.tank] = 1
          this.flashes.push({ x: e.x, y: e.y, r: 10, life: 8, max: 8, color: '#fde68a' })
          for (let i = 0; i < 6; i++) this.puff(e.x, e.y)
          break
        case 'explode': {
          const { x, y, r, style } = e
          const color = style === 'ice' ? '#e0f2fe' : style === 'electric' ? '#93c5fd' : style === 'dirt' ? '#d6a46b' : style === 'plasma' ? e.color : '#fdba74'
          this.flashes.push({ x, y, r: Math.max(6, r), life: 22, max: 22, color })
          const n = Math.min(26, 4 + Math.floor(r / 2))
          for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2
            const s = Math.random() * (1 + r / 14)
            const kind = style === 'ice' ? 'shard' : i % 3 === 0 || style === 'dirt' ? 'clod' : 'dot'
            this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1.5, life: 30 + Math.random() * 30, max: 60, size: 1 + Math.random() * 2.2, color: kind === 'clod' ? '#8b5a2b' : color, g: 0.12, kind })
          }
          if (style !== 'ice' && style !== 'tiny') for (let i = 0; i < Math.min(8, r / 6); i++) this.puff(x + (Math.random() - 0.5) * r, y + (Math.random() - 0.5) * r)
          this.shake = Math.min(10, this.shake + r / 10)
          audio.explode(r)
          break
        }
        case 'score': {
          this.hit[e.tank] = 1
          const last = this.popups.find((p) => p.tank === e.tank && p.life > 50)
          if (last) {
            last.points += e.points
            last.life = 70
          } else this.popups.push({ x: e.x, y: e.y, points: e.points, life: 70, tank: e.tank })
          if (e.points > 0) audio.play('score')
          break
        }
        case 'beam': {
          const max = e.style === 'dirt' ? 30 : e.style === 'zap' ? 24 : 16
          this.beams.push({ ...e, life: max, max })
          if (e.style === 'dirt') for (let i = 0; i < 30; i++) {
            const f = Math.random()
            this.particles.push({ x: e.x0 + (e.x1 - e.x0) * f, y: e.y0 + (e.y1 - e.y0) * f, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 3, life: 40, max: 40, size: 2, color: '#a16207', g: 0.12, kind: 'clod' })
          }
          break
        }
        case 'web':
          this.webs.push({ x: e.x, y: e.y, r: e.r, life: 50, max: 50, color: '#fff' })
          break
        case 'dirt':
          for (let i = 0; i < 12; i++) this.particles.push({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 4, vy: -Math.random() * 3, life: 35, max: 35, size: 2, color: '#a16207', g: 0.12, kind: 'clod' })
          break
        case 'sound':
          audio.play(e.name)
          break
        case 'tracer':
          this.flashes.push({ x: e.x, y: e.y, r: 6, life: 12, max: 12, color: '#22d3ee' })
          break
        default: {
          const never: never = e
          void never
        }
      }
    }
  }

  private puff(x: number, y: number) {
    this.particles.push({ x, y, vx: (Math.random() - 0.5) * 0.8, vy: -0.3 - Math.random() * 0.5, life: 50, max: 50, size: 5 + Math.random() * 6, color: 'rgba(80,80,90,0.35)', g: -0.005, kind: 'smoke' })
  }

  frame(view: View) {
    const { state, sim } = view
    if (state.seed !== this.seed) this.setup(state)
    const dirty = state.terrain.dirty
    if (dirty) {
      this.paintTerrain(state, dirty.x0, dirty.y0, dirty.x1, dirty.y1)
      state.terrain.dirty = null
    }
    this.time++
    const c = this.ctx
    const dpr = this.canvas.width / (this.canvas.clientWidth || 1)
    c.setTransform(1, 0, 0, 1, 0, 0)
    const top = dpr * this.offsetY
    const sky = c.createLinearGradient(0, 0, 0, this.canvas.height)
    sky.addColorStop(0, this.biome.sky[0])
    sky.addColorStop(Math.min(1, (top + dpr * this.scale * H * 0.55) / this.canvas.height), this.biome.sky[1])
    sky.addColorStop(1, this.biome.sky[2])
    c.fillStyle = sky
    c.fillRect(0, 0, this.canvas.width, this.canvas.height)
    const sx = this.shake ? (Math.random() - 0.5) * this.shake : 0
    const sy = this.shake ? (Math.random() - 0.5) * this.shake : 0
    this.shake *= 0.86
    if (this.shake < 0.2) this.shake = 0
    const k = dpr * this.scale
    c.setTransform(k, 0, 0, k, dpr * this.offsetX + sx * k, dpr * this.offsetY + sy * k)

    c.drawImage(this.bg, 0, 0)
    c.globalAlpha = this.biome.stars ? 0.35 : 0.8
    for (const cl of this.clouds) {
      cl.x += cl.v + state.wind * 0.02
      if (cl.x > W + 100) cl.x = -100
      if (cl.x < -100) cl.x = W + 100
      c.drawImage(this.cloud, cl.x - 60 * cl.s, cl.y - 30 * cl.s, 120 * cl.s, 60 * cl.s)
    }
    c.globalAlpha = 1

    c.imageSmoothingEnabled = true
    c.drawImage(this.terrainCanvas, 0, 0)

    for (let i = 0; i < 2; i++) this.drawTank(state, i, view)

    if (view.aim && view.showArc && !sim && !state.over) this.drawArc(state, view.aim)
    if (!sim) this.drawHints(state)

    if (sim) for (const e of sim.entities) this.drawEntity(e)
    this.drawFx()

    // Shade the margins outside the playfield.
    if (this.offsetX > 1) {
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.fillStyle = 'rgba(2,6,23,0.55)'
      const m = dpr * this.offsetX
      c.fillRect(0, 0, m, this.canvas.height)
      c.fillRect(this.canvas.width - m, 0, m + 1, this.canvas.height)
    }
  }

  private drawTank(state: GameState, i: number, view: View) {
    const c = this.ctx
    const t: Tank = state.tanks[i]
    const l = state.terrain.floorBelow(t.x - 10, t.y - 10)
    const r = state.terrain.floorBelow(t.x + 10, t.y - 10)
    const target = t.vy !== 0 ? 0 : Math.max(-0.6, Math.min(0.6, Math.atan2(r - l, 20)))
    this.tilt[i] += (target - this.tilt[i]) * 0.15
    const active = state.turn === i && !state.over
    const angle = active && view.aim && !view.sim ? view.aim.angle : t.angle

    c.save()
    c.translate(t.x, t.y)
    c.rotate(this.tilt[i])
    c.fillStyle = 'rgba(0,0,0,0.25)'
    c.beginPath()
    c.ellipse(0, 1, 16, 3, 0, 0, Math.PI * 2)
    c.fill()
    // treads
    c.fillStyle = '#1f2937'
    c.beginPath()
    c.roundRect(-15, -7, 30, 8, 4)
    c.fill()
    c.fillStyle = '#6b7280'
    for (let w = -10; w <= 10; w += 5) {
      c.beginPath()
      c.arc(w, -3, 2, 0, Math.PI * 2)
      c.fill()
    }
    // hull
    const flash = this.hit[i]
    c.fillStyle = flash > 0.1 ? '#ffffff' : TEAM[i]
    c.strokeStyle = TEAM_DARK[i]
    c.lineWidth = 1.5
    c.beginPath()
    c.moveTo(-14, -6)
    c.lineTo(-10, -11)
    c.lineTo(10, -11)
    c.lineTo(14, -6)
    c.closePath()
    c.fill()
    c.stroke()
    c.restore()

    const p = pivot(t)
    const d = dirOf(angle)
    const len = BARREL - this.recoil[i] * 5
    c.lineCap = 'round'
    c.strokeStyle = '#1f2937'
    c.lineWidth = 5
    c.beginPath()
    c.moveTo(p.x, p.y)
    c.lineTo(p.x + d.x * len, p.y + d.y * len)
    c.stroke()
    c.strokeStyle = TEAM_LIGHT[i]
    c.lineWidth = 2.5
    c.stroke()
    c.fillStyle = flash > 0.1 ? '#ffffff' : TEAM[i]
    c.strokeStyle = TEAM_DARK[i]
    c.lineWidth = 1.5
    c.beginPath()
    c.arc(p.x, p.y + 1, 7, Math.PI, 0)
    c.closePath()
    c.fill()
    c.stroke()
    this.recoil[i] *= 0.85
    this.hit[i] *= 0.88

    if (active && !view.sim) {
      const bob = Math.sin(this.time * 0.1) * 3
      c.fillStyle = TEAM[i]
      c.strokeStyle = '#fff'
      c.lineWidth = 1.5
      c.beginPath()
      c.moveTo(t.x - 6, t.y - 40 + bob)
      c.lineTo(t.x + 6, t.y - 40 + bob)
      c.lineTo(t.x, t.y - 32 + bob)
      c.closePath()
      c.fill()
      c.stroke()
    }
  }

  private drawArc(state: GameState, aim: { angle: number; power: number }) {
    const c = this.ctx
    const p = pivot(state.tanks[state.turn])
    const d = dirOf(aim.angle)
    let x = p.x + d.x * BARREL
    let y = p.y + d.y * BARREL
    const s = launchSpeed(aim.power)
    let vx = d.x * s
    let vy = d.y * s
    const n = 10 + Math.round(aim.power / 6)
    for (let i = 0; i < n; i++) {
      vy += GRAVITY
      vx += state.wind * WIND_ACCEL
      x += vx
      y += vy
      if (i % 2) continue
      c.fillStyle = `rgba(255,255,255,${0.9 - (i / n) * 0.8})`
      c.beginPath()
      c.arc(x, y, 2, 0, Math.PI * 2)
      c.fill()
    }
    c.strokeStyle = 'rgba(255,255,255,0.8)'
    c.lineWidth = 1.5
    c.beginPath()
    c.arc(x, y, 5, 0, Math.PI * 2)
    c.stroke()
  }

  private drawHints(state: GameState) {
    const c = this.ctx
    const hints = state.tanks[state.turn].hints
    c.font = 'bold 11px system-ui, sans-serif'
    c.textAlign = 'center'
    hints.forEach((h, i) => {
      c.fillStyle = '#22d3ee'
      c.beginPath()
      c.arc(h.x, h.y, 3, 0, Math.PI * 2)
      c.fill()
      const label = h.offset === 0 ? '0°' : `${h.offset > 0 ? '+' : ''}${h.offset}°`
      const ly = h.y - 10 - (i % 2) * 12
      c.lineWidth = 3
      c.strokeStyle = 'rgba(0,0,0,0.7)'
      c.strokeText(label, h.x, ly)
      c.fillText(label, h.x, ly)
    })
  }

  private drawEntity(e: Entity) {
    const c = this.ctx
    if (e.hidden) return
    if (e.trail.length > 4 && e.look !== 'fire' && e.look !== 'ice') {
      c.strokeStyle = e.color
      c.globalAlpha = 0.45
      c.lineWidth = e.size * 1.3
      c.lineCap = 'round'
      c.beginPath()
      c.moveTo(e.trail[0], e.trail[1])
      for (let i = 2; i < e.trail.length; i += 2) c.lineTo(e.trail[i], e.trail[i + 1])
      c.stroke()
      c.globalAlpha = 1
    }
    const a = Math.atan2(e.vy, e.vx)
    c.save()
    c.translate(e.x, e.y)
    switch (e.look) {
      case 'fire': {
        const f = 0.7 + Math.random() * 0.5
        const g = c.createRadialGradient(0, 0, 0, 0, 0, 8 * f)
        g.addColorStop(0, '#fff7ae')
        g.addColorStop(0.4, '#fb923c')
        g.addColorStop(1, 'rgba(239,68,68,0)')
        c.fillStyle = g
        c.beginPath()
        c.arc(0, -2, 8 * f, 0, Math.PI * 2)
        c.fill()
        break
      }
      case 'ice':
        c.rotate(e.age * 0.2)
        c.fillStyle = '#e0f2fe'
        c.fillRect(-1.8, -1.8, 3.6, 3.6)
        break
      case 'missile':
      case 'bullet':
        c.rotate(a)
        c.fillStyle = e.color
        c.fillRect(-e.size * 2, -e.size * 0.6, e.size * 4, e.size * 1.2)
        break
      case 'worm':
        c.rotate(a)
        c.fillStyle = e.color
        for (let i = 0; i < 4; i++) {
          c.beginPath()
          c.arc(-i * 3, Math.sin(e.age * 0.4 + i) * 1.2, e.size - i * 0.5, 0, Math.PI * 2)
          c.fill()
        }
        break
      case 'roller':
        c.rotate(e.x * 0.2)
        c.fillStyle = e.color
        c.beginPath()
        c.arc(0, 0, e.size, 0, Math.PI * 2)
        c.fill()
        c.strokeStyle = '#111'
        c.lineWidth = 1
        c.beginPath()
        c.moveTo(-e.size, 0)
        c.lineTo(e.size, 0)
        c.stroke()
        break
      case 'zap':
        c.strokeStyle = '#bfdbfe'
        c.lineWidth = 1.2
        c.beginPath()
        for (let i = 0; i < 6; i++) {
          const t = Math.random() * Math.PI * 2
          c.moveTo(0, 0)
          c.lineTo(Math.cos(t) * 8, Math.sin(t) * 8)
        }
        c.stroke()
        c.fillStyle = e.color
        c.beginPath()
        c.arc(0, 0, e.size, 0, Math.PI * 2)
        c.fill()
        break
      case 'spider':
        c.strokeStyle = '#111'
        c.lineWidth = 1
        c.beginPath()
        for (let i = -1; i <= 1; i++) {
          c.moveTo(-6, i * 3)
          c.lineTo(6, i * 3)
        }
        c.stroke()
        c.fillStyle = '#111'
        c.beginPath()
        c.arc(0, 0, e.size, 0, Math.PI * 2)
        c.fill()
        break
      case 'shell':
      case 'tracer':
      case 'spark':
      case 'dirt':
      case 'bomb': {
        c.globalAlpha = 0.3
        c.fillStyle = e.color
        c.beginPath()
        c.arc(0, 0, e.size * 2.2, 0, Math.PI * 2)
        c.fill()
        c.globalAlpha = 1
        c.fillStyle = e.look === 'bomb' ? '#1f2937' : e.color
        c.strokeStyle = e.color
        c.lineWidth = 1.5
        c.beginPath()
        c.arc(0, 0, e.size, 0, Math.PI * 2)
        c.fill()
        if (e.look === 'bomb') c.stroke()
        break
      }
      default: {
        const never: never = e.look
        void never
      }
    }
    c.restore()
  }

  private drawFx() {
    const c = this.ctx
    for (const w of this.webs) {
      w.life--
      c.globalAlpha = w.life / w.max
      c.strokeStyle = '#fff'
      c.lineWidth = 1
      c.beginPath()
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        c.moveTo(w.x, w.y)
        c.lineTo(w.x + Math.cos(a) * w.r, w.y + Math.sin(a) * w.r)
      }
      for (let r = 10; r <= w.r; r += 10) {
        c.moveTo(w.x + r, w.y)
        c.arc(w.x, w.y, r, 0, Math.PI * 2)
      }
      c.stroke()
    }
    this.webs = this.webs.filter((w) => w.life > 0)
    c.globalAlpha = 1

    for (const b of this.beams) {
      b.life--
      c.globalAlpha = b.life / b.max
      c.strokeStyle = b.color
      c.lineCap = 'round'
      if (b.style === 'zap') {
        for (let k = 0; k < 2; k++) {
          c.lineWidth = k ? 1.5 : 4
          c.strokeStyle = k ? '#fff' : b.color
          c.beginPath()
          c.moveTo(b.x0, b.y0)
          for (let i = 1; i < 8; i++) {
            const f = i / 8
            c.lineTo(b.x0 + (b.x1 - b.x0) * f + (Math.random() - 0.5) * 12, b.y0 + (b.y1 - b.y0) * f + (Math.random() - 0.5) * 12)
          }
          c.lineTo(b.x1, b.y1)
          c.stroke()
        }
      } else {
        c.lineWidth = b.style === 'dirt' ? 14 : 1.5
        c.beginPath()
        c.moveTo(b.x0, b.y0)
        c.lineTo(b.x1, b.y1)
        c.stroke()
      }
    }
    this.beams = this.beams.filter((b) => b.life > 0)

    for (const f of this.flashes) {
      f.life--
      const t = 1 - f.life / f.max
      const r = f.r * (0.5 + t * 0.7)
      c.globalAlpha = Math.max(0, 1 - t)
      const g = c.createRadialGradient(f.x, f.y, 0, f.x, f.y, r)
      g.addColorStop(0, '#ffffff')
      g.addColorStop(0.45, f.color)
      g.addColorStop(1, 'rgba(255,120,40,0)')
      c.fillStyle = g
      c.beginPath()
      c.arc(f.x, f.y, r, 0, Math.PI * 2)
      c.fill()
      if (f.r > 12) {
        c.strokeStyle = 'rgba(255,255,255,0.6)'
        c.lineWidth = 2
        c.beginPath()
        c.arc(f.x, f.y, f.r * (0.6 + t * 1.1), 0, Math.PI * 2)
        c.stroke()
      }
    }
    this.flashes = this.flashes.filter((f) => f.life > 0)

    if (this.particles.length > 700) this.particles.splice(0, this.particles.length - 700)
    for (const p of this.particles) {
      p.life--
      p.vy += p.g
      p.x += p.vx
      p.y += p.vy
      c.globalAlpha = Math.max(0, p.life / p.max)
      c.fillStyle = p.color
      if (p.kind === 'smoke') {
        p.size += 0.15
        c.beginPath()
        c.arc(p.x, p.y, p.size, 0, Math.PI * 2)
        c.fill()
      } else c.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size)
    }
    this.particles = this.particles.filter((p) => p.life > 0)
    c.globalAlpha = 1

    c.textAlign = 'center'
    c.font = '800 18px system-ui, sans-serif'
    for (const p of this.popups) {
      p.life--
      p.y -= 0.5
      c.globalAlpha = Math.min(1, p.life / 20)
      const s = `${p.points > 0 ? '+' : ''}${p.points}`
      c.lineWidth = 4
      c.strokeStyle = 'rgba(15,23,42,0.85)'
      c.strokeText(s, p.x, p.y)
      c.fillStyle = p.points > 0 ? '#4ade80' : '#f87171'
      c.fillText(s, p.x, p.y)
    }
    this.popups = this.popups.filter((p) => p.life > 0)
    c.globalAlpha = 1
  }
}
