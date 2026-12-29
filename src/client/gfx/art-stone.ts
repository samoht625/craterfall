import { Raster, clamp01, col, curve, fz, lerpC, mulC, nz, rampLut, mat, spline, sstep, withMat, type Col, type Mat, type Node3, type Pt } from './art-raster'
import { TAU, WHITE, type Scene } from './art-scene'

function coverFor(S: Scene): Mat | undefined {
  const d = S.b.dressing
  if (d === 'sand' || d === 'rock') return undefined
  if (d === 'snow') return S.snowMat()
  const c = S.b.id === 'autumn' ? lerpC(S.crust, [110, 120, 50], 0.5) : S.night ? lerpC(S.crustDark, S.crust, 0.4) : lerpC(S.crust, S.crustDark, 0.45)
  return S.leafMat(c, { tex: 0.3, tf: 1.4, bump: 1.5, rim: 0 })
}

export function rock(S: Scene) {
  const { r, L, b } = S
  const w = S.R(8, 11)
  const h = S.R(10, 14)
  const sed = b.geology === 'sandstone' || b.geology === 'ochre'
  const base = b.id === 'tropical' ? lerpC(S.stone, col(b.rock), 0.6) : S.stone
  const m = S.stoneMat(base)
  const cover = coverFor(S)
  const o = { cover, coverK: b.dressing === 'snow' ? 0.32 : 0.2, strata: sed ? 0.55 : 0, top: sed ? 0.6 : S.R(0.8, 1.15), jag: sed ? 0.08 : 0.13 }
  const side = S.rng.next() < 0.5 ? 1 : -1
  if (S.rng.next() < 0.75) S.boulder(side * w * 0.9, 0, w * 0.55, h * 0.65, m, { ...o, n: 6, bias: -0.1, cracks: 0 })
  S.boulder(0, 0, w, h, m, { ...o, n: 8, cast: 0.5, cracks: 1 })
  S.boulder(-side * w * 0.85, 0.5, w * 0.42, h * 0.45, m, { ...o, cover: b.dressing === 'snow' ? cover : undefined, n: 6, cast: 0.4, cracks: 0 })
  S.boulder(-side * w * 1.4, 0, 2.6, 4.4, m, { n: 6, cracks: 0, top: 1 })
  if (b.emit >= 0.6 && b.geology === 'basalt') {
    lavaCrack(S, [[-w * 0.3, -h * 0.6], [-w * 0.1, -h * 0.4], [-w * 0.18, -h * 0.25], [w * 0.05, 0]], 0.5)
  }
  r.groundAO(5, 0.45)
  if (b.dressing === 'grass' || b.dressing === 'moss') {
    S.tuft(-w * 0.9 * L, 3, 3, 7)
    S.tuft(w * 0.5, 2.5, 2.6, 6)
  }
}

function lavaCrack(S: Scene, pts: Pt[], w: number) {
  const hot = lerpC(S.fleck, [255, 240, 170], 0.7)
  for (const [x, y] of pts) S.r.wash(x, y, 3, 3, S.fleck, 0.16, true)
  S.r.path(pts, w * 2.2, mulC(S.fleck, 0.8), 0.6, true, 0.6)
  S.r.path(pts, w * 1.2, S.fleck, 1, true, 0.6)
  S.r.path(pts, w * 0.5, hot, 1, true, 0.5)
}

// ------------------------------------------------------------------ crystals

type GemKind = 'gem' | 'ice' | 'glass'

