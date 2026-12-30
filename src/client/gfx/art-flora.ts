import { Raster, bez, col, curve, lerpC, mulC, sstep, withMat, type Col, type Mat, type Node3 } from './art-raster'
import { WHITE, type ClumpO, type Scene } from './art-scene'

interface TreeO extends ClumpO {
  h: number
  R: number
  /** Crown width over height. */
  wide: number
  trunk: number
  bark: Col
  mats: Mat[]
  gnarl?: number
  /** Gaps between masses, 0..1. */
  open?: number
  hang?: number
}

/** A broadleaf tree: flared trunk, forking limbs, and a crown of separate leaf masses. */
function broadleaf(S: Scene, o: TreeO) {
  const { r } = S
  const bark = S.barkMat(o.bark)
  const g = o.gnarl ?? 1
  const lean = S.R(-2, 2) * g
  const R = o.R
  const cx = lean * 0.8
  const rx = R * o.wide
  const ry = R * 0.85
  const cy = -o.h - ry * 0.55
  const open = o.open ?? 0.3
  const squash = 0.92 / Math.sqrt(o.wide)

  // Layout: an uneven outer ring of masses and a few in front.
  const ring: number[][] = []
  const n = 8 + S.rng.int(2)
  const lobe = S.R(Math.PI * 1.1, Math.PI * 1.9)
  const lobe2 = lobe + S.R(1.2, 1.8) * (lobe > Math.PI * 1.5 ? -1 : 1)
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (0.86 + (1.28 * (i + 0.5)) / n) + S.R(-0.08, 0.08)
    const bump = Math.exp(-((a - lobe) ** 2) * 5) * 0.16 + Math.exp(-((a - lobe2) ** 2) * 6) * 0.1
    const d = S.R(0.58, 0.74) + bump
    const s = R * S.R(0.33, 0.46) * (1 - open * 0.2) * (1 + bump)
    const sy = Math.sin(a)
    ring.push([Math.cos(a) * rx * d, sy * ry * d * (sy > 0 ? 0.9 : 1), s * 1.15, s * squash])
  }
  const front: number[][] = []
  const spots = [[-0.42, 0.22], [0.4, 0.25], [0.02, 0.3], [-0.22, -0.25], [0.25, -0.3]]
  for (const [fx, fy] of spots) {
    const s = R * S.R(0.32, 0.42) * (1 - open * 0.3)
    front.push([(fx + S.R(-0.08, 0.08)) * rx, (fy + S.R(-0.08, 0.08)) * ry, s * 1.2, s * squash])
  }
  const pick = () => o.mats[S.rng.int(o.mats.length)]
  const nrm = (x: number, y: number): [number, number, number] => {
    const u = x / rx
    const w = y / ry
    return [u * 1.3, w * 1.3 - 0.1, Math.sqrt(Math.max(0.1, 1 - u * u * 0.8 - w * w * 0.8)) * 0.7]
  }
  const base: ClumpO = { size: o.size, alt: o.alt, altK: o.altK, round: o.round, star: o.star, bloom: o.bloom, bloomK: o.bloomK, droop: o.droop, density: o.density }
  const lift = o.bias ?? -0.08

  // Back of the crown, in shade.
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * (0.8 + (1.4 * i) / 5)
    const x = Math.cos(a) * rx * 0.5
    const y = Math.sin(a) * ry * 0.45 + ry * 0.3
    const s = R * 0.46 * (1 - open * 0.3)
    S.clump(cx + x, cy + y, s * 1.2, s, o.mats[0], { ...base, star: false, bloom: undefined, pn: nrm(x, y), bias: lift - 0.3, cast: 0, density: (o.density ?? 5.2) * 0.6 })
  }

  // Wood.
  const fork = o.h * 0.62
  const spine = S.trunk(fork + 3, o.trunk, o.trunk * 0.75, bark, lean * 0.6, 0.7 * g)
  const top = spine[spine.length - 1]
  const targets = [...ring].sort((p, q) => p[0] - q[0])
  const limbs = [targets[1], targets[Math.floor(targets.length * 0.4)], targets[Math.floor(targets.length * 0.62)], targets[targets.length - 2]]
  limbs.forEach((t, i) => {
    const side = i === 0 || i === 3
    const st = spine[side ? 7 + S.rng.int(2) : 9]
    const tx = cx + t[0] * 0.85
    const ty = cy + t[1]
    const bend = (tx < st[0] ? -1 : 1) * (side ? 0.1 : 0.06) * g
    const sp = S.limb(st[0], st[1] + 1.5, tx, ty, o.trunk * (side ? 0.62 : 0.68), 0.5, bark, bend, { bias: 0.02, grad: -0.3, wob: 0.03 * g })
    for (let k = 0; k < 2; k++) {
      const p = sp[Math.floor(sp.length * (0.5 + k * 0.2))]
      const a = Math.atan2(ty - st[1], tx - st[0]) + (k ? 0.75 : -0.75) * S.R(0.7, 1.2)
      const l = R * S.R(0.3, 0.42)
      S.limb(p[0], p[1], p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l, p[2] * 0.65, 0.25, bark, 0.12, { bias: -0.15 })
    }
  })
  // A low side bough carrying its own small mass.
  const ls = S.rng.next() < 0.5 ? -1 : 1
  const low = [ls * rx * S.R(0.55, 0.7), ry * S.R(0.62, 0.75)]
  const lp = spine[6]
  S.limb(lp[0], lp[1], cx + low[0], cy + low[1], o.trunk * 0.42, 0.35, bark, ls * 0.15, { grad: -0.2 })
  r.wash(top[0], top[1] - 3, R * 0.8, 7, r.shadeC, 0.4)

  // Outer masses, lower and shaded ones first.
  const order = [...ring].sort((p, q) => q[1] - p[1] + (p[0] - q[0]) * S.L * 0.4)
  for (const [x, y, a, b] of order) S.clump(cx + x, cy + y, a, b, pick(), { ...base, pn: nrm(x, y), pw: 0.5, bias: lift - 0.04 })
  S.clump(cx + low[0], cy + low[1], R * 0.36, R * 0.27, pick(), { ...base, pn: nrm(low[0], low[1] * 0.6), pw: 0.45, bias: lift - 0.05 })
  for (const s of [-1, 1]) S.limb(top[0], top[1], cx + s * rx * 0.35, cy + ry * 0.15, o.trunk * 0.42, 0.3, bark, s * 0.12, { bias: -0.12, cast: 0.4 })
  if (o.hang) {
    for (let i = 0; i < o.hang; i++) {
      const x = S.R(-0.85, 0.85) * rx
      const y = cy + ry * S.R(0.25, 0.45)
      const len = S.R(3, 7)
      const m = pick()
      const v0 = 0.35 + (x / rx) * S.L * 0.2
      for (let k = 0; k < len; k += 1.1) S.blossom(cx + x + Math.sin(k * 0.5 + i) * 0.5 + S.R(-0.5, 0.5), y + k, 1 - k * 0.05, m, v0 + 0.1)
    }
  }
  for (const [x, y, a, b] of front) S.clump(cx + x, cy + y, a, b, pick(), { ...base, pn: nrm(x * 1.4, y * 1.4 - ry * 0.15), pw: 0.45, bias: lift + 0.03, cast: 0.6 })
  // Stray leaves breaking the silhouette.
  for (let i = 0; i < 18; i++) {
    const t = ring[S.rng.int(ring.length)]
    const a = Math.atan2(t[1], t[0]) + S.R(-0.8, 0.8)
    const d = S.R(1, 1.12)
    const v = r.light(Math.cos(a), Math.sin(a), 0.4, 0.4) * 0.85 + lift
    r.leaf(cx + t[0] + Math.cos(a) * t[2] * d, cy + t[1] + Math.sin(a) * t[3] * d, a + S.R(-0.5, 0.5), (o.size ?? 2.3) * 1.1, (o.size ?? 2.3) * 0.65, pick(), v, 0.2, o.round ?? 0)
  }
  return { cx, cy, rx, ry }
}

