import type { Mat } from './art-raster'
import type { Scene } from './art-scene'

interface Coat {
  back: Mat
  belly: Mat
  gold: Mat
  beak: Mat
  foot: Mat
  down: Mat
}

function emperor(S: Scene, x: number, h: number, face: number, c: Coat, bias: number) {
  const { r } = S
  const w = h * 0.3
  for (const s of [-1, 1]) r.blob(x + s * w * 0.42 + face * 0.7, -0.7, w * 0.44, 1, c.foot, { bias: -0.1 })
  // Tail and back.
  r.poly([[x - face * w * 0.5, -h * 0.2], [x - face * (w + 1.4), -0.4], [x - face * w * 0.1, -1.2]], c.back, { bias: bias - 0.1 })
  r.blob(x, -h * 0.47, w, h * 0.47, c.back, { cast: 0.45, off: 1, bias, rough: 0.03 })
  // White front, warming to gold at the throat.
  r.blob(x + face * w * 0.34, -h * 0.42, w * 0.66, h * 0.37, c.belly, {
    bias: bias + 0.04,
    fn: (s, _u, v) => {
      if (v < -0.45) s.tint([250, 206, 96], Math.min(0.7, (-0.45 - v) * 1.6))
    },
  })
  // Head, ear patch and bill.
  r.blob(x + face * w * 0.12, -h * 0.86, w * 0.6, h * 0.155, c.back, { bias })
  r.blob(x - face * w * 0.04, -h * 0.79, w * 0.3, h * 0.07, c.gold, { bias: 0.05 })
  r.poly([[x + face * w * 0.56, -h * 0.9], [x + face * (w * 0.6 + h * 0.15), -h * 0.845], [x + face * w * 0.56, -h * 0.825]], c.beak, { n: [face * 0.3, -0.6, 0.7] })
  r.line(x + face * w * 0.6, -h * 0.85, x + face * (w * 0.6 + h * 0.11), -h * 0.842, 0.4, [240, 150, 90], 0.9)
  r.dot(x + face * w * 0.34, -h * 0.885, 0.42, [250, 250, 250], 0.9)
  // Flipper held at the side.
  r.tube([[x - face * w * 0.2, -h * 0.68, w * 0.24], [x - face * w * 0.5, -h * 0.44, w * 0.2], [x - face * w * 0.46, -h * 0.2, w * 0.08]], c.back, { bias: bias + 0.06, cast: 0.3, off: 0.6 })
}

function chick(S: Scene, x: number, h: number, face: number, c: Coat) {
  const { r } = S
  const w = h * 0.36
  r.blob(x, -h * 0.42, w, h * 0.44, c.down, { cast: 0.4, off: 0.8, rough: 0.08, rf: 5 })
  r.blob(x + face * w * 0.1, -h * 0.84, w * 0.62, h * 0.2, c.back, {})
  r.blob(x + face * w * 0.3, -h * 0.82, w * 0.4, h * 0.13, c.belly, { bias: 0.05 })
  r.dot(x + face * w * 0.42, -h * 0.86, 0.36, [20, 22, 30])
  r.poly([[x + face * w * 0.66, -h * 0.84], [x + face * (w * 0.66 + 1.4), -h * 0.8], [x + face * w * 0.66, -h * 0.76]], c.beak, {})
}

/** A huddle of emperor penguins on the ice. */
export function penguin(S: Scene) {
  const coat: Coat = {
    back: S.mat('#262a36', { depth: 0.5, lift: 0.55, spec: 0.3, shin: 10, rim: 0.7, wrap: 0.3 }),
    belly: S.mat('#f6f5ee', { depth: 0.42, lift: 0.3, wrap: 0.45, rim: 0.3 }),
    gold: S.mat('#f8b838', { depth: 0.35, lift: 0.4 }),
    beak: S.mat('#3a3038', { depth: 0.4, spec: 0.3 }),
    foot: S.mat('#34303a', { depth: 0.4 }),
    down: S.mat('#b4b8c4', { depth: 0.45, lift: 0.4, wrap: 0.5, tex: 0.1, tf: 1.6 }),
  }
  const face = S.rng.next() < 0.5 ? -1 : 1
  const n = 1 + S.rng.int(3)
  const tall = S.R(13.5, 16)
  if (n >= 2) emperor(S, -face * S.R(5.5, 7), tall * S.R(0.82, 0.94), S.rng.next() < 0.3 ? -face : face, coat, -0.08)
  if (n >= 3) emperor(S, face * S.R(7, 9), tall * S.R(0.78, 0.9), -face, coat, -0.05)
  emperor(S, n === 1 ? 0 : face * 0.5, tall, face, coat, 0)
  if (S.rng.next() < 0.6) chick(S, face * (n >= 3 ? 3.4 : 5.2), tall * 0.46, -face, coat)
  S.snowMound(0, 9, 1.1)
  S.r.groundAO(4, 0.35)
}