/** A hexagonal prism with a pointed termination, three faces toward the viewer. */
function prism(S: Scene, x: number, y: number, len: number, w: number, a: number, c: Col, kind: GemKind, bias = 0) {
  const { r, L } = S
  const ca = Math.cos(a)
  const sa = Math.sin(a)
  const P = (u: number, v: number): Pt => [x + u * ca - v * sa, y + u * sa + v * ca]
  const N = (u: number, v: number, z: number): [number, number, number] => [u * ca - v * sa, u * sa + v * ca, z]
  const turn = S.R(-0.25, 0.25)
  const shoulder = kind === 'gem' ? S.R(0.68, 0.8) : kind === 'ice' ? S.R(0.45, 0.65) : S.R(0.3, 0.55)
  const tipU = S.R(-0.3, 0.3) * w
  const taper = kind === 'gem' ? 0.95 : kind === 'ice' ? 0.8 : 0.85
  const xs = [-1, -0.38 + turn, 0.42 + turn, 1]
  const yS = -len * shoulder
  const bot = xs.map((q, i) => P(q * w * (kind === 'gem' ? 0.9 : 1.1), 4 + (i % 3 ? 1 : 0)))
  const sh = xs.map((q, i) => P(q * w * taper, yS + (i === 0 || i === 3 ? 0 : w * 0.35) + (kind === 'gem' ? 0 : S.R(-1.5, 1.5))))
  const tip = P(tipU, -len)
  const deepC = kind === 'glass' ? mulC(c, 0.5) : lerpC(satDeep(c), S.deep, 0.35)
  let m: Mat
  switch (kind) {
    case 'gem':
      m = mat(rampLut([[0, deepC], [0.35, lerpC(deepC, c, 0.55)], [0.65, c], [1, lerpC(c, WHITE, 0.7)]]), { wrap: 0.5, rim: 0, alpha: 0.9 })
      break
    case 'ice':
      m = mat(rampLut([[0, lerpC(deepC, [40, 90, 150], 0.5)], [0.4, lerpC(c, [60, 130, 190], 0.45)], [0.7, c], [1, lerpC(WHITE, S.glow, 0.25)]]), { wrap: 0.4, rim: 0, alpha: 0.9 })
      break
    case 'glass':
      m = mat(rampLut([[0, [6, 5, 9]], [0.5, c], [0.8, lerpC(c, [100, 84, 120], 0.45)], [1, lerpC(c, [190, 170, 210], 0.7)]]), { wrap: 0.1, rim: 0 })
      break
    default: {
      const never: never = kind
      return never
    }
  }
  const outline = [bot[0], sh[0], tip, sh[3], bot[3]]
  r.poly(outline, withMat(m, { alpha: 1 }), { bias: -1, cast: 0.4, off: 1.2, fn: (s) => (s.a = 0.55) })
  const inner = lerpC(c, WHITE, 0.5)
  const seed = S.R(0, 10)
  const faceN: [number, number][] = [[-0.85, 0.5], [turn * 0.8, 1], [0.85, 0.5]]
  for (let i = 0; i < 3; i++) {
    const [fu, fzz] = faceN[i]
    const body: Pt[] = [bot[i], sh[i], sh[i + 1], bot[i + 1]]
    const grow = (pts: Pt[]): Pt[] => {
      const gx = pts.reduce((s, p) => s + p[0], 0) / pts.length
      const gy = pts.reduce((s, p) => s + p[1], 0) / pts.length
      return pts.map(([px, py]) => [px + (px - gx) * 0.04, py + (py - gy) * 0.02])
    }
    r.poly(grow(body), m, {
      n: N(fu, -0.1, fzz),
      bias: bias - (kind === 'glass' ? 0.2 : 0.08),
      fn: (s, px, py, edge) => {
        const u = (px - x) * ca + (py - y) * sa
        const t = ((px - x) * sa - (py - y) * ca) / len
        const q = nz(u * 0.5 + seed, t * 3 + seed)
        if (kind === 'glass') {
          // Conchoidal ripples and a sharp sky reflection.
          const rip = Math.sin(Math.hypot(u - w * 0.5, (t - 0.4) * len) * 1.6)
          s.v += rip * 0.04 + (q - 0.5) * 0.15
          const band = Math.abs(((t * 2.2 + u * 0.12 + seed) % 1) - 0.5)
          if (band < 0.06) s.v += 0.22 * (1 - band / 0.06)
          s.glow(S.fleck, clamp01(0.3 - t) * 0.9)
        } else {
          s.v += (t - 0.4) * 0.35 + (q - 0.5) * 0.25
          // Light gathered inside the stone, strongest opposite the lit face.
          const core = clamp01(1 - Math.abs(u + L * w * 0.25 * ca) / (w * 0.9)) * Math.sin(clamp01(t * 1.25) * Math.PI)
          s.glow(kind === 'gem' ? c : inner, core * (kind === 'gem' ? 0.55 : 0.25))
          const veil = Math.abs(fz(u * 0.8 + seed, t * 5) - 0.5)
          if (veil < 0.03) s.v += 0.18
          if (edge < 0.35) s.v += 0.1
          s.a = 0.82 + 0.18 * clamp01(1 - edge)
        }
      },
    })
    r.poly(grow([sh[i], tip, sh[i + 1]]), m, {
      n: N(fu * 0.9, -0.75, fzz * 0.8),
      bias: bias + (kind === 'glass' ? -0.15 : 0.06),
      fn: (s, px, py) => {
        const t = ((px - x) * sa - (py - y) * ca) / len
        s.v += (t - shoulder) * 0.6
      },
    })
  }
  // Internal fracture planes.
  if (kind !== 'glass') {
    for (let k = 0; k < 2; k++) {
      const v0 = -len * S.R(0.15, 0.55)
      const p0 = P(-w * 0.6, v0)
      const p1 = P(w * S.R(0.1, 0.6), v0 - len * S.R(0.1, 0.25))
      const p2 = P(w * 0.1, v0 + len * 0.05)
      r.poly([p0, p1, p2], withMat(m, { alpha: 0.3, form: 0 }), { bias: 0.4 })
    }
  }
  const edgeC = kind === 'glass' ? lerpC(S.glow, [220, 200, 255], 0.5) : lerpC(c, WHITE, 0.75)
  const li = L * ca > 0 ? 2 : 1
  const oi = L * ca > 0 ? 3 : 0
  const ea = kind === 'glass' ? 0.7 : 0.75
  r.path([P(xs[li] * w, -len * 0.15), sh[li], tip], 0.4, edgeC, ea, true)
  r.path([sh[oi], tip], 0.5, edgeC, 0.9, true)
  r.path([bot[oi], sh[oi]], 0.4, kind === 'glass' ? S.glow : edgeC, 0.5, true)
  r.path([sh[0], sh[1], sh[2], sh[3]], 0.3, edgeC, 0.45, true)
  if (kind !== 'glass') {
    const g = sh[li]
    r.glow(g[0], g[1], 2.6, WHITE, 0.7)
    r.line(g[0] - 1.6, g[1], g[0] + 1.6, g[1], 0.25, WHITE, 0.8)
    r.line(g[0], g[1] - 1.6, g[0], g[1] + 1.6, 0.25, WHITE, 0.8)
  }
}

function satDeep(c: Col): Col {
  const l = (c[0] + c[1] + c[2]) / 3
  // Push the hue toward violet as it darkens.
  return [Math.max(0, (l + (c[0] - l) * 1.6) * 0.45 + 30), Math.max(0, (l + (c[1] - l) * 1.6) * 0.3 + 10), Math.max(0, (l + (c[2] - l) * 1.4) * 0.6 + 50)]
}