export function oak(S: Scene) {
  const c = lerpC(S.f1, S.f2, 0.4)
  const m1 = S.leafMat(c)
  const m2 = S.leafMat(lerpC(c, S.f2, 0.55))
  const m3 = S.leafMat(lerpC(S.f2, [150, 170, 60], S.night ? 0 : 0.2))
  broadleaf(S, { h: S.R(14, 18), R: S.R(15, 17), wide: S.R(1.08, 1.22), trunk: 2.7, bark: S.bark, mats: [m1, m2, m1], alt: m3, altK: 0.22, size: 2.3, open: 0.3 })
  S.tuft(-4, 2.5, 2.6, 7)
  S.tuft(4, 2.5, 2.6, 7)
}

export function maple(S: Scene) {
  const red = S.rng.next() < 0.5
  const a = red ? S.f1 : S.f2
  const b = red ? S.f2 : col('#f0b040')
  const m1 = S.leafMat(a)
  const m2 = S.leafMat(lerpC(a, b, 0.45))
  const m3 = S.leafMat(b)
  const m0 = S.leafMat(lerpC(a, mulC(S.f1, 0.85), 0.5))
  broadleaf(S, { h: S.R(13, 17), R: S.R(15, 17), wide: S.R(0.98, 1.12), trunk: 2.4, bark: lerpC(S.bark, [90, 70, 64], 0.4), mats: [m0, m1, m2, m1], alt: m3, altK: 0.3, size: 2.2, star: true, density: 4, open: 0.35 })
  // Fallen leaves.
  for (let i = 0; i < 22; i++) S.r.leaf(S.R(-11, 11), S.R(-2.4, -1.2), S.R(-0.4, 0.4), 2, 1.2, i % 2 ? m1 : m3, S.R(0.3, 0.8), 0.2)
}

export function cherry(S: Scene) {
  const m1 = S.leafMat(S.f1, { depth: 0.5, lift: 0.5, cool: [130, 70, 140], warm: [255, 236, 240] })
  const m2 = S.leafMat(lerpC(S.f1, S.f2, 0.6), { depth: 0.5, lift: 0.55, cool: [140, 80, 150], warm: [255, 244, 246] })
  const m0 = S.leafMat(lerpC(S.f1, [200, 80, 130], 0.3), { depth: 0.5, lift: 0.5, cool: [120, 60, 130] })
  const bloom = S.leafMat(lerpC(S.f2, WHITE, 0.55), { depth: 0.4, lift: 0.7, cool: [170, 100, 160] })
  const t = broadleaf(S, { h: S.R(14, 17), R: S.R(15, 16.5), wide: S.R(1.2, 1.3), trunk: 2.5, bias: 0, bark: lerpC(S.deep, [96, 60, 62], 0.6), mats: [m0, m1, m2, m1], alt: m2, altK: 0.35, size: 2, round: 1, bloom, bloomK: 0.22, gnarl: 1.8, open: 0.5, hang: 7 })
  for (let i = 0; i < 12; i++) {
    const x = t.cx + S.R(-1.2, 1.2) * t.rx
    const y = S.R(t.cy + t.ry * 0.6, -5)
    S.r.leaf(Math.max(-29, Math.min(29, x)), y, S.R(0, 3), 1.3, 0.9, bloom, S.R(0.6, 0.95), 0.1, 1)
  }
  for (let i = 0; i < 26; i++) S.r.leaf(S.R(-12, 12), S.R(-2.4, -1.2), S.R(0, 3), 1.5, 1, m2, S.R(0.5, 0.9), 0.1, 1)
}

