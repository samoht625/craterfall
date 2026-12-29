import { C, INK, Pen, circ, polar, type Tone } from './draw'
import * as S from './subjects'

export type Tile = [string, string, string]
export const TILES = {
  sky: ['#bfeaff', '#6cc6ff', '#3b8ce0'],
  mint: ['#c4ffe6', '#62e0b0', '#2fae8a'],
  lime: ['#e6ffb0', '#a8e85a', '#62b83a'],
  butter: ['#fff8c0', '#ffdc58', '#f0a830'],
  peach: ['#ffe2c0', '#ffa868', '#e8764a'],
  coral: ['#ffd0c8', '#ff8a7c', '#e05060'],
  rose: ['#ffd6f2', '#ff8ed4', '#d852a8'],
  lilac: ['#ead8ff', '#bc94ff', '#8460e0'],
  steel: ['#f4f8ff', '#c4d0e4', '#8a9cbc'],
  cream: ['#fffbea', '#f3e2b8', '#d0b080'],
  indigo: ['#c8d4ff', '#8094ff', '#4e5cd8'],
  aqua: ['#c0fbff', '#54dcec', '#22a4c4'],
} satisfies Record<string, Tile>
export type TileName = keyof typeof TILES

export interface Bespoke {
  tile: TileName
  draw: (p: Pen) => void
}

const ground = (p: Pen, y: number, top: Tone = C.green, body: Tone = C.dirt) => {
  p.r(4, y, 56, 64 - y, body, 0, 0)
  p.r(4, y - 2, 56, 5, top, 0, 0)
  p.l(`M4 ${y - 2}H60`, INK, 2)
}

const fan = (p: Pen, n: number, a: Tone, b: Tone, spread: number, s: number) => {
  for (let i = 0; i < n; i++) {
    const deg = -90 + (n === 1 ? 0 : (i / (n - 1) - 0.5) * spread)
    const [x, y] = polar(32, 62, 36, deg)
    const [x0, y0] = polar(32, 62, 14, deg)
    p.k(`M${x0.toFixed(1)} ${y0.toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}`, C.white, 1.8)
    p.at(x, y, (q) => S.shell(q, a, b), s, deg)
  }
}