export function crystal(S: Scene) {
  const { r } = S
  const c = S.fleck
  const alt = S.b.id === 'alien' ? S.f2 : lerpC(c, [170, 120, 255], 0.45)
  const main = S.rng.next() < 0.7 ? c : alt
  const other = main === c ? alt : c
  const st = S.stoneMat(mulC(S.stone, 0.8))
  const H = S.R(17, 23)
  S.boulder(0, 0, 9, 6, st, { n: 6, cracks: 0, bias: -0.1 })
  prism(S, -3, -1, H * 0.62, 2.2, -0.5 + S.R(-0.1, 0.1), other, 'gem', -0.15)
  prism(S, 3, -1, H * 0.7, 2.3, 0.42 + S.R(-0.1, 0.1), main, 'gem', -0.12)
  prism(S, S.R(-1, 1), 0, H, 3.3, S.R(-0.12, 0.12), main, 'gem')
  prism(S, -5.5, 0, H * 0.36, 1.8, -0.85, main, 'gem', -0.05)
  prism(S, 5, 0.5, H * 0.42, 2, 0.7, other, 'gem', -0.05)
  prism(S, 1.5, 1, H * 0.3, 1.7, 0.2, other, 'gem', 0.05)
  S.boulder(-4, 1, 4, 4.2, st, { n: 6, cracks: 0 })
  S.boulder(4.5, 1, 3.5, 3.8, st, { n: 6, cracks: 0 })
  r.wash(0, -3, 10, 5, main, 0.35, true)
  r.glow(0, -H * 0.45, 20, main, 0.4, true)
  r.glow(0, -H * 0.45, 11, main, 0.18)
  for (let i = 0; i < 5; i++) {
    const x = S.R(-11, 11)
    const y = S.R(-H - 4, -6)
    r.glow(x, y, 1.8, main, 0.6)
    r.dot(x, y, 0.3, WHITE, 0.9)
  }
}

export function shard(S: Scene) {
  const { r } = S
  const c = lerpC(col('#8fd8ec'), S.fleck, 0.3)
  const c2 = lerpC(c, col('#4a90b8'), 0.35)
  const H = S.R(21, 28)
  const k = S.rng.next() < 0.5 ? 1 : -1
  prism(S, -5 * k, 0, H * 0.6, 3.6, -0.38 * k, c2, 'ice', -0.1)
  prism(S, 5 * k, 0, H * 0.5, 3.2, 0.42 * k, c2, 'ice', -0.1)
  prism(S, 0, 0, H, 4.8, -0.06 * k + S.R(-0.06, 0.06), c, 'ice')
  prism(S, 3.5 * k, 1, H * 0.36, 3, 0.25 * k, c, 'ice', 0.05)
  prism(S, -8 * k, 1, H * 0.24, 2.2, -0.7 * k, c, 'ice')
  if (S.b.dressing === 'snow') {
    S.snowMound(-5, 6, 2.4)
    S.snowMound(5, 5, 1.8)
  }
  r.glow(0, -H * 0.5, 16, c, 0.15, true)
}

export function obsidian(S: Scene) {
  const { r } = S
  const c = lerpC(S.f1, col('#2e2638'), 0.6)
  const H = S.R(21, 28)
  const k = S.rng.next() < 0.5 ? 1 : -1
  prism(S, -5 * k, 0, H * 0.58, 3.6, -0.42 * k, c, 'glass')
  prism(S, 5 * k, 0, H * 0.5, 3.2, 0.38 * k, c, 'glass')
  prism(S, 0, 0, H, 5, 0.08 * k, c, 'glass', 0.05)
  lavaCrack(S, [[-0.5, 0], [0.8, -H * 0.18], [-0.6, -H * 0.3], [0.9, -H * 0.48], [0.6, -H * 0.6]], 0.55)
  lavaCrack(S, [[-0.6, -H * 0.3], [-2.4, -H * 0.38]], 0.35)
  prism(S, -3 * k, 1, H * 0.3, 2.8, -0.25 * k, c, 'glass', 0.05)
  const st = S.stoneMat(mulC(S.stone, 0.8))
  S.boulder(5 * k, 1, 4, 4.5, st, { n: 6, cracks: 0 })
  S.boulder(-7 * k, 1, 3, 3.6, st, { n: 6, cracks: 0 })
  r.edgeLight(0.5, 0.4)
  r.glow(0, -5, 14, S.fleck, 0.3, true)
  r.glow(0, -H * 0.25, 8, S.fleck, 0.15)
}