export function bush(S: Scene) {
  const b = S.b
  const c = S.night ? S.crustDark : S.crust
  const base = b.id === 'autumn' ? col('#b4562a') : b.id === 'sakura' ? lerpC(c, S.crustDark, 0.3) : lerpC(c, S.f1, 0.55)
  const m = S.leafMat(base)
  const m2 = S.leafMat(lerpC(base, b.id === 'autumn' ? S.f2 : S.night ? S.crust : S.crustLight, 0.3))
  const R = S.R(8, 10)
  const bloomC = b.id === 'sakura' ? S.f2 : b.id === 'hawaii' || S.rng.next() < 0.6 ? col(b.flowers[S.rng.int(3)]) : null
  const bloom = bloomC ? S.leafMat(bloomC, { depth: 0.45, lift: 0.5 }) : undefined
  const o: ClumpO = { size: 1.9, bias: -0.06, alt: m2, altK: 0.3, bloom, bloomK: b.id === 'sakura' ? 0.3 : b.id === 'hawaii' ? 0.2 : 0.1, star: b.id === 'autumn', density: b.id === 'autumn' ? 3.8 : 5.5 }
  const k = S.R(0.9, 1.25)
  S.clump(-S.L * R * 0.3, -R * 0.75, R * 0.8, R * 0.62, m, { ...o, bloom: undefined, bias: -0.25, pn: [-S.L * 0.5, -0.3, 0.8] })
  const parts = [
    [-0.75, -0.5, 0.6],
    [0.75, -0.48, 0.58],
    [0.05, -0.95, 0.68],
    [-0.3, -0.55, 0.6],
    [0.38, -0.5, 0.55],
  ]
  for (const [x, y, s] of parts) {
    const jx = x + S.R(-0.1, 0.1)
    const ss = s * R * S.R(0.85, 1.15)
    S.clump(jx * R * k, y * R - 1, ss * 1.15, ss * 0.9, S.rng.next() < 0.3 ? m2 : m, { ...o, pn: [jx, (y + 0.4) * 1.3, 0.7], pw: 0.45 })
  }
  S.r.groundAO(5, 0.4)
}

// ------------------------------------------------------------------ conifers

export function pine(S: Scene, snowy: boolean) {
  const { r, L } = S
  const h = S.R(36, 52)
  const c = S.b.id === 'autumn' ? col('#3e5a32') : S.f1
  const m = S.leafMat(lerpC(c, S.night ? S.f2 : mulC(c, 1.25), S.night ? 0.3 : 0.6), { lift: S.night ? 0.4 : 0.42, depth: 0.7 })
  const m2 = S.leafMat(lerpC(c, S.b.id === 'autumn' || snowy ? mulC(c, 1.5) : S.f2, 0.45), { lift: 0.42 })
  const snow = snowy ? S.snowMat() : null
  const flatM = withMat(m, { form: 0.3, rim: 0 })
  const bark = S.barkMat()
  const W = h * S.R(0.27, 0.32)
  const lean = S.R(-1, 1)
  const X = (t: number) => lean * t * t
  r.tube([[0, 3, 2.4], [0, -1, 1.7], [X(0.5), -h * 0.5, 1.1], [X(1), -h, 0.3]], bark, { streak: 0.3, grad: -0.3 })
  // Shadowed core.
  r.poly([[-W * 0.55, -7], [X(1), -h + 2], [W * 0.55, -7]], m, { bias: -0.6 })

  const tiers = Math.round(h / (snowy ? 5.6 : 5))
  const y0 = -6.5
  /** One drooping bough made of needle sprays. */
  const bough = (sx: number, sy: number, ex: number, ey: number, th: number, v: number, front: number, rear = false) => {
    const dx = ex - sx
    const len = Math.hypot(dx, ey - sy)
    const mx = sx + dx * 0.55
    const my = sy + (ey - sy) * 0.75 + 0.6
    const at = (t: number): [number, number] => {
      const u = 1 - t
      return [u * u * sx + 2 * u * t * mx + t * t * ex, u * u * sy + 2 * u * t * my + t * t * ey]
    }
    const spine = curve(sx, sy, mx, my, ex, ey, (t) => th * (0.6 + 0.5 * Math.sin(Math.min(1, t * 1.1) * Math.PI)) * (1 - t * 0.6) + 0.2, 3)
    r.tube(spine, flatM, { bias: v - 0.66, cast: front || rear ? 0 : 0.45, off: 1.4, soft: 0.7 })
    const n = Math.ceil(len * (rear ? 1 : 1.5)) + 3
    const dir = Math.atan2(ey - sy, dx)
    for (let pass = 0; pass < 2; pass++)
      for (let i = 0; i < n; i++) {
        const t = S.R(0.05, 1.02)
        const [px, py] = at(Math.min(1, t))
        const thick = th * (1 - t * 0.55)
        const off = pass ? S.R(-1, 0.1) : S.R(-0.2, 1.1)
        const spread = front ? S.R(-1.3, 1.3) : 0
        const ang = front ? Math.PI / 2 + spread : dir + (dx > 0 ? 1 : -1) * (0.25 + off * 0.5) + S.R(-0.25, 0.25)
        const l = S.R(2.6, 3.8) * (0.7 + th * 0.2)
        const vv = v + (pass ? 0.1 : -0.14) - off * 0.12 + t * 0.1 + S.R(-0.06, 0.06)
        r.leaf(px + (front ? spread * thick : 0), py + off * thick * 0.8, ang, l, 1.25, pass && S.rng.next() < 0.35 ? m2 : m, vv, 0.18)
      }
    if (snow && front) {
      for (const s of [-1, 1]) r.tube([[sx, sy + 1, th * 0.7], [sx + s * th * 0.9, (sy + ey) / 2, th * 0.75], [sx + s * th * 1.5, ey - th * 0.6, th * 0.3]], snow, { bias: 0.1 + s * L * 0.12, cast: 0.35, off: 0.7, soft: 0.4 })
    } else if (snow) {
      const cover = S.R(0.72, 0.95)
      const ph = S.R(0, 6)
      const cap: Node3[] = []
      for (let i = 0; i <= 6; i++) {
        const q = i / 6
        const t = 0.05 + q * cover
        const [px, py] = at(Math.min(1, t))
        const lump = 0.8 + 0.25 * Math.sin(q * 9 + ph)
        cap.push([px, py - th * (0.55 - t * 0.3), (th * (0.85 - t * 0.3) * lump * (0.45 + 0.55 * Math.sin(Math.PI * (0.1 + q * 0.85))) + 0.3)])
      }
      r.tube(cap, snow, { bias: (v - 0.45) * 0.8 + 0.14, pn: [(ex / W) * 0.8, -0.8, 0.6], pw: 0.4, cast: 0.35, off: 0.7, soft: 0.4 })
    }
  }

  for (let i = 0; i < tiers; i++) {
    const t = i / tiers
    const y = y0 + (-h + 4 - y0) * Math.pow(t, 0.95)
    const w = W * Math.pow(1 - t, 0.85) * S.R(0.93, 1.05) * (i === 0 ? 0.9 : 1) + 1.2
    const x = X(t)
    const th = 1.1 + (1 - t) * 1.5
    const drop = w * 0.42 + 1
    const lift = t * 0.12
    const sides = [-L, L]
    // Rear boughs.
    if (!snowy) for (const s of sides) bough(x, y - drop - 1.5, x + s * w * 0.72, y - 1.4 + S.R(-0.5, 0.5), th * 0.9, 0.14 + lift + (s === L ? 0.12 : 0), 0, true)
    for (const s of sides) bough(x, y - drop, x + s * w * S.R(0.93, 1.05), y + S.R(-0.6, 0.8), th, (s === L ? 0.54 : 0.22) + lift, 0)
    for (const s of sides) bough(x + s * 0.3, y - drop * 0.9, x + s * w * S.R(0.45, 0.6), y + 1.6 + th * 0.4, th, (s === L ? 0.52 : 0.32) + lift, 0)
    bough(x, y - drop * 0.8, x + S.R(-1, 1), y + 2 + th * 0.5, th * 1.1, 0.42 + lift, 1)
  }
  // Leader.
  const tx = X(1)
  r.tube([[tx, -h + 9, 0.9], [tx, -h + 3, 0.5], [tx, -h, 0.15]], flatM, { bias: -0.2 })
  for (let i = 0; i < 26; i++) {
    const t = i / 26
    const s = i % 2 ? 1 : -1
    const l = 3.4 - t * 2
    r.leaf(tx + s * l * 0.35, -h + 8 - t * 9, -Math.PI / 2 + s * (1.9 - t * 1.1), l, 1.1, m, (s === L ? 0.66 : 0.32) + S.R(-0.06, 0.06), 0.15)
  }
  if (snow) {
    r.tube([[tx - 1.6, -h + 6, 0.5], [tx, -h + 3.5, 1.2], [tx + 1.6, -h + 6, 0.5]], snow, { bias: 0.15 })
    S.snowMound(0, 5, 1.6)
  } else S.tuft(0, 4, 3, 10)
}