/** Hand-drawn icons for the original roster and signature classics. */
export const CLASSIC_ART: Record<string, Bespoke> = {
  'single-shot': {
    tile: 'sky',
    draw: (p) => {
      p.l('M10 52Q14 30 28 26', '#fff', 3, 0.9, '1 5')
      p.at(36, 28, (q) => S.shell(q, C.red, C.gold), 1.05, -30)
    },
  },
  'big-shot': {
    tile: 'indigo',
    draw: (p) => {
      p.at(38, 26, (q) => S.boom(q, C.orange, C.gold, 1), 1)
      p.at(28, 36, (q) => {
        q.r(-20, -12, 4, 24, C.gold, 1)
        q.inset('M-17 -11h16c10 0 18 5 22 11-4 6-12 11-22 11h-16z', C.red, (r) => {
          r.r(-18, -12, 16, 24, C.gold, 0, 0)
          r.r(-4, -12, 4, 24, INK, 0, 0)
        })
        q.l('M-14 -7h8M3 -7c5 0 9 2 12 4', '#fff', 2, 0.9)
      }, 1.1, -35)
    },
  },
  '3-shot': { tile: 'mint', draw: (p) => fan(p, 3, C.red, C.gold, 70, 0.62) },
  '5-shot': { tile: 'lilac', draw: (p) => fan(p, 5, C.gold, C.orange, 110, 0.47) },
  'scatter-shot': {
    tile: 'peach',
    draw: (p) => {
      ground(p, 52, C.olive)
      p.at(32, 48, (q) => S.boom(q, C.orange, C.gold), 0.55)
      const pts = [[13, 26], [22, 15], [32, 11], [42, 15], [51, 26]]
      for (const [x, y] of pts) {
        p.l(`M32 44Q${(32 + x) / 2} ${(44 + y) / 2 - 6} ${x} ${y}`, '#fff', 2, 0.9, '1 4')
      }
      pts.forEach(([x, y], i) => p.ball(x, y, 5.2, i % 2 ? C.teal : C.blue))
    },
  },
  dirtball: {
    tile: 'lime',
    draw: (p) => {
      p.k('M8 46l6-5M12 53l6-5', C.white, 2)
      p.at(34, 30, (q) => S.dirtball(q, C.dirt, C.tan), 1.15)
      p.p('M30 12c-2-6 2-8 5-8 0 4-2 6-5 8z', C.green, 1.6)
    },
  },
  'dirt-mover': {
    tile: 'butter',
    draw: (p) => {
      p.p('M4 62V36c8-8 18-8 26 0 6 6 4 10 10 12l4 14z', C.dirt)
      p.l('M6 36c8-7 16-7 23 0', C.green.mid, 3.5)
      p.at(38, 30, (q) => S.shovel(q, C.red, C.wood), 1.05, 40)
      p.c(16, 20, 3.4, C.tan, 1.5).c(24, 12, 2.6, C.tan, 1.4).c(12, 11, 2, C.dirt, 1.3)
    },
  },
  'magic-wall': {
    tile: 'lilac',
    draw: (p) => {
      ground(p, 54)
      p.at(32, 32, (q) => S.wall(q, C.violet, C.white), 1.05)
      p.sparkle(14, 18, 7, '#fff7a0')
      p.sparkle(50, 28, 6, '#bff8ff')
      p.sparkle(14, 40, 4, '#ffffff')
    },
  },
  'homing-worm': {
    tile: 'butter',
    draw: (p) => {
      ground(p, 18)
      p.c(44, 12, 5.5, C.white, 1.8).c(44, 12, 2.4, C.red, 1)
      p.tube('M12 20c0 22 8 28 20 28s12-6 12-20', C.violet, 7)
      p.c(44, 26, 6.5, C.violet)
      p.dot(42, 24.5, 2, '#fff').dot(42.3, 24.2, 1, INK)
      p.dot(46.5, 24.5, 2, '#fff').dot(46.8, 24.2, 1, INK)
      p.p('M40 31h8l-4 3z', C.red, 1)
    },
  },
  worm: {
    tile: 'aqua',
    draw: (p) => {
      ground(p, 20)
      p.tube('M14 22c0 30 30 32 32 2', C.pink, 8)
      p.c(46, 18, 7, C.pink)
      p.dot(44, 16.5, 2.2, '#fff').dot(44.5, 16.5, 1.1, INK)
      p.dot(49, 16.5, 2.2, '#fff').dot(49.5, 16.5, 1.1, INK)
      p.l('M20 40l6-4M30 46l2-7M40 42l-6-4', C.pink.lo, 1.6)
    },
  },
  spider: {
    tile: 'rose',
    draw: (p) => {
      p.l('M32 4v14', INK, 1.6)
      p.at(32, 34, (q) => S.spiderArt(q, C.iron, C.red), 1.15)
    },
  },
  'pile-driver': {
    tile: 'steel',
    draw: (p) => {
      p.p('M4 34h16v28H4zM44 34h16v28H44z', C.dirt, 2)
      p.r(4, 31, 16, 5, C.green, 0, 1.6).r(44, 31, 16, 5, C.green, 0, 1.6)
      p.p('M26 18h12v28l-6 10-6-10z', C.steel)
      p.r(18, 8, 28, 12, C.orange, 2)
      p.l('M29 22v22', '#fff', 1.8, 0.9)
      p.k('M12 16l4 4M52 16l-4 4', C.white, 2)
    },
  },
  'crazy-ivan': {
    tile: 'mint',
    draw: (p) => {
      p.k('M10 50l10-12-4 10 12-14 2 12 10-14', C.violet, 2.6)
      p.at(44, 20, (q) => S.boom(q, C.pink, C.gold), 0.62)
      p.at(15, 17, (q) => S.boom(q, C.orange, C.gold, 1), 0.36)
      p.at(48, 48, (q) => S.boom(q, C.red, C.gold, 2), 0.42)
    },
  },
  skipper: {
    tile: 'sky',
    draw: (p) => {
      ground(p, 50)
      p.l('M8 48q8-26 15 0 6-20 12 0 4-12 8-6', '#fff', 2.6, 1, '1 4.5')
      p.c(15.5, 35, 2.4, C.green, 1.3).c(29, 38, 2.6, C.green, 1.3)
      p.at(47, 40, (q) => S.ball(q, C.green, C.gold), 0.58, -20)
    },
  },
  cruiser: {
    tile: 'peach',
    draw: (p) => {
      ground(p, 52, C.olive)
      p.k('M9 28h8M7 36h10M9 44h7', C.white, 2.4)
      p.at(36, 36, (q) => S.wheel(q, C.blue, C.gold), 0.9)
    },
  },
  zapper: {
    tile: 'indigo',
    draw: (p) => {
      p.c(20, 42, 11, C.steel)
      p.c(20, 42, 6, C.sky, 1.6)
      p.shine(15, 36, 3, 1.5)
      p.p('M28 36l10-10-2-6 14-12-6 14 6-1-12 14 1 6z', C.gold)
      p.sparkle(14, 18, 5, '#fff7a0')
      p.sparkle(48, 44, 5, '#bff8ff')
    },
  },
  'tommy-gun': {
    tile: 'lime',
    draw: (p) => {
      p.at(30, 30, (q) => {
        q.p('M-22 -6h12v8l-10 10h-6z', C.wood)
        q.r(6, -6, 20, 6, C.iron, 1.5)
        q.r(18, -1, 5, 10, C.wood, 1.5, 1.8)
        q.r(-14, -9, 22, 12, C.steel, 2)
        q.c(2, 9, 8, C.red)
        q.dot(2, 9, 2.5, C.red.lo)
        q.l('M-11 -6h14', '#fff', 1.6)
      }, 1.05, -12)
      for (const [x, y] of [[55, 14], [51, 9]] as const) p.at(x, y, (q) => S.bullet(q, C.orange, C.gold), 0.22, -20)
    },
  },
  'sniper-rifle': {
    tile: 'coral',
    draw: (p) => {
      p.at(32, 32, (q) => S.crosshair(q, C.red, C.iron), 1.15)
      p.k('M32 32L50 14', C.gold, 2.2)
      p.at(48, 16, (q) => S.bullet(q, C.steel, C.gold), 0.35, -45)
    },
  },
  napalm: {
    tile: 'aqua',
    draw: (p) => {
      p.p('M4 62V40c14 0 22 14 56 14v8z', C.iron, 2)
      p.p('M4 40c14 0 22 14 56 14v-6C30 48 22 33 4 34z', C.ember, 2)
      p.at(16, 26, (q) => S.flame(q, C.red, C.gold), 0.72)
      p.at(34, 36, (q) => S.flame(q, C.orange, C.gold), 0.55)
      p.at(49, 41, (q) => S.flame(q, C.red, C.gold), 0.42)
    },
  },
  jackhammer: {
    tile: 'butter',
    draw: (p) => {
      ground(p, 52, C.olive)
      p.at(32, 51, (q) => S.boom(q, C.orange, C.gold), 0.4)
      p.r(29.5, 32, 5, 18, C.steel, 1, 2)
      p.r(23, 14, 18, 20, C.red, 3)
      p.r(12, 9, 40, 7, C.iron, 3)
      p.l('M27 20h10M27 26h10', C.red.lo, 2)
      p.k('M12 26l-3 6M52 26l3 6', C.white, 2)
    },
  },
  'mountain-mover': {
    tile: 'sky',
    draw: (p) => {
      p.glow(32, 22, 22, '#fff6c0', 0.7)
      p.p('M6 56L22 16l6 14-3 8 4 6-3 12z', C.dirt)
      p.p('M58 56L44 20l-6 12 3 8-4 6 3 10z', C.dirt)
      p.p('M22 16l-6 15 5-2 5 3zM44 20l-5 10 5-2 5 3z', C.white, 1.4)
      p.k('M32 12v10', C.orange, 3)
      p.at(32, 40, (q) => S.boom(q, C.orange, C.gold), 0.45)
    },
  },
  heatseeker: {
    tile: 'butter',
    draw: (p) => {
      p.l('M9 50c16 0 14-22 28-24', '#fff', 3, 1, '1 5')
      p.at(38, 22, (q) => S.rocket(q, C.red, C.white), 0.85, -25)
      p.c(46, 46, 7, C.white, 1.8)
      p.c(46, 46, 3, C.red, 1.2)
      p.l('M46 36v4M46 52v4M36 46h4M52 46h4', INK, 2)
    },
  },
  tracer: {
    tile: 'indigo',
    draw: (p) => {
      const cols = [C.teal, C.lime, C.gold, C.pink, C.orange]
      cols.forEach((c, i) => {
        const y = 10 + i * 9
        p.k(`M10 54Q24 ${y} 50 ${y}`, c, 2.2)
        p.c(50, y, 3.2, c, 1.5)
      })
    },
  },
  'dirt-slinger': {
    tile: 'lime',
    draw: (p) => {
      p.at(24, 36, (q) => S.slingshot(q, C.wood, C.red), 1)
      p.c(44, 18, 8, C.dirt)
      p.dot(42, 20, 1.6, C.dirt.lo)
      p.shine(41, 14, 2.5, 1.2)
      p.c(54, 30, 3, C.tan, 1.4)
    },
  },
  'hail-storm': {
    tile: 'lilac',
    draw: (p) => {
      p.at(32, 20, (q) => S.cloud(q, C.white), 0.95)
      for (const [x, y, r] of [[16, 40, 4.5], [28, 46, 5], [40, 39, 4.5], [50, 48, 4], [18, 53, 3], [36, 54, 3]]) p.ball(x, y, r, C.ice, 1.6)
    },
  },
  'ground-hog': {
    tile: 'cream',
    draw: (p) => {
      ground(p, 30)
      p.e(30, 30, 16, 4, C.tar, 1.8)
      p.at(30, 22, (q) => S.moles(q, C.wood, C.tan), 0.85)
      p.f('M10 46h44v8H10z', C.dirt.lo, 0.8)
      p.at(34, 50, (q) => S.drill(q, C.steel, C.orange), 0.5)
    },
  },
  'chain-reaction': {
    tile: 'sky',
    draw: (p) => {
      p.k('M14 48L26 32 38 42 50 18', C.gold, 2.6)
      p.at(14, 47, (q) => S.boom(q, C.orange, C.gold), 0.36)
      p.at(26, 31, (q) => S.boom(q, C.red, C.gold, 1), 0.44)
      p.at(40, 43, (q) => S.boom(q, C.pink, C.gold, 2), 0.44)
      p.at(48, 17, (q) => S.boom(q, C.orange, C.gold), 0.5)
    },
  },
  pineapple: {
    tile: 'aqua',
    draw: (p) => {
      p.p('M32 24c-4-8-10-12-14-12 4 4 5 8 6 13zM32 24c4-8 10-12 14-12-4 4-5 8-6 13zM32 24c-3-8-2-14 0-17 2 3 3 9 0 17z', C.green, 1.8)
      p.inset('M18 39a14 17 0 1 0 28 0a14 17 0 1 0 -28 0z', C.gold, (q) => q.l('M14 30l24 24M20 22l28 28M28 20l22 22M50 30L26 54M44 22L16 50M36 20L14 42', C.orange.lo, 1.4, 0.75))
      p.shine(25, 33, 3, 1.6, -60)
    },
  },
  firecracker: {
    tile: 'butter',
    draw: (p) => {
      p.k('M14 18c10 6 20 6 34 0', C.wood, 2)
      for (const x of [18, 30, 42]) {
        p.r(x - 4.5, 21, 9, 22, C.red, 1.5)
        p.r(x - 4.5, 27, 9, 3, C.gold, 0, 0)
        p.r(x - 4.5, 34, 9, 3, C.gold, 0, 0)
      }
      p.star(32, 51, 7, 3, 7, C.orange, -90, 1.6)
      p.star(15, 50, 4.5, 2, 6, C.gold, -90, 1.3)
      p.star(49, 50, 4.5, 2, 6, C.gold, -90, 1.3)
    },
  },
  'homing-missile': {
    tile: 'mint',
    draw: (p) => {
      p.l('M8 16q22-10 26 6', '#fff', 3, 1, '1 5')
      p.at(34, 30, (q) => S.rocket(q, C.red, C.steel), 0.85, 90)
      p.e(34, 55, 12, 3.5, C.red, 1.8)
      p.e(34, 55, 5, 1.6, C.white, 0)
    },
  },
  nuke: {
    tile: 'lime',
    draw: (p) => {
      p.at(32, 32, (q) => {
        q.p('M-14 -6l-9-8v28l9-8z', C.iron, 2)
        q.e(2, 0, 20, 12, C.olive)
        q.c(3, 0, 8, C.gold, 1.6)
        q.f('M3 0L0 -6a7 7 0 0 1 6 0zM3 0l6.5-.5a7 7 0 0 1-3 5.5zM3 0l-3.5 5a7 7 0 0 1-3-5.5z', INK)
        q.dot(3, 0, 1.4, INK)
      }, 1.05, 45)
    },
  },
  'mega-nuke': {
    tile: 'indigo',
    draw: (p) => {
      p.p('M27 56c2-8 2-18 1-26h8c-1 8-1 18 1 26z', C.orange)
      p.e(32, 43, 11, 3.2, C.gold, 1.6)
      p.p('M8 26c-1-6 3-10 8-10 2-6 8-9 16-9s14 3 16 9c5 0 9 4 8 10-4 4-10 5-14 4-3 3-17 3-20 0-4 1-10 0-14-4z', C.orange)
      p.p('M15 21c2-6 9-10 17-10s15 4 17 10c-5 2-10 1-13 0-3 2-9 2-12 0-3 1-6 1-9 0z', C.gold, 1.3)
      p.e(32, 55, 21, 4.5, C.red)
      p.shine(23, 14, 3.6, 1.6, -20)
    },
  },
  fireworks: {
    tile: 'indigo',
    draw: (p) => {
      p.l('M16 58V30M46 58V40', '#fff', 2, 0.6, '1 4')
      p.at(24, 24, (q) => S.fireworks(q, C.pink, C.gold, 0), 0.85)
      p.at(46, 40, (q) => S.fireworks(q, C.teal, C.lime, 1), 0.55)
    },
  },
  laser: {
    tile: 'aqua',
    draw: (p) => {
      p.at(30, 34, (q) => {
        q.glow(10, 0, 12, '#ffb0c0', 0.8)
        q.p('M-14 6h6l-2 10h-7z', C.iron, 2)
        S.laser(q, C.red, C.gold)
        q.r(-20, -13, 12, 5, C.red, 1.5, 1.6)
      }, 1.05, -30)
    },
  },
  roller: {
    tile: 'peach',
    draw: (p) => {
      p.p('M4 28L60 50v12H4z', C.dirt, 2)
      p.l('M4 29L60 51', C.green.mid, 4)
      p.at(30, 26, (q) => S.wheel(q, C.orange, C.white), 0.78)
      p.k('M46 22l7 5-8 3', C.white, 2.4)
    },
  },
  'bouncy-ball': {
    tile: 'lilac',
    draw: (p) => {
      p.r(4, 54, 56, 8, C.pink, 0, 1.8)
      p.l('M10 52Q18 8 30 22M38 34q8 12 8 18', '#fff', 2.6, 1, '1 4.5')
      p.at(34, 28, (q) => {
        q.inset(circ(0, 0, 13), C.pink, (r) => r.l('M-14 1c9 5 19 5 28 0', C.gold.mid, 4.4))
        q.shine(-5, -7, 4, 2)
      })
    },
  },
  'freeze-ray': {
    tile: 'indigo',
    draw: (p) => {
      p.at(26, 30, (q) => S.beam(q, C.ice, C.sky), 1, -30)
      p.at(46, 44, (q) => S.flake(q, C.ice, C.sky), 0.5)
    },
  },
  'cluster-bombs': {
    tile: 'mint',
    draw: (p) => {
      p.at(22, 20, (q) => S.dropBomb(q, C.olive, C.gold), 0.72, 45)
      for (const [x, y] of [[42, 28], [48, 42], [34, 46], [20, 44]] as const) {
        p.l(`M28 26L${x} ${y}`, '#fff', 1.8, 0.9, '1 3.5')
      }
      for (const [x, y] of [[44, 26], [49, 41], [35, 47], [19, 45]] as const) p.at(x, y, (q) => S.bomb(q, C.red, C.gold), 0.38)
    },
  },
}