export function vent(S: Scene) {
  const { r } = S
  const st = S.stoneMat(lerpC(col('#4a3e46'), S.stone, 0.4), { tex: 0.2, bump: 2, lift: 0.25 })
  const hot = lerpC(S.fleck, [255, 236, 160], 0.75)
  const W = S.R(10, 12)
  const H = S.R(9, 12)
  const mouth = W * 0.42
  // Faint plume.
  for (let i = 0; i < 6; i++) {
    const t = i / 6
    r.glow(-S.L * t * 5 + Math.sin(t * 5) * 1.5, -H - 3 - t * 16, 4 + t * 5, lerpC(S.fleck, [90, 70, 80], Math.min(1, t * 1.8)), 0.28 * (1 - t))
  }
  r.glow(0, -H - 1, 17, S.fleck, 0.55)
  // Cone of stacked rock.
  const seed = S.R(0, 9)
  r.field(-W - 2, -H - 2, W + 2, 3, st, (x, y, s) => {
    const t = clamp01(-y / H)
    const rad = mouth + (W - mouth) * Math.pow(1 - t, 1.5) + (nz(y * 0.5 + seed, x > 0 ? 1 : 5) - 0.5) * 2.2
    const lip = -H + (nz(x * 0.6 + seed, 2) - 0.5) * 1.6 + Math.abs(x) * 0.12
    s.d = Math.max(Math.abs(x) - rad, lip - y)
    if (s.d > 0.5) return
    const u = Math.max(-1, Math.min(1, x / rad))
    // Blocky facets around the cone.
    const cell = Math.floor((u + 1) * 3 + nz(x * 0.3, y * 0.3 + seed) * 1.5)
    const fu = (cell / 3 - 1) * 0.9 + 0.15
    const row = (y + nz(x * 0.4, seed) * 3) / 3.2
    const fr = row - Math.floor(row)
    s.n(fu + u * 0.3, -0.55 - (fr < 0.25 ? 0.5 : 0), 0.75)
    s.v = (fr > 0.85 ? -0.2 : 0) + Math.sin(cell * 7.1 + Math.floor(row) * 3.3) * 0.07
    s.glow(S.fleck, sstep(0.8, 1, t) * 0.3)
  })
  // Molten mouth.
  const lava = S.emit(S.fleck, { form: 0 })
  r.blob(0, -H + 0.6, mouth * 0.95, 1.5, lava, { fn: (s, u, w) => (s.v = 0.5 - (u * u + w * w) * 0.5) })
  r.blob(0, -H + 0.6, mouth * 0.5, 0.7, S.emit(hot, { form: 0 }), { bias: 0.3 })
  // Overflowing runnels.
  const runs = S.rng.next() < 0.5 ? [-1, 1] : [S.L]
  for (const k of runs) {
    const x0 = k * mouth * S.R(0.3, 0.7)
    const pts: Pt[] = [[x0, -H + 1]]
    let x = x0
    for (let i = 1; i <= 6; i++) {
      x += k * S.R(0.2, 1.5) + S.R(-0.8, 0.8)
      pts.push([x, -H + 1 + (i / 6) * (H + 1)])
    }
    lavaCrack(S, pts, 0.9)
    lavaCrack(S, [pts[3], [pts[3][0] - k * 1.5, pts[3][1] + 2], [pts[3][0] - k * 1.8, pts[3][1] + 4]], 0.4)
  }
  S.boulder(-W * 0.75, 1, 3.6, 5, st, { n: 6, cracks: 0, cast: 0.4 })
  S.boulder(W * 0.8, 1, 3, 4.2, st, { n: 6, cracks: 0, cast: 0.4 })
  S.boulder(W * 0.1, 1.5, 3, 3.8, st, { n: 6, cracks: 0, cast: 0.4 })
  r.glow(0, -H, 7, S.fleck, 0.25)
  for (let i = 0; i < 7; i++) {
    const x = S.R(-6, 6)
    const y = -H - S.R(3, 16)
    r.glow(x, y, 1.5, S.fleck, 0.7)
    r.dot(x, y, 0.3, hot)
  }
}

export function charred(S: Scene) {
  const { r } = S
  const m = S.mat('#3a2c30', { depth: 0.7, lift: 0.3, tex: 0.25, tf: 1.2, bump: 2.5, rim: 0.9, cool: [10, 6, 10] })
  const segs: Node3[][] = []
  const grow = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    const pts: Node3[] = [[x, y, w]]
    const n = 4
    for (let i = 1; i <= n; i++) {
      a += S.R(-0.22, 0.22) * (depth > 2 ? 0.6 : 1)
      x += (Math.cos(a) * len) / n
      y += (Math.sin(a) * len) / n
      x = Math.max(-26, Math.min(26, x))
      pts.push([x, y, Math.max(0.18, w * (1 - (i / n) * (depth ? 0.3 : 0.85)) + (depth === 3 ? Math.max(0, 1.5 - i) * 0.5 : 0))])
    }
    segs.push(pts)
    if (depth > 0) {
      const e = pts[n]
      const k = depth > 1 ? 2 : 2 + S.rng.int(2)
      for (let i = 0; i < k; i++) {
        const sp = (i / (k - 1) - 0.5) * 1.3 + S.R(-0.2, 0.2)
        let na = a + sp
        na = Math.max(-Math.PI + 0.15, Math.min(-0.15, na))
        grow(e[0], e[1] + e[2] * 0.3, na, len * S.R(0.62, 0.82), e[2] * (i ? 0.75 : 0.9), depth - 1)
      }
      if (depth === 2) {
        const p = pts[2]
        const s = S.rng.next() < 0.5 ? -1 : 1
        grow(p[0], p[1], a + s * 0.9, len * 0.5, p[2] * 0.55, 1)
      }
    }
  }
  grow(0, 3, -Math.PI / 2 + S.R(-0.12, 0.12), S.R(15, 19), 2.5, 3)
  for (const s of [-1, 1]) r.tube([[s, -3, 1.5], [s * 3.5, -0.5, 0.9], [s * 5.5, 2.5, 0.5]], m, { streak: 0.4 })
  for (let i = segs.length - 1; i >= 0; i--) {
    const p = segs[i]
    r.tube(spline(p, 1.5), m, {
      streak: 0.45,
      fn: (s, t, ac, len) => {
        // Alligator-skin charring with embers in the fissures.
        if (p[0][2] < 1) return
        const q = Math.abs(nz(ac * 1.5 + p[0][0], len * 0.35) - 0.5)
        const heat = clamp01(1 - (-p[0][1]) / 26)
        if (q < 0.035) s.glow(S.fleck, (1 - q / 0.035) * 1.3 * heat * (1 - t * 0.5))
      },
    })
  }
  r.edgeLight(0.7, 0.55)
  r.wash(0, 0, 9, 9, S.fleck, 0.35, true)
  for (let i = 0; i < 6; i++) {
    const p = segs[S.rng.int(segs.length)][4]
    r.glow(p[0], p[1], 2, S.fleck, 0.5)
    r.dot(p[0], p[1], 0.35, [255, 200, 110])
  }
}