/** Trunk height and half-width of a redwood sprite. */
export const REDWOOD = { w: 60, h: 180 }

/** A coast redwood: a massive furrowed trunk, bare below, with short drooping boughs high up. */
export function redwood(S: Scene) {
  const { r, L } = S
  const h = S.R(150, 170)
  const r0 = S.R(5.6, 7)
  const red = lerpC(col('#a4563a'), S.bark, 0.2)
  const bark = S.mat(red, { depth: 0.66, lift: 0.4, tex: 0.2, tf: 0.8, bump: 1.4, rim: 0.4, warm: lerpC(S.glow, [255, 190, 130], 0.5) })
  const c = S.f1
  const m = S.leafMat(lerpC(c, mulC(c, 1.2), 0.5), { depth: 0.72 })
  const m2 = S.leafMat(lerpC(c, S.f2, 0.55), { lift: 0.45 })
  const flatM = withMat(m, { form: 0.3, rim: 0 })
  const lean = S.R(-2.5, 2.5)
  const X = (t: number) => lean * t * t
  const rad = (t: number) => r0 + (1.6 - r0) * Math.pow(t, 0.85)
  const crown = S.R(0.4, 0.48)

  const bough = (t: number, s: number, v: number, rear: boolean) => {
    const len = (5 + 17 * Math.pow(1 - t, 0.8)) * S.R(0.75, 1.1) * (rear ? 0.85 : 1)
    const sx = X(t) + s * rad(t) * 0.4
    const sy = -h * t
    const ex = Math.max(-28, Math.min(28, sx + s * len))
    const ey = sy + len * S.R(0.3, 0.55)
    const mx = sx + (ex - sx) * 0.55
    const my = sy - len * 0.12
    const th = 0.7 + (1 - t) * 1.1
    const at = (q: number): [number, number] => {
      const u = 1 - q
      return [u * u * sx + 2 * u * q * mx + q * q * ex, u * u * sy + 2 * u * q * my + q * q * ey]
    }
    r.tube(curve(sx, sy, mx, my, ex, ey, (q) => th * (1 - q * 0.7) + 0.15, 4), flatM, { bias: v - 0.6, cast: rear ? 0 : 0.4, off: 1.2, soft: 0.7 })
    const n = Math.ceil(len * (rear ? 1.1 : 1.7)) + 3
    for (let pass = 0; pass < 2; pass++)
      for (let i = 0; i < n; i++) {
        const q = S.R(0.08, 1.02)
        const [px, py] = at(Math.min(1, q))
        const hang = pass ? S.R(-0.6, 0.2) : S.R(0, 1.3)
        const ang = Math.PI / 2 + s * S.R(-0.1, 0.8) - s * (pass ? 0.5 : 0)
        const vv = v + (pass ? 0.1 : -0.14) - hang * 0.1 + q * 0.08 + S.R(-0.06, 0.06)
        r.leaf(px, py + hang * th * 1.4, ang, S.R(2.6, 3.8), 1.2, pass && S.rng.next() < 0.35 ? m2 : m, vv, 0.18)
      }
  }

  const tiers = Math.round((h * (1 - crown)) / 6.5)
  const tierAt = (i: number) => crown + (1 - crown) * Math.pow(i / tiers, 0.95) * 0.97
  for (let i = 0; i < tiers; i++) for (const s of [-L, L]) if (S.rng.next() < 0.85) bough(tierAt(i) + S.R(0, 0.012), s, 0.12 + (s === L ? 0.1 : 0), true)

  // Buttressed trunk with deep vertical furrows.
  const spine: Node3[] = []
  for (let i = 0; i <= 16; i++) {
    const t = i / 16
    const flare = Math.max(0, 1 - t / 0.09)
    spine.push([X(t), 3 - (h + 3) * t, rad(t) + flare * flare * r0 * 0.6])
  }
  for (const s of [-1, 1]) r.tube([[s * r0 * 0.5, -9, r0 * 0.55], [s * r0 * 1.1, -3, r0 * 0.42], [s * (r0 * 1.7 + 0.6), 2, r0 * 0.28]], bark, { streak: 0.3, bias: -0.06 })
  r.tube(spine, bark, {
    streak: 0.5,
    grad: -0.22,
    bias: 0.06,
    cast: 0.5,
    off: 1.6,
    fn: (s, t, ac) => {
      // Fire scars and moss near the foot.
      if (t < 0.06) s.v -= (0.06 - t) * 3 * (0.5 + 0.5 * Math.sin(ac * 5 + lean))
    },
  })
  // Stubs of shed limbs on the bare trunk.
  for (let i = 0; i < 4; i++) {
    const t = S.R(0.14, crown - 0.03)
    const s = S.rng.next() < 0.5 ? -1 : 1
    const bx = X(t) + s * rad(t) * 0.8
    S.limb(bx, -h * t, bx + s * S.R(2.5, 5), -h * t - S.R(0.5, 2), 0.7, 0.25, bark, 0.1, { bias: -0.1 })
  }

  for (let i = 0; i < tiers; i++) {
    const t = tierAt(i) + 0.015
    const lift = ((t - crown) / (1 - crown)) * 0.12
    for (const s of [-L, L]) if (S.rng.next() < 0.92) bough(t + S.R(0, 0.012), s, (s === L ? 0.54 : 0.24) + lift, false)
    if (i % 2 === 0) {
      // A spray hanging across the trunk.
      const y = -h * t
      for (let k = 0; k < 9; k++) r.leaf(X(t) + S.R(-1, 1) * rad(t) * 1.2, y + S.R(0, 4), Math.PI / 2 + S.R(-0.9, 0.9), S.R(2.6, 3.6), 1.2, S.rng.next() < 0.4 ? m2 : m, 0.4 + lift + S.R(-0.08, 0.08), 0.18)
    }
  }
  // Leader.
  const tx = X(1)
  for (let i = 0; i < 22; i++) {
    const t = i / 22
    const s = i % 2 ? 1 : -1
    const l = 3.6 - t * 2
    r.leaf(tx + s * l * 0.35, -h + 6 - t * 9, -Math.PI / 2 + s * (1.9 - t * 1.1), l, 1.1, m, (s === L ? 0.64 : 0.32) + S.R(-0.06, 0.06), 0.15)
  }
  S.tuft(-r0 - 2, 4, 3.4, 9)
  S.tuft(r0 + 2, 4, 3.4, 9)
}

