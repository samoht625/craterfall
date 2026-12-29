import { Raster, bez, clamp01, col, curve, lerpC, mulC, nz, sstep, type Col, type Mat, type Node3 } from './art-raster'
import { TAU, WHITE, type Scene } from './art-scene'

const flesh = (S: Scene, c: Col) => S.mat(c, { depth: 0.65, lift: 0.4, spec: 0.35, shin: 20, rim: 0.6, wrap: 0.35 })

function baseLeaves(S: Scene, m: Mat, glowC: Col, n = 6, len = 8) {
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * 2 - 1
    const a = -Math.PI / 2 + t * 1.25 + S.R(-0.1, 0.1)
    const l = len * S.R(0.75, 1.1) * (1 - Math.abs(t) * 0.15)
    const ex = Math.cos(a) * l * 1.2
    const ey = Math.sin(a) * l * 0.8
    S.r.tube(curve(t * 1.5, 2, ex * 0.5, ey - 4, ex, ey, (q) => 1.7 * Math.sin(Math.PI * (0.12 + q * 0.88)) + 0.1, 8), m, {
      fold: 0.5,
      cast: 0.4,
      off: 0.8,
      fn: (s, q, ac) => s.glow(glowC, (Math.abs(ac) < 0.15 ? 0.5 : 0) * q + sstep(0.7, 1, q) * 0.5),
    })
  }
}

function spores(S: Scene, c: Col, n: number, w: number, y0: number, y1: number) {
  for (let i = 0; i < n; i++) {
    const x = S.R(-w, w)
    const y = S.R(y0, y1)
    S.r.glow(x, y, S.R(1.2, 2.2), c, 0.6)
    S.r.dot(x, y, 0.3, lerpC(c, WHITE, 0.7), 0.9)
  }
}

export function glowplant(S: Scene) {
  const { r } = S
  const h = S.R(20, 30)
  const stem = flesh(S, lerpC(col('#2a6a8a'), S.crustDark, 0.3))
  const leafM = flesh(S, lerpC(col('#2a5a8a'), S.crustDark, 0.4))
  const stalks: [number, number, Col][] = [
    [-1, S.R(0.6, 0.75), S.f1],
    [1, S.R(0.55, 0.7), S.f2],
    [S.R(-0.3, 0.3), 1, S.rng.next() < 0.7 ? S.f1 : S.f2],
    [S.L * 1.5, 0.38, S.f2],
  ]
  for (const [k, f, c] of stalks) {
    const x = k * 7 + S.R(-1, 1)
    const y = -h * f
    const sp = bez([k * 1.2, 3, -k * 3, y * 0.4, k * 2 + x * 0.6, y * 0.6, x, y], (t) => 1.05 - t * 0.5, 14)
    r.tube(sp, stem, { fn: (s, t, ac) => s.glow(c, sstep(0.4, 1, t) * 0.45 + (Math.sin(t * 30) > 0.8 && Math.abs(ac) < 0.4 ? 0.3 : 0)) })
    const R = 2.2 + f * 1.3
    r.glow(x, y, R * 4, c, 0.5)
    // Translucent bulb held by petals.
    const em = S.emit(c, { form: 0.4 })
    r.blob(x, y - R * 0.3, R, R * 1.2, em, {
      fn: (s, u, w) => {
        const d = Math.hypot(u, w - 0.15)
        s.v = 0.55 - d * 0.75 + Math.cos(Math.asin(Math.max(-1, Math.min(1, u))) * 7) * 0.06
      },
    })
    r.blob(x + S.L * R * 0.4, y - R * 0.8, R * 0.25, R * 0.35, S.emit(WHITE, { form: 0, alpha: 0.7 }), { bias: 0.5 })
    for (const q of [-1, 1, -0.4, 0.4]) {
      r.tube(curve(x, y + R * 0.9, x + q * R * 1.5, y + R * 0.6, x + q * R * 1.05, y - R * (Math.abs(q) > 0.5 ? 0.5 : -0.1), (t) => 0.75 * Math.sin(Math.PI * (0.2 + t * 0.8)) + 0.08, 6), stem, { fold: 0.4, fn: (s, t) => s.glow(c, 0.15 + t * 0.3) })
    }
    r.line(x, y - R * 1.4, x + k, y - R * 2.3, 0.3, c, 0.8)
    r.glow(x + k, y - R * 2.3, 2, c, 0.7)
    r.dot(x + k, y - R * 2.3, 0.45, lerpC(c, WHITE, 0.6))
  }
  baseLeaves(S, leafM, S.f1, 6, 8)
  r.groundAO(3, 0.3)
  spores(S, S.f1, 6, 12, -h - 8, -8)
}