// ------------------------------------------------------------------ coral

export function coral(S: Scene) {
  const { r, L } = S
  const pals: [string, string, string][] = [['#ff7a7a', '#ffb070', '#f4a0c0'], ['#ff8a6a', '#c88af0', '#ffc860'], ['#f070a0', '#ff9a70', '#b890f0']]
  const pal = pals[S.rng.int(pals.length)].map((c) => S.dusk(c))
  const mk = (c: Col) => S.mat(c, { depth: 0.5, lift: 0.5, tex: 0.18, tf: 2, bump: 1.5, wrap: 0.45, rim: 0.5 })
  const [m1, m2, m3] = pal.map(mk)
  const st = S.stoneMat(lerpC(col(S.b.rock), S.stone, 0.3))
  // Sea fan behind.
  const fanM = withMat(m3, { form: 0.3 })
  const fx = -L * 3
  const fanC = Raster.at(fanM, 0.3)
  const fan = (x: number, y: number, a: number, len: number, d: number) => {
    const ex = x + Math.cos(a) * len
    const ey = y + Math.sin(a) * len
    r.line(x, y, ex, ey, 0.35 + d * 0.12, d < 2 ? Raster.at(fanM, 0.5) : fanC, 0.85)
    if (d > 0) for (const s of [-1, 1]) fan(ex, ey, a + s * S.R(0.15, 0.35), len * 0.8, d - 1)
  }
  for (let i = -2; i <= 2; i++) fan(fx, 0, -Math.PI / 2 + i * 0.28 - L * 0.15, 4.6, 4)
  const stag = (x: number, y: number, a: number, len: number, w: number, d: number, m: Mat, bias: number) => {
    const ex = x + Math.cos(a) * len
    const ey = y + Math.sin(a) * len
    const pts = curve(x, y, x + Math.cos(a) * len * 0.7, y + Math.sin(a) * len * 0.4, ex, ey, (t) => w * (1 - t * 0.25), 4)
    if (d > 0) {
      stag(ex, ey, a - S.R(0.3, 0.6), len * 0.78, w * 0.78, d - 1, m, bias + 0.05)
      stag(ex, ey, a + S.R(0.3, 0.6), len * 0.74, w * 0.78, d - 1, m, bias + 0.05)
    }
    const tip = d === 0 ? lerpC(Raster.at(m, 1), WHITE, 0.4) : WHITE
    r.tube(pts, m, { bias, fn: d === 0 ? (s, t) => s.tint(tip, sstep(0.5, 1, t) * 0.7) : undefined })
  }
  stag(L * 2.5, 2, -Math.PI / 2 + L * 0.3, 5.5, 1.35, 3, m2, -0.1)
  stag(-0.5, 2, -Math.PI / 2 - L * 0.25, 5, 1.45, 3, m1, 0)
  S.boulder(0, 0.5, 10, 5, st, { n: 6, cracks: 0 })
  // Tube sponges.
  const tm = mk(lerpC(pal[1], [250, 200, 80], 0.5))
  for (const [dx, h] of [[-1.6, 7], [0.4, 9.5], [2.2, 5.5]]) {
    const x = -L * 7 + dx
    r.tube([[x, 2, 1.2], [x + dx * 0.2, -h, 1.35]], tm, { cap1: true, cast: 0.4, off: 0.6 })
    r.blob(x + dx * 0.2, -h, 1.35, 0.6, tm, { bias: 0.2 })
    r.blob(x + dx * 0.2, -h, 0.85, 0.35, withMat(tm, { form: 0 }), { bias: -0.5 })
  }
  // Brain coral.
  r.blob(L * 6.5, -2, 4.4, 4.2, m3, {
    cast: 0.5,
    cut: 0.8,
    fn: (s, u, w, x, y) => {
      const q = Math.sin((nz(x * 0.35, y * 0.35) * 9 + u) * 3.2)
      s.v += q * 0.16 - (w > 0.3 ? 0.1 : 0)
      s.ny += q * 0.3
    },
  })
  r.groundAO(4, 0.35)
}

// ------------------------------------------------------------------ masonry