/** A wind-shaped coastal cypress: a twisting trunk under a flat, spreading crown. */
export function cypress(S: Scene) {
  const c = lerpC(S.f1, col('#1f4a38'), 0.35)
  const m0 = S.leafMat(mulC(c, 0.82), { depth: 0.72 })
  const m1 = S.leafMat(c, { depth: 0.7 })
  const m2 = S.leafMat(lerpC(c, S.f2, 0.5))
  const m3 = S.leafMat(lerpC(S.f2, [150, 170, 80], 0.3))
  broadleaf(S, { h: S.R(16, 20), R: S.R(13, 14.5), wide: S.R(1.42, 1.56), trunk: 2.3, bark: lerpC(S.bark, [120, 104, 96], 0.55), mats: [m0, m1, m2, m1], alt: m3, altK: 0.2, size: 1.7, density: 6.2, gnarl: 2.3, open: 0.5, droop: 0.15 })
  S.tuft(-4, 2.5, 2.6, 7)
  S.tuft(4, 2.5, 2.6, 7)
}

// ------------------------------------------------------------------ small plants

export function flowers(S: Scene) {
  const { r } = S
  const stemC = lerpC(S.crustDark, S.crust, 0.35)
  const g = S.leafMat(stemC)
  const g2 = S.leafMat(lerpC(S.crust, S.f2, 0.3))
  const eye = S.mat('#f0a020', { depth: 0.5 })
  const kinds = S.b.flowers.map((f) => S.leafMat(col(f), { depth: 0.42, lift: 0.5, cool: [110, 80, 150] }))
  const main = S.rng.int(3)
  const style = S.rng.int(3)
  // Back blades.
  const gb = withMat(g, { form: 0.4 })
  for (let i = 0; i < 26; i++) {
    const x = S.R(-10, 10)
    const h = S.R(4, 9) * (1 - Math.abs(x) / 22)
    const lean = x * 0.35 + S.R(-2, 2)
    r.tube(curve(x, 2, x + lean * 0.2, -h * 0.6, x + lean, -h, (t) => 0.75 * (1 - t) + 0.08, 5), gb, { bias: -0.25 + S.R(0, 0.2), grad: 0.25 })
  }
  const heads: [number, number, number, number][] = []
  const n = 9
  for (let i = 0; i < n; i++) {
    const x = -9 + (18 * (i + S.R(0.1, 0.9))) / n
    const h = S.R(7, 14) * (1.1 - Math.abs(x) / 20)
    heads.push([x, x * 1.25 + S.R(-1.5, 1.5), -h, i])
  }
  heads.sort((a, b) => a[2] - b[2])
  heads.forEach(([x, hx, hy, i], k) => {
    const depth = (k / n) * 0.2 - 0.1
    r.tube(curve(x * 0.8, 2, x, hy * 0.5, hx, hy, () => 0.36, 6), g, { bias: depth })
    const s = S.rng.next() < 0.5 ? -1 : 1
    r.leaf(x + s * 1.3 + (hx - x) * 0.3, hy * 0.4, s > 0 ? -0.6 : Math.PI + 0.6, 3.6, 1.5, g2, 0.5 + depth + s * S.L * 0.1, 0.3)
    const ci = S.rng.next() < 0.6 ? main : i % 3
    const m = kinds[ci]
    const v = 0.62 + depth + (hx / 12) * S.L * 0.1
    const kind = (style + (ci === main ? 0 : 1)) % 3
    if (kind === 0) {
      // Daisy.
      r.wash(hx, hy + 0.8, 3, 3, r.shadeC, 0.3)
      S.blossom(hx, hy, 2.1, m, v, 7)
      r.blob(hx, hy, 0.85, 0.85, eye, { bias: 0.1 })
    } else if (kind === 1) {
      // Cup bloom.
      for (const q of [-1, 1, 0]) r.leaf(hx + q * 0.8, hy - 0.6 - (q ? 0 : 0.2), -Math.PI / 2 + q * 0.45, 3.6, 2.3, m, v + q * S.L * 0.18 + (q ? -0.05 : 0.08), 0.3, 1)
    } else {
      // Spike of florets.
      for (let j = 0; j < 9; j++) {
        const t = j / 9
        const q = j % 2 ? 1 : -1
        r.leaf(hx + q * 0.6 * (1 - t * 0.6), hy + 2.5 - t * 6, -Math.PI / 2 + q * 0.9, 2 - t * 0.7, 1.5 - t * 0.4, m, v - 0.1 + t * 0.2 + q * S.L * 0.12, 0.25, 1)
      }
    }
  })
  for (let i = 0; i < 18; i++) {
    const x = S.R(-10, 10)
    const h = S.R(3, 6)
    r.leaf(x, -h * 0.5 - 0.5, -Math.PI / 2 + x * 0.06 + S.R(-0.3, 0.3), h * 1.4, 1.3, g2, S.R(0.4, 0.7), 0.25)
  }
  r.groundAO(4, 0.35)
}

