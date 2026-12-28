import { Rng } from '../../shared/math'
import { H, W } from '../../shared/terrain'
import { canvas, fbm, mix, noise, rgba, type Biome } from './biome'

interface Ridge {
  img: HTMLCanvasElement
  x: number
  y: number
  w: number
  h: number
  depth: number
  color: string
}

interface Cloud {
  x: number
  y: number
  s: number
  v: number
  img: HTMLCanvasElement
  a: number
}

interface Mote {
  x: number
  y: number
  s: number
  p: number
}

export interface Cam {
  /** CSS pixels per world unit. */
  scale: number
  ox: number
  oy: number
  cw: number
  ch: number
}

const SPAN = 3200

export class SkyLayer {
  private ridges: Ridge[] = []
  private clouds: Cloud[] = []
  private stars: { x: number; y: number; r: number; p: number }[] = []
  private motes: Mote[] = []
  private sunX = 0.3
  private sunY = 0.2
  private biome!: Biome
  private rays: HTMLCanvasElement | null = null

  setup(biome: Biome, seed: number) {
    this.biome = biome
    const rng = new Rng(seed ^ 0x51ab)
    this.sunX = rng.range(0.18, 0.82)
    this.sunY = biome.id === 'mesa' ? 0.42 : biome.id === 'arctic' ? 0.36 : rng.range(0.14, 0.24)
    this.ridges = biome.ridges.map((color, i) => this.ridge(color, i, rng, seed))
    const sprites = [0, 1, 2, 3].map(() => this.cloudSprite(rng))
    this.clouds = Array.from({ length: 14 }, (_, i) => {
      const far = i < 6
      return {
        x: rng.range(-SPAN / 2, SPAN / 2) + W / 2,
        y: far ? rng.range(80, 200) : rng.range(-260, 140),
        s: far ? rng.range(0.45, 0.7) : rng.range(0.8, 1.5),
        v: far ? 0.04 : rng.range(0.08, 0.16),
        img: sprites[i % 4],
        a: far ? 0.55 : 0.9,
      }
    })
    this.stars = biome.stars ? Array.from({ length: 160 }, () => ({ x: rng.next(), y: rng.next() * 0.7, r: rng.range(0.5, 1.6), p: rng.range(0, 6.28) })) : []
    this.motes = Array.from({ length: 46 }, () => ({ x: rng.range(-200, W + 200), y: rng.range(-100, H), s: rng.range(0.6, 1.6), p: rng.range(0, 6.28) }))
    const [rc, r] = canvas(512, 512)
    r.filter = 'blur(10px)'
    r.translate(256, 256)
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * 0.15 + (i / 6) * Math.PI * 0.7 + rng.range(-0.08, 0.08)
      const w = rng.range(0.04, 0.1)
      const g = r.createRadialGradient(0, 0, 10, 0, 0, 240)
      g.addColorStop(0, rgba(biome.glow, 0.35))
      g.addColorStop(1, rgba(biome.glow, 0))
      r.fillStyle = g
      r.beginPath()
      r.moveTo(0, 0)
      r.arc(0, 0, 240, a - w, a + w)
      r.closePath()
      r.fill()
    }
    this.rays = rc
  }

  private ridge(color: string, i: number, rng: Rng, seed: number): Ridge {
    const b = this.biome
    const h = 460
    const res = 0.5
    const [img, c] = canvas(SPAN * res, h * res)
    c.scale(res, res)
    const base = [300, 330, 360, 390][i]
    const amp = [200, 150, 105, 70][i]
    const off = rng.range(0, 100)
    // Build a silhouette from overlapping peaks or mesas.
    const peaks: { x: number; h: number; w: number; flat: number }[] = []
    for (let x = -200; x < SPAN + 200; x += rng.range(120, 260) * (1 - i * 0.12)) {
      peaks.push({ x, h: rng.range(0.35, 1) * amp, w: rng.range(140, 300) * (1 - i * 0.1), flat: rng.range(0.3, 0.6) })
    }
    const height = (x: number) => {
      let m = 0
      for (const p of peaks) {
        const d = Math.abs(x - p.x) / p.w
        if (d >= 1) continue
        let v: number
        if (b.ridgeStyle === 'mesa') {
          v = d < p.flat ? 1 : Math.max(0, 1 - (d - p.flat) / (1 - p.flat))
          v = v * v * (3 - 2 * v)
          v = Math.min(1, v * 1.6)
        } else if (i >= 2) v = Math.cos(d * Math.PI) * 0.5 + 0.5
        else v = Math.pow(1 - d, 1.35)
        m = Math.max(m, v * p.h)
      }
      const rough = (fbm(x * 0.02 + off, i * 3.1, seed & 255, 3) - 0.5) * (b.ridgeStyle === 'mesa' ? 6 : 22 - i * 4)
      return base - m - rough - 20
    }
    const path = new Path2D()
    path.moveTo(0, h)
    for (let x = 0; x <= SPAN; x += 5) path.lineTo(x, height(x))
    path.lineTo(SPAN, h)
    path.closePath()
    const top = base - amp - 20
    const g = c.createLinearGradient(0, top, 0, h)
    g.addColorStop(0, mix(color, b.glow, 0.12))
    g.addColorStop(0.5, color)
    g.addColorStop(1, mix(color, b.haze, 0.3 - i * 0.06))
    c.fillStyle = g
    c.fill(path)
    c.save()
    c.clip(path)
    const lit = mix(color, b.glow, 0.3)
    const shade = mix(color, '#0a0c18', 0.22)
    for (const p of peaks) {
      const py = height(p.x)
      if (b.ridgeStyle === 'mesa') {
        if (Math.abs(py - (base - 20 - p.h)) > 12) continue
        const fx = p.x + p.w * p.flat
        const sg = c.createLinearGradient(0, py, 0, base)
        sg.addColorStop(0, rgba(shade, 0.3))
        sg.addColorStop(1, rgba(shade, 0))
        c.fillStyle = sg
        c.beginPath()
        c.moveTo(p.x + p.w * p.flat * 0.3, py)
        c.lineTo(fx, py)
        c.lineTo(p.x + p.w * 0.8, base)
        c.lineTo(p.x + p.w * p.flat * 0.4, base)
        c.fill()
        continue
      }
      // Shadow face on the right of each peak.
      c.fillStyle = rgba(shade, i >= 2 ? 0.22 : 0.4)
      c.beginPath()
      c.moveTo(p.x, py - 4)
      c.lineTo(p.x + p.w, py - 4)
      c.lineTo(p.x + p.w, h)
      c.lineTo(p.x + p.w * 0.25, h)
      c.lineTo(p.x + p.w * 0.08, py + p.h * 0.45)
      c.closePath()
      c.fill()
      c.fillStyle = rgba(lit, 0.25)
      c.beginPath()
      c.moveTo(p.x, py - 4)
      c.lineTo(p.x - p.w * 0.5, py + p.h * 0.7)
      c.lineTo(p.x - p.w * 0.1, py + p.h * 0.5)
      c.closePath()
      c.fill()
      if (b.snow && i < 2 && p.h > amp * 0.55) {
        const cap = p.h * 0.32
        c.fillStyle = rgba(b.snow, i === 0 ? 0.8 : 0.55)
        c.beginPath()
        c.moveTo(p.x - p.w, py - 20)
        c.lineTo(p.x + p.w, py - 20)
        c.lineTo(p.x + p.w * 0.45, py + cap * 0.8)
        for (let k = 4; k >= -4; k--) c.lineTo(p.x + (k / 4) * p.w * 0.4, py + cap * (k % 2 ? 0.75 : 1.1))
        c.closePath()
        c.fill()
        c.fillStyle = rgba(shade, 0.3)
        c.beginPath()
        c.moveTo(p.x, py - 4)
        c.lineTo(p.x + p.w * 0.45, py + cap * 0.8)
        c.lineTo(p.x + p.w * 0.05, py + cap)
        c.fill()
      }
    }
    if (b.ridgeStyle === 'mesa') {
      c.fillStyle = rgba(shade, 0.18)
      for (let y = top; y < h; y += 16) c.fillRect(0, y + rng.range(0, 4), SPAN, 2.5)
    }
    c.strokeStyle = rgba(b.glow, 0.3 - i * 0.05)
    c.lineWidth = 3
    c.stroke(path)
    const f = c.createLinearGradient(0, base - 120, 0, h)
    f.addColorStop(0, rgba(b.haze, 0))
    f.addColorStop(1, rgba(b.haze, 0.5 - i * 0.1))
    c.fillStyle = f
    c.fillRect(0, 0, SPAN, h)
    c.restore()
    if (i === 3 && b.ridgeStyle !== 'mesa') {
      c.fillStyle = mix(color, '#000000', 0.1)
      for (let x = 0; x < SPAN; x += rng.range(5, 16)) {
        if (noise(x * 0.01, 4) < 0.5) continue
        const y = height(x) + 3
        const th = rng.range(7, 15)
        c.beginPath()
        c.moveTo(x - th * 0.3, y)
        c.lineTo(x, y - th)
        c.lineTo(x + th * 0.3, y)
        c.fill()
      }
    }
    const foot = mix(mix(color, b.haze, 0.3 - i * 0.06), b.haze, 0.5 - i * 0.1)
    return { img, x: W / 2 - SPAN / 2, y: [20, 40, 60, 80][i], w: SPAN, h, depth: [0.15, 0.3, 0.5, 0.72][i], color: foot }
  }

  private cloudSprite(rng: Rng): HTMLCanvasElement {
    const b = this.biome
    const w = 360
    const h = 150
    const [img, c] = canvas(w, h)
    const puffs: [number, number, number][] = []
    const n = 6 + rng.int(3)
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n
      const r = 14 + Math.sin(t * Math.PI) ** 1.5 * rng.range(18, 32)
      puffs.push([50 + t * 260 + rng.range(-10, 10), 100 - r * 0.55, r])
    }
    const shape = new Path2D()
    for (const [x, y, r] of puffs) {
      shape.moveTo(x + r, y)
      shape.arc(x, y, r, 0, Math.PI * 2)
    }
    shape.ellipse(180, 100, 150, 16, 0, 0, Math.PI * 2)
    c.save()
    c.clip(shape)
    const g = c.createLinearGradient(0, 40, 0, 116)
    g.addColorStop(0, b.cloud[0])
    g.addColorStop(0.5, mix(b.cloud[0], b.cloud[1], 0.2))
    g.addColorStop(1, b.cloud[1])
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    for (const [x, y, r] of puffs) {
      const s = c.createRadialGradient(x - r * 0.35, y - r * 0.45, 0, x - r * 0.2, y - r * 0.2, r * 1.1)
      s.addColorStop(0, rgba(b.cloud[0], 0.85))
      s.addColorStop(1, rgba(b.cloud[0], 0))
      c.fillStyle = s
      c.fillRect(x - r * 1.5, y - r * 1.5, r * 3, r * 3)
    }
    c.restore()
    // Fade the underside into the sky.
    c.globalCompositeOperation = 'destination-in'
    const m = c.createLinearGradient(0, 80, 0, 118)
    m.addColorStop(0, 'rgba(0,0,0,1)')
    m.addColorStop(1, 'rgba(0,0,0,0.15)')
    c.fillStyle = m
    c.fillRect(0, 0, w, h)
    const [out, o] = canvas(w, h)
    o.filter = 'blur(5px)'
    o.globalAlpha = 0.5
    o.drawImage(img, 0, 0)
    o.filter = 'blur(1.2px)'
    o.globalAlpha = 1
    o.drawImage(img, 0, 0)
    return out
  }

  /** Draws in CSS pixel space. */
  draw(c: CanvasRenderingContext2D, cam: Cam, time: number, wind: number, anchor: Cam) {
    const b = this.biome
    const { cw, ch } = cam
    const horizon = Math.max(ch * 0.45, Math.min(ch, anchor.oy + 420 * anchor.scale))
    const g = c.createLinearGradient(0, 0, 0, horizon)
    g.addColorStop(0, b.sky[0])
    g.addColorStop(0.38, b.sky[1])
    g.addColorStop(0.72, b.sky[2])
    g.addColorStop(1, b.sky[3])
    c.fillStyle = g
    c.fillRect(0, 0, cw, ch)

    for (const s of this.stars) {
      const tw = 0.45 + 0.55 * Math.sin(time * 0.03 + s.p)
      c.fillStyle = `rgba(255,255,255,${tw * (1 - s.y / 0.75)})`
      c.beginPath()
      c.arc(s.x * cw, s.y * horizon, s.r, 0, Math.PI * 2)
      c.fill()
    }

    const unit = Math.min(cw, ch)
    const sx = this.sunX * cw + (cam.ox - anchor.ox) * 0.05
    const sy = Math.max(cw < ch ? 150 : 90, this.sunY * horizon)
    const R = Math.max(16, Math.min(42, unit * 0.045))
    const glowR = R * 9
    const glow = c.createRadialGradient(sx, sy, 0, sx, sy, glowR)
    glow.addColorStop(0, rgba(b.glow, 0.75))
    glow.addColorStop(0.12, rgba(b.glow, 0.4))
    glow.addColorStop(0.35, rgba(b.glow, 0.14))
    glow.addColorStop(1, rgba(b.glow, 0))
    c.fillStyle = glow
    c.fillRect(sx - glowR, sy - glowR, glowR * 2, glowR * 2)
    if (this.rays && !b.moon) {
      c.save()
      c.globalAlpha = 0.28 + Math.sin(time * 0.01) * 0.06
      c.globalCompositeOperation = 'screen'
      c.translate(sx, sy)
      c.rotate(Math.sin(time * 0.002) * 0.05)
      const rr = R * 14
      c.drawImage(this.rays, -rr, -rr, rr * 2, rr * 2)
      c.restore()
    }
    c.fillStyle = b.sun
    c.beginPath()
    c.arc(sx, sy, R, 0, Math.PI * 2)
    c.fill()
    if (b.moon) {
      c.fillStyle = 'rgba(120,120,190,0.18)'
      for (const [dx, dy, r] of [[-0.3, -0.2, 0.22], [0.25, 0.3, 0.16], [0.35, -0.25, 0.1]]) {
        c.beginPath()
        c.arc(sx + dx * R, sy + dy * R, r * R, 0, Math.PI * 2)
        c.fill()
      }
    }

    // Clouds in a parallax world space.
    const cs = Math.max(anchor.scale, 0.55)
    const cox = anchor.ox + (cam.ox - anchor.ox) * 0.2
    const coy = anchor.oy + (cam.oy - anchor.oy) * 0.2
    const skyLift = Math.max(0, anchor.oy) / cs
    for (const cl of this.clouds) {
      cl.x += (wind === 0 ? cl.v : wind * 0.06 * (cl.s + 0.3))
      const left = W / 2 - SPAN / 2
      if (cl.x > left + SPAN) cl.x -= SPAN
      if (cl.x < left) cl.x += SPAN
      const w = 360 * cl.s * cs * 0.7
      const h = 150 * cl.s * cs * 0.7
      let px = cox + cl.x * cs - w / 2
      if (cw < ch) {
        if (this.clouds.indexOf(cl) % 2) continue
        const loop = cw + w * 2
        px = ((((cl.x * cs * 0.5) % loop) + loop) % loop) - w + (cam.ox - anchor.ox) * 0.1
      }
      if (px > cw || px + w < 0) continue
      let py = coy + (cl.y - (cl.s > 0.75 ? skyLift * 0.45 : 0)) * cs - h / 2
      if (cw < ch) py = ch * (cl.s > 0.75 ? 0.12 + ((cl.y + 260) / 400) * 0.3 : 0.36 + (cl.y - 80) / 1200) + (cam.oy - anchor.oy) * 0.2
      c.globalAlpha = cl.a * b.cloudAlpha
      c.drawImage(cl.img, px, py, w, h)
    }
    c.globalAlpha = 1

    for (const r of this.ridges) {
      const s = anchor.scale + (cam.scale - anchor.scale) * r.depth
      const rs = Math.max(s, 0.6)
      const cx = cw / 2 + (cam.ox + (W / 2) * cam.scale - cw / 2) * r.depth
      const baseY = anchor.oy + r.y * anchor.scale + (cam.oy - anchor.oy) * r.depth * 0.5
      const x = cx + (r.x - W / 2) * rs
      const y = baseY - (rs - anchor.scale) * 300
      const w = r.w * rs
      const h = r.h * rs
      c.drawImage(r.img, x, y, w, h)
      if (x > 0) c.drawImage(r.img, x - w, y, w, h)
      if (x + w < cw) c.drawImage(r.img, x + w, y, w, h)
      c.fillStyle = r.color
      c.fillRect(0, y + h - 1, cw, ch)
    }

    // Horizon haze.
    const hz = c.createLinearGradient(0, horizon - 160 * anchor.scale, 0, horizon + 40)
    hz.addColorStop(0, rgba(b.haze, 0))
    hz.addColorStop(0.7, rgba(b.haze, 0.22))
    hz.addColorStop(1, rgba(b.haze, 0))
    c.fillStyle = hz
    c.fillRect(0, horizon - 160 * anchor.scale, cw, 200 * anchor.scale + 40)
  }

  /** Ambient particles in world space. */
  drawMotes(c: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, time: number, wind: number) {
    const b = this.biome
    const span = x1 - x0
    const speed = wind * 0.32
    c.save()
    for (const m of this.motes) {
      m.x += speed * m.s + (wind === 0 ? Math.sin(time * 0.01 + m.p) * 0.15 : 0)
      const fall = b.moteKind === 'snow' ? 0.5 : b.moteKind === 'leaf' ? 0.25 : b.moteKind === 'firefly' ? 0 : 0.05
      m.y += fall * m.s + Math.sin(time * 0.03 + m.p) * 0.2
      if (m.x > x1 + 20) m.x -= span + 40
      if (m.x < x0 - 20) m.x += span + 40
      if (m.y > y1) m.y = y0
      if (m.y < y0 - 20) m.y = y1
      const a = b.moteKind === 'firefly' ? 0.3 + 0.6 * Math.abs(Math.sin(time * 0.04 + m.p)) : 0.55
      c.fillStyle = rgba(b.mote, a)
      if (b.moteKind === 'leaf') {
        c.beginPath()
        c.ellipse(m.x, m.y, 2.2 * m.s, 1 * m.s, time * 0.03 + m.p, 0, Math.PI * 2)
        c.fill()
      } else {
        c.beginPath()
        c.arc(m.x, m.y, (b.moteKind === 'snow' ? 1.4 : 1.1) * m.s, 0, Math.PI * 2)
        c.fill()
        if (b.moteKind === 'firefly') {
          c.fillStyle = rgba(b.mote, a * 0.2)
          c.beginPath()
          c.arc(m.x, m.y, 4 * m.s, 0, Math.PI * 2)
          c.fill()
        }
      }
    }
    if (wind !== 0) {
      const dir = Math.sign(wind)
      const mag = Math.abs(wind)
      c.strokeStyle = 'rgba(255,255,255,0.16)'
      c.lineWidth = 1
      c.lineCap = 'round'
      c.beginPath()
      for (let i = 0; i < 10; i++) {
        const len = 20 + mag * 6
        const travel = (time * (1 + mag * 0.5) + i * 137) % (span + 200)
        const x = dir > 0 ? x0 - 100 + travel : x1 + 100 - travel
        const y = y0 + ((i * 97) % Math.max(1, y1 - y0))
        c.moveTo(x, y)
        c.quadraticCurveTo(x - (dir * len) / 2, y - 3, x - dir * len, y)
      }
      c.stroke()
    }
    c.restore()
  }
}