export function lantern(S: Scene) {
  const { r, L } = S
  const st = S.stoneMat(S.dusk('#a09ea6'), { tex: 0.2, tf: 0.8 })
  const mossM = S.leafMat(lerpC(S.crust, S.crustDark, 0.5))
  const warm: Col = [255, 196, 110]
  r.glow(0, -15, 16, warm, 0.4)
  // Stepped plinth.
  S.block(-5.5, -3.5, 5.5, 3, st, { top: 0.8, chip: 0.6 })
  S.block(-4, -5.2, 4, -3.4, st, { top: 0.6, cast: 0.4 })
  // Post with a collar.
  S.lathe(0, -5, -11.5, 3, (t) => 1.9 - t * 0.3 + (Math.abs(t - 0.55) < 0.09 ? 0.6 : 0), st, { tilt: 0.15 })
  // Platform.
  S.lathe(0, -11, -13.2, 6, (t) => 2.6 + 2.9 * Math.pow(t, 0.7), st, { tilt: 0.12, cast: 0.5 })
  S.block(-5.6, -14, 5.6, -12.8, st, { chip: 0.2 })
  // Fire box.
  const y0 = -14
  const y1 = -20
  r.poly([[-4, y0], [-4, y1], [4, y1], [4, y0]], st, { n: [L * 0.3, 0, 1], bias: -0.05 })
  S.block(L > 0 ? -4.2 : 2.4, y1, L > 0 ? -2.4 : 4.2, y0, st, { bias: -0.25, chip: 0 })
  S.block(L > 0 ? 2.4 : -4.2, y1, L > 0 ? 4.2 : -2.4, y0, st, { bias: 0.12, chip: 0 })
  const fire = mat(rampLut([[0, [200, 90, 30]], [0.5, [255, 180, 80]], [1, [255, 248, 210]]]), { form: 0, rim: 0 })
  r.poly([[-2.3, y0 - 0.8], [-2.3, y1 + 1], [2.3, y1 + 1], [2.3, y0 - 0.8]], fire, { fn: (s, x, y) => (s.v = 0.5 - Math.hypot(x, (y + 16.6) * 0.8) * 0.28) })
  r.line(0, y1 + 1, 0, y0 - 0.8, 0.5, Raster.at(st, 0.15), 0.85)
  r.line(-2.3, -17, 2.3, -17, 0.45, Raster.at(st, 0.15), 0.85)
  r.wash(0, -16, 7, 6, warm, 0.25, true)
  // Swept roof with upturned eaves.
  const roofY = (x: number) => {
    const u = Math.min(1, Math.abs(x) / 9.5)
    return -26.5 + 5 * (1 - Math.pow(1 - u, 1.6)) - Math.pow(u, 6) * 1.1
  }
  r.poly([[-8.5, -20.4], [8.5, -20.4], [5, -19.3], [-5, -19.3]], st, { n: [0, 1, 0.4], bias: -0.3, cast: 0.6, off: 1.5 })
  r.field(-10, -27.5, 10, -18, st, (x, y, s) => {
    const top = roofY(x)
    const u = x / 9.5
    const au = Math.min(1, Math.abs(u))
    const botY = -19.7 - Math.pow(au, 6) * 1.5
    s.d = Math.max(top - y, y - botY, Math.abs(x) - 9.5)
    if (s.d > 0.5) return
    const edge = 1.2 + (y + 26.5) * 0.62
    const inner = Math.abs(x) < edge
    s.n(inner ? u * 0.4 + L * 0.15 : Math.sign(u) * 0.9, -0.75, 0.65)
    if (Math.abs(Math.abs(x) - edge) < 0.35) s.v += 0.15
    if (botY - y < 0.8) {
      s.n(u * 0.5 + L * 0.2, 0.2, 1)
      s.v -= 0.12
    }
  })
  S.lathe(0, -26, -27.4, 2.2, () => 1.8, st, { tilt: 0.2 })
  S.lathe(0, -27.2, -31, 2, (t) => 1.6 * Math.sin(Math.PI * (0.15 + t * 0.85)) * (1 - t * 0.4) + 0.1, st, { tilt: 0.1 })
  S.moss(-L * 4.5, -21.6, 2.2, 0.6, mossM, 12)
  S.moss(-L * 3, -4, 2.5, 1, mossM, 14)
  S.moss(L * 2, -5.4, 1.5, 0.5, mossM, 6, 0.6)
  r.groundAO(4, 0.35)
  r.glow(0, -16.8, 9, warm, 0.4)
  r.glow(0, -16.8, 3.5, [255, 230, 170], 0.4)
}

function masonry(S: Scene) {
  return S.stoneMat(S.stone, { tex: 0.16, tf: 0.6, bump: 1.4 })
}
const ivy = (S: Scene) => S.leafMat(lerpC(S.crustDark, S.crust, 0.55), { lift: 0.4 })

function column(S: Scene, x: number, w: number, h: number, m: Mat, broken: number) {
  const seed = S.R(0, 9)
  const drums = Math.max(2, Math.round(h / 9))
  S.block(x - w * 1.5, -3.6, x + w * 1.5, 3, m, { top: 0.7, chip: 0.6 })
  S.lathe(x, -3.4, -5.6, w * 1.5, (t) => w * (1.12 + 0.25 * Math.sin(t * Math.PI)), m, { tilt: 0.12, cast: 0.4 })
  const top = h + broken
  const sl = Math.sin(seed * 3) > 0 ? 1 : -1
  const cut = (u: number) => (broken ? h + broken * (0.5 + 0.4 * u * sl) + (nz(u * 1.6 + seed, 1) - 0.5) * 3.5 : h)
  S.r.field(x - w - 1, -top - 3, x + w + 1, -5, m, (px, py, s) => {
    const t = clamp01(-py / h)
    const rad = w * (1 - t * 0.14 + Math.sin(t * Math.PI) * 0.04)
    const u = (px - x) / rad
    const uc = Math.max(-1, Math.min(1, u))
    const z = Math.sqrt(1 - uc * uc)
    const c = cut(uc)
    s.d = Math.max(Math.abs(px - x) - rad, -c - py)
    if (s.d > 0.5) return
    const th = Math.asin(uc)
    const ph = th * 9
    const f = Math.sin(ph)
    s.n(uc - f * 0.35, 0, z + 0.1)
    s.v = -Math.pow(Math.abs(Math.cos(ph * 0.5)), 6) * 0.14 + 0.04
    const yy = -py + z * rad * 0.18
    const dj = (yy / h) * drums
    const fr = dj - Math.floor(dj)
    if (fr < 0.035 && dj > 0.5) s.v -= 0.35
    else if (fr > 0.95) s.v += 0.08
    s.v += Math.sin(Math.floor(dj) * 5.3 + seed) * 0.04
    // Weather streaks.
    s.v -= Math.max(0, nz(px * 1.3 + seed, py * 0.08) - 0.55) * 0.6
    if (broken && c + py < 1.3) {
      s.n(uc * 0.4 + (nz(px, py) - 0.5), -0.9, 0.5)
      s.v += 0.05
    }
  }, { cast: 0.4 })
}