export function agave(S: Scene) {
  const { r, L } = S
  const c = lerpC(lerpC(S.f1, S.f2, 0.5), [90, 140, 140], 0.3)
  const m = S.leafMat(mulC(c, 0.9), { spec: 0.1, shin: 14, rim: 0.5, lift: 0.35, warm: lerpC(S.glow, [190, 230, 200], 0.6) })
  const edge = lerpC(S.glow, [240, 220, 150], 0.5)
  const tipC = col('#5a2a24')
  const blade = (a: number, len: number, w: number, bias: number) => {
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const x0 = ca * 2
    const ex = ca * len * 1.05
    const ey = -2 + sa * len
    const pts = curve(x0, 1, x0 + ca * len * 0.75, -2 + sa * len * 0.45 - 1 + Math.abs(ca) * 2, ex, ey, (t) => w * Math.pow(1 - t, 0.75) * (0.8 + 0.5 * Math.sin(t * 3)) + 0.08, 9)
    r.tube(pts, m, {
      fold: 0.6,
      bias,
      grad: 0.3,
      cast: 0.45,
      off: 1,
      fn: (s, t, ac) => {
        if (Math.abs(ac) > 0.8) s.tint(edge, 0.3)
        if (t > 0.86) s.tint(tipC, sstep(0.86, 0.95, t))
      },
    })
  }
  const k = S.R(0.9, 1.15)
  const up = -Math.PI / 2
  for (let i = -3; i <= 3; i++) blade(up + i * 0.36 + S.R(-0.08, 0.08), (14 - Math.abs(i) * 0.8) * k, 2.1, -0.32 + i * L * 0.03)
  for (let i = -2; i <= 2; i++) blade(up + i * 0.5 + 0.2 * (i % 2) + S.R(-0.08, 0.08), (12.5 - Math.abs(i) * 0.6) * k, 2.3, -0.18 + i * L * 0.05)
  for (const i of [-1.5, 1.5, -0.5, 0.5]) blade(up + i * 0.62 + S.R(-0.1, 0.1), (10 - Math.abs(i)) * k, 2.3, -0.1 + i * L * 0.06)
  r.groundAO(4, 0.4)
}