export function mushroom(S: Scene) {
  const { r } = S
  const stemM = S.mat(lerpC(col('#c8c0f0'), S.crustDark, S.night ? 0.35 : 0.1), { depth: 0.6, lift: 0.4, wrap: 0.5, rim: 0.4 })
  const flip = S.rng.next() < 0.5 ? 1 : -1
  const set: [number, number, number, Col][] = [
    [-5.5, 11, 5, S.f2],
    [1, 19, 8, S.f1],
    [7, 8, 4, S.rng.next() < 0.5 ? S.f1 : S.f2],
    [-1.5, 5, 2.6, S.f2],
  ]
  const bell = S.R(0.6, 1)
  for (const [x0, h0, R0, c] of set) {
    const x = x0 * flip
    const h = h0 * S.R(0.85, 1.15)
    const R = R0 * S.R(0.9, 1.1)
    const tx = x * 1.25 + S.R(-1, 1)
    const ty = -h
    r.glow(tx, ty, R * 2.4, c, 0.42)
    const capC = lerpC(c, [58, 26, 112], 0.5)
    const capM = S.mat(capC, { depth: 0.6, lift: 0.45, warm: lerpC(c, WHITE, 0.3), spec: 0.45, shin: 24, rim: 0.7, wrap: 0.4 })
    r.tube(curve(x, 3, x - (tx - x) * 0.8, -h * 0.5, tx, ty, (t) => R * (0.2 + 0.14 * (1 - t) ** 3 + 0.02), 10), stemM, {
      streak: 0.15,
      fn: (s, t) => {
        s.glow(c, sstep(0.45, 1, t) * 0.55)
        s.v -= (1 - t) * 0.15
      },
    })
    // Glowing gills.
    const gill = S.emit(c, { form: 0 })
    r.blob(tx, ty + 0.2, R * 0.97, R * 0.3, gill, {
      fn: (s, u, w) => {
        const a = Math.atan2(w + 0.6, u)
        s.v = 0.25 - Math.hypot(u, w) * 0.35 + Math.sin(a * 26) * 0.14
      },
    })
    const ch = R * bell * (R0 > 6 ? 0.85 : 1)
    const pale = lerpC(c, WHITE, 0.35)
    const spots: number[][] = []
    for (let i = 0; i < 7; i++) spots.push([S.R(-0.75, 0.75), S.R(-0.8, -0.2), S.R(0.07, 0.15)])
    r.field(tx - R - 1, ty - ch - 1, tx + R + 1, ty + R * 0.4, capM, (px, py, s) => {
      const u = (px - tx) / R
      const w = (py - ty) / ch
      const au = Math.min(1.2, Math.abs(u))
      // Dome with a slightly flared skirt.
      const dome = -Math.pow(Math.max(0, 1 - au * au), 0.62) * (1 - 0.12 * au)
      const lip = (0.12 * R * (1 - au * au) - 0.02 * R) / ch + Math.sin(u * 9) * 0.02
      s.d = Math.max((dome - w) * ch * 0.8, (w - lip) * ch, (Math.abs(u) - 1) * R)
      if (s.d > 0.5) return
      const q = clamp01(1 - w / Math.min(-0.05, dome))
      const ny = -(1 - q) * 1.1 - 0.1
      s.n(u * 1.1, ny * (1 - au * 0.5), Math.sqrt(Math.max(0.02, 1 - Math.min(1, u * u))) * (0.4 + q * 0.6))
      s.v = Math.sin(Math.asin(Math.max(-1, Math.min(1, u))) * 16) * 0.025
      let e = sstep(0.72, 1, q) * 0.75
      for (const [sx, sy, sr] of spots) {
        const d = Math.hypot((u - sx) / (1 - Math.abs(sx) * 0.5), ((w - sy) * ch) / R / 0.8) / sr
        if (d < 1.6) e = Math.max(e, d < 1 ? 0.95 : (1.6 - d) * 0.5)
      }
      s.glow(e > 0.9 ? pale : c, e)
    }, { cast: 0.3 })
    r.glow(tx, ty + 1, R * 1.3, c, 0.25, false, 0.6)
  }
  r.groundAO(3, 0.3)
  spores(S, S.f1, 7, 13, -32, -10)
}