function capital(S: Scene, x: number, w: number, h: number, m: Mat) {
  S.lathe(x, -h + 0.5, -h - 2.6, w * 1.6, (t) => w * (0.95 + 0.5 * t * t), m, { tilt: 0.12, cast: 0.6 })
  S.block(x - w * 1.65, -h - 4.6, x + w * 1.65, -h - 2.4, m, { top: 0.9, chip: 0.7, cast: 0.5 })
  for (const s of [-1, 1]) {
    S.r.blob(x + s * w * 1.2, -h - 1.6, 1.3, 1.3, m, { cast: 0.4, off: 0.5 })
    S.r.dot(x + s * w * 1.2, -h - 1.6, 0.45, Raster.at(m, 0.1), 0.8)
  }
}

export function pillar(S: Scene) {
  const { r, L } = S
  const m = masonry(S)
  const g = ivy(S)
  const h = S.R(22, 38)
  const whole = S.rng.next() < 0.45
  // A shorter broken column beside it.
  const fx = -L * 10.5
  column(S, fx, 3, S.R(8, 12), m, 3)
  column(S, 0, 4.2, h, m, whole ? 0 : S.R(4, 8))
  if (whole) capital(S, 0, 4.2, h, m)
  S.crack(S.R(-2, 2), -h * 0.8, Math.PI / 2, h * 0.35, m, 0.5)
  S.crack(S.R(-2, 2), -h * 0.4, Math.PI / 2 + 0.5, 6, m, 0.4)
  // Ivy winding up.
  const reach = h * S.R(0.4, 0.75)
  for (let y = 2; y < reach; y += 0.7) {
    const a = y * 0.28
    const u = Math.sin(a)
    if (Math.cos(a) < -0.2) continue
    const k = 1 - y / reach
    for (let i = 0; i < 2; i++) r.leaf(u * 4 + S.R(-1, 1) * (0.5 + k), -y + S.R(-0.8, 0.8), S.R(0, TAU), 1.6 + k, 1.3 + k * 0.6, g, 0.38 + u * L * 0.25 + S.R(-0.12, 0.12), 0.25, 1)
  }
  if (whole) {
    S.moss(-L * 2, -h - 5, 4, 0.8, g, 16, 0.55)
    S.vine(-L * 5, -h - 4, S.R(6, 12), g)
    S.vine(L * 3, -h - 4, S.R(3, 7), g)
  }
  S.boulder(L * 9, 0, 3, 5, m, { n: 6, cracks: 0 })
  r.groundAO(6, 0.4)
  S.tuft(-4, 4, 4, 10)
  S.tuft(5, 3, 3.5, 8)
}

export function arch(S: Scene) {
  const { r, L } = S
  const m = masonry(S)
  const g = ivy(S)
  const h = 24
  const ri = 8.8
  const ro = 15.4
  const broken = S.rng.next() < 0.4
  if (!broken) {
    // Remnant of the wall the arch once carried, stepping down on the shaded side.
    ;[30.4, 30.4, 20, 13].forEach((len, j) => {
      const y1 = -h - 1 - j * 4.4
      const from = L * 15.2
      const dir = -L
      for (let d = 0; d < len - 0.5; ) {
        const bw = Math.min(len - d, d === 0 && j % 2 ? 3.5 : S.R(5.5, 7.5))
        const a = from + dir * d
        const b = a + dir * bw
        S.block(Math.min(a, b), y1 - 4.4, Math.max(a, b), y1, m, { chip: 0.8, bias: -0.14 + S.R(-0.05, 0.05), top: j >= 2 ? 0.6 : 0 })
        d += bw
      }
    })
    r.clearArch(0, -h - 0.8, ri + 1)
  }
  // Inner reveal for depth.
  r.field(-ri - 1, -h - ri - 1, ri + 1, 3, m, (x, y, s) => {
    const d = y < -h ? Math.hypot(x, y + h) : Math.abs(x)
    const sx = x - L * 1.8
    const d2 = y < -h ? Math.hypot(sx, y + h + 0.5) : Math.abs(sx)
    s.d = Math.max(d - ri - 0.5, ri - d2)
    if (broken && x * L < -3 && y < -h) s.d = 9
    s.n(-Math.sign(x) * 0.8, y < -h ? 0.6 : 0, 0.5)
    s.v = -0.2
  })
  for (const s of [-1, 1]) {
    const x = s * 12
    // Coursed pier.
    const n = 5
    for (let i = 0; i < n; i++) {
      const y1 = 3 - (i * (h + 3)) / n
      const y0 = 3 - ((i + 1) * (h + 3)) / n
      const j = S.R(-0.25, 0.25)
      S.block(x - 3.3 + j, y0, x + 3.3 + j, y1, m, { chip: 0.6, bias: S.R(-0.06, 0.06) })
      r.line(x - 3.2, y0 + 0.1, x + 3.2, y0 + 0.1, 0.4, Raster.at(m, 0), 0.7, 0.4, true)
    }
    S.block(x - 4.6, -4, x + 4.6, 3, m, { top: 0.7, chip: 0.6 })
    S.block(x - 4.4, -h - 1, x + 4.4, -h + 1.4, m, { top: 0.5, cast: 0.5 })
  }
  // Voussoirs.
  const n = 11
  const keep = broken ? 7 : n
  for (let i = 0; i < n; i++) {
    const idx = L > 0 ? n - 1 - i : i
    if (i >= keep) break
    const a0 = Math.PI + (idx / n) * Math.PI
    const a1 = Math.PI + ((idx + 1) / n) * Math.PI
    const key = idx === (n >> 1)
    const R1 = ro + (key ? 1.6 : S.R(-0.3, 0.4))
    const R0 = ri - (key ? 0.6 : 0)
    const am = (a0 + a1) / 2
    const P = (a: number, rr: number): Pt => [Math.cos(a) * rr, -h - 0.8 + Math.sin(a) * rr]
    r.poly([P(a0, R0), P(a0, R1), P(am, R1), P(a1, R1), P(a1, R0), P(am, R0)], m, {
      n: [Math.cos(am) * 0.55, Math.sin(am) * 0.55, 0.8],
      bevel: 0.8,
      bevelK: 1.5,
      bias: S.R(-0.06, 0.06) + (key ? 0.06 : 0),
    })
    const [ax, ay] = P(a0, R0)
    const [bx, by] = P(a0, R1)
    r.line(ax, ay, bx, by, 0.4, Raster.at(m, 0), 0.75, 0.4, true)
  }
  if (broken) {
    S.block(-L * 4 - 3, -5, -L * 4 + 3, 3, m, { top: 1, chip: 1 })
    S.boulder(L * 3, 0.5, 3, 4.5, m, { n: 6, cracks: 0 })
  }
  S.crack(12 * L, -h * 0.7, Math.PI / 2, 8, m)
  // Overgrowth.
  const gx = broken ? L * 6 : -L * 9
  const gy = -h - Math.sqrt(ro * ro - gx * gx) - 0.5
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (broken ? L * S.R(0.1, 1.2) : S.R(-1.1, 1.1))
    S.moss(Math.cos(a) * (ro - 0.5), -h - 1 + Math.sin(a) * (ro - 0.5), 2.6, 1.4, g, 14, 0.45 + Math.cos(a) * L * 0.2)
  }
  S.moss(gx, gy + 1, 4, 1.5, g, 20, 0.55)
  for (let i = 0; i < 3; i++) {
    const x = broken ? L * S.R(1, 8) : S.R(-8, 8)
    S.vine(x, -h - Math.sqrt(ri * ri - Math.min(ri * ri - 1, x * x)) - 3, S.R(6, 15), g)
  }
  S.vine(-L * 13, -h, 14, g)
  S.moss(-L * 12, -6, 3, 4, g, 26, 0.4)
  r.groundAO(6, 0.4)
  S.tuft(-12, 5, 3, 10)
  S.tuft(12, 5, 3, 10)
}