export function cactus(S: Scene) {
  const { r, L } = S
  const h = S.R(24, 36)
  const m = S.leafMat(lerpC(S.f1, S.f2, 0.25), { spec: 0.12, shin: 10, rim: 0.55, tex: 0.08, tf: 0.8, lift: 0.45 })
  const spineC = lerpC(S.glow, WHITE, 0.5)
  const R = S.R(2.9, 3.4)
  const spines = (pts: Node3[], ribs: number) => {
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0, r0] = pts[i - 1]
      const [x1, y1] = pts[i]
      const len = Math.hypot(x1 - x0, y1 - y0)
      const tx = (x1 - x0) / len
      const ty = (y1 - y0) / len
      for (let d = 0.5; d < len; d += 1.7) {
        const px = x0 + tx * d
        const py = y0 + ty * d
        for (let k = -ribs; k <= ribs; k++) {
          const ac = Math.sin((k * Math.PI) / (ribs * 2))
          if (Math.abs(ac) > 0.95) continue
          const qx = px - ty * ac * r0
          const qy = py + tx * ac * r0 + (k % 2) * 0.8
          const lit = (qx - px) * L
          r.dot(qx, qy, 0.2, spineC, lit > 0 ? 0.75 : 0.3, true)
        }
        for (const s of [-1, 1]) {
          const ex = px - ty * s * r0
          const ey = py + tx * s * r0
          r.line(ex, ey, ex - ty * s * 0.9 + tx * 0.3, ey + tx * s * 0.9 + ty * 0.3, 0.22, spineC, 0.55)
        }
      }
    }
  }
  const tops: [number, number][] = []
  const arm = (s: number, at: number, out: number, rise: number, ar: number) => {
    const y = -h * at
    const pts: Node3[] = [[0, y, ar * 1.05]]
    const bendR = 3
    pts.push([s * (out - bendR), y + 0.3, ar])
    for (let i = 1; i <= 5; i++) {
      const a = (i / 5) * (Math.PI / 2)
      pts.push([s * (out - bendR + Math.sin(a) * bendR), y + 0.3 - bendR + Math.cos(a) * bendR, ar])
    }
    pts.push([s * out, y - bendR - rise * 0.5, ar * 1.02], [s * (out + 0.2), y - bendR - rise, ar * 0.92])
    r.tube(pts, m, { ribs: 3, ribK: 0.8, bias: -0.12, grad: 0.14 })
    spines(pts.slice(1), 3)
    tops.push([s * (out + 0.2), y - bendR - rise - ar * 0.8])
  }
  const first = S.rng.next() < 0.5 ? 1 : -1
  const v = S.rng.next()
  arm(first, S.R(0.32, 0.45), S.R(7, 8.5), h * S.R(0.22, 0.34), R * 0.68)
  if (v < 0.8) arm(-first, S.R(0.48, 0.6), S.R(6, 7.5), h * S.R(0.16, 0.26), R * 0.62)
  const body: Node3[] = [[0, 3, R * 0.95], [0, -h * 0.3, R], [0.3, -h * 0.65, R * 1.04], [0.2, -h, R * 0.95]]
  const cork = lerpC(S.crustDark, S.deep, 0.4)
  r.tube(body, m, {
    ribs: 4,
    ribK: 0.8,
    cast: 0.5,
    off: 1.5,
    fn: (s, t) => {
      // Corky, sun-scorched foot.
      if (t < 0.25) s.tint(cork, (0.25 - t) * 2.2)
    },
  })
  spines(body, 4)
  tops.unshift([0.2, -h - R * 0.85])
  const bloom = S.leafMat(S.rng.next() < 0.6 ? col('#ff6a8a') : col('#ffd060'), { depth: 0.45, lift: 0.5 })
  tops.forEach(([x, y], i) => {
    if (i > 0 && S.rng.next() < 0.4) return
    const n = i ? 1 : 3
    for (let k = 0; k < n; k++) {
      const bx = x + (k - (n - 1) / 2) * 1.7
      const by = y + (k === 1 || n === 1 ? -0.3 : 0.5)
      S.blossom(bx, by, 1.35, bloom, 0.7)
      r.dot(bx, by, 0.4, [255, 220, 120])
    }
  })
  const st = S.stoneMat()
  S.boulder(-L * 5.5, 0, 3.4, 4.8, st, { n: 6, cracks: 0 })
  S.boulder(L * 5, 0, 2.6, 4, st, { n: 6, cracks: 0 })
  r.groundAO(4, 0.35)
}

// ------------------------------------------------------------------ tropical

/** A feathered frond along a quadratic spine. */
function frond(S: Scene, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, len: number, m: Mat, v: number, o: { n?: number; wid?: number; droop?: number; sweep?: number } = {}) {
  const { r } = S
  const n = o.n ?? 16
  const wid = o.wid ?? 1.3
  const droop = o.droop ?? 0.8
  const sweep = o.sweep ?? 0.7
  const at = (t: number) => {
    const u = 1 - t
    return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]
  }
  for (const side of [1, -1]) {
    for (let i = 0; i < n; i++) {
      const t = 0.12 + (0.88 * (i + (side > 0 ? 0.5 : 0))) / n
      const [px, py] = at(t)
      const [qx, qy] = at(t + 0.02)
      const a = Math.atan2(qy - py, qx - px)
      // side -1 is the upper side of the frond.
      const flip = Math.cos(a) >= 0 ? 1 : -1
      let la = a + side * flip * (1.25 - sweep * 0.6 - t * 0.3)
      let dx = Math.cos(la)
      let dy = Math.sin(la) + droop * (0.5 + t * 0.6)
      const dl = Math.hypot(dx, dy)
      dx /= dl
      dy /= dl
      la = Math.atan2(dy, dx)
      const l = len * Math.pow(Math.sin(Math.PI * Math.min(0.98, 0.15 + t * 0.85)), 0.7) * S.R(0.88, 1.1) + 0.8
      const lit = (dx * r.lx + dy * r.ly) * 0.15
      const vv = v + (side < 0 ? 0.12 : -0.12) + lit + t * 0.08 + S.R(-0.05, 0.05)
      r.leaf(px + dx * l * 0.48, py + dy * l * 0.48, la, l, wid, m, vv, 0.3)
    }
    if (side > 0) {
      const rc = Raster.at(m, v + 0.15)
      for (let i = 0; i < 8; i++) {
        const [ax, ay] = at(i / 8)
        const [bx, by] = at((i + 1) / 8)
        r.line(ax, ay, bx, by, 0.8 - i * 0.08, rc, 1, 0.72 - i * 0.08)
      }
    }
  }
}