export function tendril(S: Scene) {
  const { r } = S
  const ca = col('#8a50e0')
  const cb = col('#2ac8c0')
  const order = [-2, 2, -1, 1, 0]
  for (const k of order) {
    const c = (k + 2) % 2 ? ca : cb
    const m = flesh(S, lerpC(mulC(c, 0.75), S.crustDark, 0.25))
    const h = (k === 0 ? 26 : 22 - Math.abs(k) * 4) * S.R(0.8, 1.1)
    const dir = k === 0 ? S.L : Math.sign(k)
    const x0 = k * 1.6
    const x1 = k * 5 + S.R(-1, 1)
    const w = 1.7 - Math.abs(k) * 0.2
    const pts: Node3[] = bez([x0, 3, x0 + dir * 7, -h * 0.35, x1 - dir * 6, -h * 0.65, x1, -h], (t) => w * (1 - t * 0.6), 16)
    // Fiddlehead curl at the tip.
    const curl = S.R(2, 3)
    const turns = S.R(1.1, 1.6) * TAU * 0.75
    const ccx = x1 + dir * curl
    const n = 14
    for (let i = 1; i <= n; i++) {
      const t = i / n
      const a = t * turns
      const rr = curl * (1 - t * 0.6)
      pts.push([ccx - dir * Math.cos(a) * rr, -h - Math.sin(a) * rr, w * 0.4 * (1 - t * 0.6) + 0.1])
    }
    const tipC = (k + 2) % 2 ? S.f2 : S.f1
    r.tube(pts, m, {
      cast: 0.4,
      bias: -Math.abs(k) * 0.06,
      rings: 0.7,
      ringK: 0.1,
      fn: (s, t, ac, len) => {
        const bead = Math.sin(len * 2.2) > 0.75 && Math.abs(ac) < 0.45 ? 0.6 : 0
        s.glow(tipC, sstep(0.45, 1, t) * 0.8 + bead * sstep(0.1, 0.4, t))
      },
    })
    const e = pts[pts.length - 1]
    r.glow(ccx, -h, 7, tipC, 0.45)
    r.blob(e[0], e[1], 1, 1, S.emit(tipC), { bias: 0.35 })
    // Side shoots with buds.
    if (Math.abs(k) < 2) {
      const p = pts[7]
      const bx = p[0] - dir * 4
      const by = p[1] - 4
      r.tube(curve(p[0], p[1], p[0] - dir * 3, p[1], bx, by, (t) => 0.5 - t * 0.25, 5), m)
      r.glow(bx, by, 3.5, tipC, 0.6)
      r.dot(bx, by, 0.7, Raster.at(S.emit(tipC), 0.85))
    }
  }
  r.blob(0, 1, 6, 3.5, flesh(S, lerpC(S.crustDark, ca, 0.3)), { rough: 0.2, fn: (s, _u, _w, x, y) => s.glow(S.f1, nz(x, y) > 0.68 ? 0.5 : 0) })
  spores(S, S.f1, 5, 13, -30, -10)
}