export function urn(S: Scene) {
  const { r, L } = S
  const clay = S.rng.next() < 0.5
  const c = clay ? lerpC(S.stone, S.dusk('#c07a50', 0.5), 0.6) : S.stone
  const m = S.mat(c, { depth: 0.62, lift: 0.45, tex: 0.12, tf: 0.8, bump: 0.8, spec: clay ? 0.25 : 0.08, shin: 18, rim: 0.5 })
  const k = S.R(1, 1.2)
  const H = 17 * k
  const chipped = S.rng.next() < 0.5
  const keys = [[0, 3.8], [0.05, 3.7], [0.1, 2.3], [0.16, 2.6], [0.3, 4.8], [0.48, 6.3], [0.6, 6.1], [0.7, 4.6], [0.78, 2.7], [0.86, 2.3], [0.94, 2.7], [0.97, 3.6], [1, 3.6]]
  const prof = (t: number) => {
    let i = 0
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++
    const [t0, a] = keys[i]
    const [t1, b] = keys[i + 1]
    const q = clamp01((t - t0) / (t1 - t0))
    return (a + (b - a) * (q * q * (3 - 2 * q) * 0.5 + q * 0.5)) * k
  }
  S.block(-5, -3, 5, 3, masonry(S), { top: 0.8, chip: 0.8 })
  const y0 = -3.2
  for (const s of [-1, 1]) {
    if (chipped && s === -L) continue
    r.tube(curve(s * 2.2 * k, y0 - H * 0.86, s * 8.5 * k, y0 - H * 0.95, s * 5.4 * k, y0 - H * 0.62, () => 0.7, 8), m, { bias: -0.05 })
  }
  const paint = clay ? Raster.at(m, 0.08) : Raster.at(m, 0.2)
  S.lathe(0, y0, y0 - H, 8 * k, prof, m, {
    tilt: 0.16,
    cast: 0.4,
    fn: (s, t, u, th) => {
      if (t > 0.47 && t < 0.56) {
        const q = ((th * 5) / Math.PI + 10 + (t - 0.47) * 12) % 1
        if (clay ? q < 0.5 : Math.abs(q - 0.5) < 0.2) s.tint(paint, 0.55)
      }
      if (Math.abs(t - 0.45) < 0.01 || Math.abs(t - 0.58) < 0.01 || Math.abs(t - 0.3) < 0.008) s.tint(paint, 0.6)
      if (!clay && t > 0.17 && t < 0.42) {
        const f = Math.sin(th * 14)
        s.nx -= f * 0.3
        s.v -= Math.max(0, f) * 0.1
      }
      if (chipped && t > 0.9 && u * L < -0.2 + (t - 0.9) * -2) s.a = 0
    },
  })
  if (!chipped) r.blob(0, y0 - H, 3.4 * k, 0.6, withMat(m, { form: 0 }), { bias: -0.45 })
  S.crack(-L * 1.5, y0 - H * 0.68, Math.PI / 2 + L * 0.3, 6, m, 0.35)
  const g = ivy(S)
  if (!clay || S.rng.next() < 0.5) {
    S.clump(0, y0 - H - 0.8, 3.8 * k, 2, g, { size: 1.5, round: 1, density: 7, bias: 0.05, pn: [0, -0.6, 0.8], cast: 0.4 })
    S.vine(-L * 2.6, y0 - H, 9, g)
    S.vine(L * 2, y0 - H, 5, g)
  }
  r.groundAO(4, 0.35)
  S.tuft(-5, 2.5, 3.5, 7)
  S.tuft(5, 2, 3, 5)
}