export function palm(S: Scene) {
  const { r, L } = S
  const h = S.R(36, 48)
  const dir = S.rng.next() < 0.5 ? -1 : 1
  const bend = dir * S.R(4, 9)
  const bark = S.mat(S.dusk('#a07c5c'), { depth: 0.6, lift: 0.4, tex: 0.14, tf: 1, bump: 1, rim: 0.45 })
  const m1 = S.leafMat(S.f1, { lift: 0.45 })
  const m2 = S.leafMat(lerpC(S.f1, S.f2, 0.6), { lift: 0.45 })
  const tx = bend
  const ty = -h
  const F = S.R(18, 21)
  const draw = (a: number, len: number, lift: number, drop: number, v: number, m: Mat) => {
    let ex = tx + Math.cos(a) * len
    ex = Math.max(-27, Math.min(27, ex))
    const ey = ty + Math.sin(a) * len * 0.55 + drop
    frond(S, tx, ty, tx + (ex - tx) * 0.55, ty - lift + Math.sin(a) * 6, ex, ey, 6.2, m, v, { n: 14, wid: 1.4, droop: 0.8 })
  }
  const lit = (a: number) => Math.cos(a) * L * 0.14
  // Rear fronds.
  for (const a of [-2.6, -1.95, -1.2, -0.55]) {
    const aa = a + S.R(-0.12, 0.12)
    draw(aa, F * S.R(0.8, 0.95), 11, 3, 0.18 + lit(aa), m1)
  }
  const spine = bez([0, 3, -dir * 1.5, -h * 0.45, bend * 0.9, -h * 0.6, tx, ty], (t) => 1.35 + 0.9 * (1 - t) + Math.max(0, 0.15 - t) * 9, 18)
  r.tube(spine, bark, {
    rings: 0.55,
    ringK: 0.22,
    fn: (s, t) => {
      s.v -= sstep(0.75, 1, t) * 0.35
    },
  })
  // Hanging dry skirt and crown shaft.
  const dry = S.mat(S.dusk('#9a7a48'), { depth: 0.6 })
  for (let i = 0; i < 9; i++) r.leaf(tx + S.R(-1.8, 1.8), ty + 2.5, Math.PI / 2 + S.R(-0.6, 0.6), 4.5, 1.3, dry, S.R(0.2, 0.5), 0.2)
  for (const a of [Math.PI + 0.05, -0.05]) {
    const aa = a + S.R(-0.1, 0.1)
    draw(aa, F, 7, 10, 0.36 + lit(aa), m1)
  }
  for (const a of [-2.45, -0.7]) {
    const aa = a + S.R(-0.12, 0.12)
    draw(aa, F * 0.95, 12, 7, 0.48 + lit(aa), m2)
  }
  const nut = S.mat(S.dusk('#6e5028'), { spec: 0.3, shin: 14, rim: 0.4 })
  for (const [x, y] of [[-1.6, 2.2], [1.7, 2.4], [0, 3.4]]) r.blob(tx + x, ty + y, 1.6, 1.8, nut, { cast: 0.5, off: 0.6 })
  for (const s of [-L, L]) {
    const ex = tx + s * F * 0.5
    frond(S, tx, ty - 0.5, tx + s * F * 0.45, ty - 9, ex, ty + 9, 5.5, m2, s === L ? 0.56 : 0.36, { n: 12, wid: 1.35, droop: 0.9 })
  }
  r.groundAO(4, 0.3)
}

export function fern(S: Scene) {
  const { r, L } = S
  const m1 = S.leafMat(S.f1)
  const m2 = S.leafMat(lerpC(S.f1, S.f2, 0.65))
  const k = S.R(0.95, 1.2)
  const one = (a: number, len: number, v: number, m: Mat) => {
    const ex = Math.cos(a) * len * 1.1
    const ey = -2 + Math.sin(a) * len * 0.95
    frond(S, Math.cos(a) * 1.5, 1, Math.cos(a) * len * 0.45, -2 + Math.sin(a) * len * 1.25 - 3, ex, ey + Math.abs(Math.cos(a)) * 3, 3.6 * k, m, v + Math.cos(a) * L * 0.12, { n: 12, wid: 1.5, droop: 0.25, sweep: 0.5 })
  }
  for (let i = 0; i < 5; i++) one(-Math.PI + 0.45 + (i / 4) * (Math.PI - 0.9) + S.R(-0.1, 0.1), 14 * k, 0.22, m1)
  // Broad leaves behind the blooms.
  for (const s of [-1, 1]) r.tube(curve(0, 1, s * 5, -9, s * 10, -6, (t) => 2.6 * Math.sin(Math.PI * (0.1 + t * 0.9)) + 0.1, 8), m1, { fold: 0.5, bias: -0.1, cast: 0.4 })
  for (let i = 0; i < 4; i++) one(-Math.PI + 0.3 + (i / 3) * (Math.PI - 0.6) + S.R(-0.1, 0.1), 12 * k, 0.42, i % 2 ? m2 : m1)
  const cols = [S.b.flowers[0], S.b.flowers[1]]
  const spots = [[L * 4, -9], [-L * 5, -6.5], [L * 0.5, -5]]
  spots.forEach(([x, y], i) => {
    if (i === 2 && S.rng.next() < 0.5) return
    const fm = S.leafMat(col(cols[i % 2]), { depth: 0.45, lift: 0.5 })
    r.wash(x, y + 1, 4, 4, r.shadeC, 0.4)
    S.blossom(x, y, i ? 2.1 : 2.6, fm, 0.68)
    r.dot(x, y, 0.7, [200, 40, 60])
    r.line(x, y, x + 0.8, y - 1.2, 0.35, [255, 230, 120])
  })
  for (const s of [-1, 1]) one(-Math.PI / 2 + s * 1.25, 9 * k, 0.5, m2)
  r.groundAO(4, 0.4)
}
