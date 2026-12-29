import { C, INK, Pen, circ, polar, type Tone } from './draw'

/** Chunky mini-illustrations centred on 0,0 within roughly ±22. Directional ones point right. */
export type Subject = (p: Pen, a: Tone, b: Tone, v: number) => void

export function boom(p: Pen, a: Tone, b: Tone, v = 0) {
  p.star(0, 0, 22, 12.5, 9 + (v % 3), a, -90 + v * 7)
  p.star(0, 0, 14.5, 8.5, 8, b, -70 + v * 5, 1.6)
  p.ball(0, 0, 6, C.white, 0)
}

export function shell(p: Pen, a: Tone, b: Tone) {
  p.p('M-20 -8h-3v16h3z', b)
  p.r(-19, -8, 17, 16, b, 2)
  p.p('M-3 -8h4c10 0 18 4 22 8-4 4-12 8-22 8h-4z', a)
  p.r(-6, -8.5, 4, 17, C.steel, 1, 1.8)
  p.l('M-16 -4.5h7M1 -4.5c6 0 11 1.5 14 3', '#fff', 1.8, 0.85)
}

export function bullet(p: Pen, a: Tone, b: Tone) {
  p.r(-18, -7, 18, 14, b, 1.5)
  p.r(-21, -8, 4, 16, b, 1)
  p.p('M0 -6c10 0 17 3 21 6-4 3-11 6-21 6z', a)
  p.l('M-15 -3.5h11M3 -3c5 .3 9 1 12 2', '#fff', 1.8, 0.9)
}

export function rocket(p: Pen, a: Tone, b: Tone) {
  p.p('M-14 -5c-6 0-9 3-12 5 3 2 6 5 12 5z', C.ember, 1.8)
  p.p('M-12 -6l-8-9 12 2 6 7zM-12 6l-8 9 12-2 6-7z', a, 2)
  p.p('M-15 -7h18c9 0 15 3.5 20 7-5 3.5-11 7-20 7h-18z', b)
  p.p('M8 -6.8C14 -5.5 19 -3 23 0c-4 3-9 5.5-15 6.8z', a, 2)
  p.r(-8, -7, 4, 14, a, 0.5, 1.6)
  p.c(2, 0, 3.2, C.sky, 1.6)
  p.l('M-13 -4h3', '#fff', 1.6, 0.9)
}

export function bomb(p: Pen, a: Tone, b: Tone) {
  p.k('M0 -14c0-5 4-7 8-7', C.tan, 2.2)
  p.r(-5, -16, 10, 6, C.steel, 1.5)
  p.inset(circ(0, 3, 16), a, (q) => q.l('M-17 5c11 4 23 4 34 0', b.mid, 4))
  p.shine(-6, -4, 5, 2.6)
  p.star(9, -21, 5.5, 2.3, 6, C.ember, -90, 1.5)
}

export function dropBomb(p: Pen, a: Tone, b: Tone) {
  p.p('M-12 -5l-10-8v26l10-8z', b, 2)
  p.e(3, 0, 18, 10, a)
  p.p('M9 -9.4c8 2 12 6 12 9.4s-4 7.4-12 9.4z', b, 2)
  p.l('M-10 -4c4-2 10-2.6 14-2.6', '#fff', 2, 0.85)
}

export function grenade(p: Pen, a: Tone, b: Tone) {
  p.k('M6 -18a5 5 0 1 1 6 8', C.steel, 1.8)
  p.r(-6, -18, 12, 9, C.steel, 2)
  p.inset('M-14 5a14 16 0 1 0 28 0a14 16 0 1 0 -28 0z', a, (q) => q.l('M-15 0h30M-15 10h30M-5 -12v34M5 -12v34', a.lo, 2))
  p.k('M-5 -16h-6l-3 14', b, 2.4)
  p.shine(-6, -3, 3.5, 1.8)
}

export function dynamite(p: Pen, a: Tone, b: Tone) {
  p.k('M0 -14c2-7 9-4 10-10', C.wood, 2)
  for (const x of [-14, -5, 4]) {
    p.r(x, -13, 10, 33, a, 1.5)
    p.l(`M${x + 2.6} -10v26`, '#fff', 1.5, 0.8)
  }
  p.r(-15, 2, 30, 6, b, 1, 1.8)
  p.star(10, -24, 5, 2.2, 6, C.ember, -90, 1.4)
}

export function laser(p: Pen, a: Tone, b: Tone) {
  p.k('M-4 0h26', a, 7)
  p.l('M-4 0h26', '#fff', 2.4)
  p.star(22, 0, 7, 3, 7, b, 0, 1.6)
  p.r(-22, -8, 16, 16, C.iron, 3)
  p.r(-9, -5, 6, 10, C.steel, 1.5)
  p.dot(-15, 0, 3, a.mid)
  p.l('M-20 -5h9', '#fff', 1.4, 0.7)
}

export function beam(p: Pen, a: Tone, b: Tone) {
  p.f('M-12 -4L24 -13V13L-12 4z', a.mid, 0.35)
  p.p('M-12 -4h36v8h-36z', a, 1.8)
  p.l('M-10 0h33', '#fff', 2.6)
  p.p('M-23 -11h10l4 6v10l-4 6h-10z', C.steel)
  p.r(-21, -6, 5, 12, b, 1, 1.4)
  for (const x of [2, 12]) p.k(`M${x} -8v16`, b, 2)
}

export function bolt(p: Pen, a: Tone) {
  p.p('M4 -23L-14 4h11l-5 20L16 -7H4z', a)
  p.l('M1 -17L-9 0', '#fff', 2, 0.9)
}

export function worm(p: Pen, a: Tone, b: Tone) {
  p.tube('M-19 12c6 0 6-14 13-14s7 14 14 14 6-12 6-18', a, 9)
  p.l('M-12 4l5 4M-3 -1l1 6M8 11l1 6', a.lo, 1.6)
  p.c(14, -8, 7, a)
  p.c(15, -10, 2.8, C.white, 1.3)
  p.dot(16, -10, 1.4, INK)
  p.l('M15 -4h4', b.lo, 1.6)
  p.shine(10, -12, 1.8, 1)
}

export function bot(p: Pen, a: Tone, b: Tone) {
  p.k('M0 -12v-8', C.steel, 2)
  p.c(0, -21, 3.2, b, 1.6)
  p.r(-21, -4, 5, 10, C.steel, 1.5, 1.8)
  p.r(16, -4, 5, 10, C.steel, 1.5, 1.8)
  p.r(-17, -12, 34, 26, a, 6)
  p.r(-12, -6, 24, 11, C.iron, 3, 1.6)
  p.c(-6, -0.5, 3, C.ice, 0)
  p.c(6, -0.5, 3, C.ice, 0)
  p.r(-7, 9, 14, 3, b, 1, 0)
  p.r(-11, 15, 8, 6, C.iron, 2, 1.8)
  p.r(3, 15, 8, 6, C.iron, 2, 1.8)
  p.l('M-13 -9h10', '#fff', 1.6, 0.85)
}

export function drone(p: Pen, a: Tone, b: Tone) {
  p.k('M-18 -12H18', C.iron, 2.4)
  p.e(-16, -14, 8, 2.2, C.steel, 1.8)
  p.e(16, -14, 8, 2.2, C.steel, 1.8)
  p.r(-3, -12, 6, 6, C.iron, 1, 1.6)
  p.e(0, 3, 14, 11, a)
  p.c(4, 3, 5.5, C.white, 1.8)
  p.dot(5, 3, 2.8, b.mid)
  p.dot(5.4, 3, 1.3, INK)
  p.k('M-7 13l-3 6M7 13l3 6', C.iron, 2)
  p.shine(-7, -2, 3.4, 1.6)
}

export function turret(p: Pen, a: Tone, b: Tone) {
  p.at(2, -4, (q) => {
    q.r(0, -3.5, 22, 7, C.steel, 1.5)
    q.r(19, -5, 5, 10, b, 1, 1.8)
  }, 1, -30)
  p.p('M-12 6a12 12 0 0 1 24 0z', a)
  p.p('M-16 6h32l5 14H-21z', C.iron)
  p.r(-8, 10, 16, 5, b, 1, 1.4)
  p.shine(-5, -3, 3, 1.5)
}

export function flame(p: Pen, a: Tone, b: Tone) {
  p.p('M1 -23c3 9 15 14 15 28a16 16 0 0 1-32 0c0-7 4-11 7-15 0 5 2 7 5 8 2-7 3-13 5-21z', a)
  p.p('M1 -3c2 5 9 8 9 14a10 10 0 0 1-20 0c0-5 4-7 5-11 1 3 2 4 3 4 1-2 2-4 3-7z', b, 1.5)
  p.p('M1 8c1 3 4 4 4 7a5 5 0 0 1-10 0c0-3 4-4 6-7z', '#fffbe0', 0)
}

export function fireball(p: Pen, a: Tone, b: Tone) {
  p.p('M8 -13C-4 -15-10-8-24-10c5 5 6 7 4 10 3 1 3 3-5 9 12 0 20 6 33 4z', a)
  p.c(8, 0, 13, b)
  p.ball(11, -2, 6, C.white, 0)
  p.l('M-14 -6c5 1 8 3 11 5M-14 7c5-1 8-3 11-4', b.hi, 2, 0.9)
}

export function ice(p: Pen, a: Tone, b: Tone) {
  p.p('M-20 18l2-18 8-10 6 12 2 16z', b)
  p.p('M6 18l4-20 8-6 4 14-2 12z', b)
  p.p('M-9 20l-1-26 10-17 10 17-1 26z', a)
  p.l('M0 -23v43M-10 -6l10 5 10-5', '#ffffff', 1.5, 0.85)
  p.l('M-5 2v13', '#fff', 2, 0.8)
}

export function flake(p: Pen, a: Tone, b: Tone) {
  let d = ''
  for (let i = 0; i < 6; i++) {
    const deg = i * 60 - 90
    const [x, y] = polar(0, 0, 21, deg)
    const [mx, my] = polar(0, 0, 12, deg)
    const [l1, l2] = polar(mx, my, 8, deg - 50)
    const [r1, r2] = polar(mx, my, 8, deg + 50)
    d += `M0 0L${x.toFixed(1)} ${y.toFixed(1)}M${mx.toFixed(1)} ${my.toFixed(1)}l${(l1 - mx).toFixed(1)} ${(l2 - my).toFixed(1)}m${(mx - l1).toFixed(1)} ${(my - l2).toFixed(1)}l${(r1 - mx).toFixed(1)} ${(r2 - my).toFixed(1)}`
  }
  p.k(d, a, 3.6)
  p.l(d, '#fff', 1.2, 0.9)
  p.c(0, 0, 5, b, 1.6)
}

export function snowball(p: Pen, a: Tone) {
  p.c(0, 0, 17, a)
  p.dot(-5, 6, 2.4, a.lo, 0.5)
  p.dot(6, 9, 1.8, a.lo, 0.5)
  p.dot(8, -3, 2, a.lo, 0.4)
  p.shine(-7, -8, 5, 2.6)
}

export function dirtball(p: Pen, a: Tone, b: Tone) {
  p.p('M-17 -4c0-10 8-16 17-16 10 0 18 7 18 18 0 11-8 20-19 20-10 0-18-8-18-18 0-1 1-2 2-4z', a)
  for (const [x, y, r] of [[-8, -6, 3], [7, -9, 2.2], [9, 5, 3.4], [-6, 8, 2.6], [0, 0, 1.8]] as const) p.c(x, y, r, b, 1.2)
  p.shine(-8, -13, 5, 2)
}

export function mound(p: Pen, a: Tone, b: Tone) {
  p.p('M-23 18c2-14 10-26 23-26s21 12 23 26z', a)
  p.p('M-17 2C-12 -5-6 -9 0 -9s12 4 17 11c-4 1-6 3-9 1s-5 2-8 0-5 2-8 0-6 1-9-1z', b, 1.8)
  p.dot(-8, 11, 2, a.lo)
  p.dot(6, 12, 2.4, a.lo)
  p.dot(13, 7, 1.6, a.lo)
}

export function rock(p: Pen, a: Tone) {
  p.p('M-20 6l6-17 14-8 16 9 5 16-12 12-20-2z', a)
  p.f('M0 -19l16 9 5 16-12 12 3-20z', a.lo, 0.55)
  p.f('M-14 -11l14-8 3 15-13 4z', a.hi, 0.7)
  p.l('M0 -19l3 15 13-5M3 -4l-9 21', a.lo, 1.6)
}

export function wall(p: Pen, a: Tone, b: Tone) {
  p.inset('M-12 -22h24v44h-24z', a, (q) => q.l('M-13 -11h26M-13 0h26M-13 11h26M-2 -23v12M4 -11v11M-3 0v11M3 11v12', a.lo, 1.8))
  p.l('M-9 -19h5M-9 3h4M6 -8h3', b.hi, 1.8, 0.9)
}

export function tower(p: Pen, a: Tone, b: Tone) {
  p.p('M-12 22l3-30h18l3 30z', a)
  p.p('M-15 -8v-14h7v5h5v-5h6v5h5v-5h7v14z', b)
  p.p('M-4 22v-9a4 4 0 0 1 8 0v9z', C.iron, 1.6)
  p.r(-2.5, -3, 5, 7, C.iron, 2, 1.3)
  p.l('M-7 -5l-2 22', '#fff', 1.4, 0.6)
}

export function dome(p: Pen, a: Tone, b: Tone) {
  p.inset('M-22 14a22 22 0 0 1 44 0z', a, (q) => q.l('M-11 15c0-8 4-18 11-24 7 6 11 16 11 24M-23 3h46', a.lo, 1.6, 0.8))
  p.r(-24, 13, 48, 6, b, 2)
  p.l('M-15 -4a16 16 0 0 1 9-11', '#fff', 2.2, 0.85)
}

export function box(p: Pen, a: Tone, b: Tone) {
  p.p('M0 -21l19 10v22L0 21l-19-10V-11z', a)
  p.p('M0 -21l19 10L0 -1l-19-10z', b, 1.8)
  p.f('M0 -1l19-10v22L0 21z', a.lo, 0.65)
  p.l('M0 -1v22', INK, 1.6)
}

export function tree(p: Pen, a: Tone, b: Tone) {
  p.r(-4, 4, 8, 18, b, 1.5)
  p.p('M0 -23c8 0 12 6 12 10 6 2 9 7 8 12-1 6-7 9-12 8-3 3-13 3-16 0-5 1-11-2-12-8-1-5 2-10 8-12 0-4 4-10 12-10z', a)
  p.shine(-6, -13, 4.5, 2.2)
  p.dot(8, -1, 2.2, a.lo, 0.6)
  p.dot(-6, 1, 1.8, a.lo, 0.6)
}

export function flower(p: Pen, a: Tone, b: Tone) {
  for (let i = 0; i < 6; i++) {
    const [x, y] = polar(0, 0, 12, i * 60 - 90)
    p.ball(x, y, 9, a, 2)
  }
  p.ball(0, 0, 9, b, 2)
}

export function mountain(p: Pen, a: Tone, b: Tone) {
  p.p('M-23 20L-8 -14l7 10 7-16 17 40z', a)
  p.p('M6 -20l-6 13 4-2 3 4 4-4 4 2z', b, 1.4)
  p.p('M-8 -14l-5 11 5-2 4 3z', b, 1.4)
  p.f('M6 -20v40h17z', a.lo, 0.35)
}

export function volcano(p: Pen, a: Tone) {
  p.p('M-23 21L-7 -12h14l16 33z', a)
  p.p('M-7 -12h14l4 8-5 6-3-8-3 13-3-13-4 7-4-5z', C.ember, 1.6)
  p.ball(-6, -19, 4, C.ember, 1.6)
  p.ball(5, -22, 3, C.ember, 1.5)
}

export function pit(p: Pen, a: Tone, b: Tone) {
  p.p('M-23 -6h11l2 22h20l2-22h11v28h-46z', a)
  p.r(-23, -9, 11, 5, b, 1.5, 1.6)
  p.r(12, -9, 11, 5, b, 1.5, 1.6)
  p.dot(-17, 10, 1.8, a.lo)
  p.dot(17, 12, 2, a.lo)
}

export function cave(p: Pen, a: Tone, b: Tone) {
  p.p('M-23 18C-23 -6-12-18 0-18s23 12 23 36z', a)
  p.p('M-12 18c0-14 5-22 12-22s12 8 12 22z', C.tar, 1.8)
  p.l('M-16 -2c4-6 9-10 14-11', b.hi, 2.2, 0.9)
}

export function bridge(p: Pen, a: Tone, b: Tone) {
  p.r(-23, -4, 46, 8, b, 1.5)
  p.p('M-22 4h8v18h-8zM14 4h8v18h-8z', a, 2)
  p.k('M-20 20Q0 -2 20 20', a, 3.5)
  p.k('M-20 -4v-9M-7 -4v-9M7 -4v-9M20 -4v-9M-22 -13h44', b, 2.2)
}

export function funnel(p: Pen, a: Tone, b: Tone) {
  p.p('M-22 -16h44L4 8v14h-8V8z', a)
  p.e(0, -16, 22, 5, b)
  p.l('M-15 -9L-3 3', '#fff', 2, 0.8)
}

export function spikes(p: Pen, a: Tone, b: Tone) {
  p.p('M-23 20l6-24 6 14 5-32 6 28 6-20 6 20 5-10 5 24z', a)
  p.l('M-6 -16l-1 30M6 -9v22M-17 0v14', b.hi, 1.6, 0.85)
  p.r(-24, 17, 48, 6, b, 1.5, 1.8)
}

export function shovel(p: Pen, a: Tone, b: Tone) {
  p.k('M0 -14V8', b, 4)
  p.r(-6, -23, 12, 9, a, 3)
  p.p('M-11 4h22v8c0 6-5 10-11 12-6-2-11-6-11-12z', C.steel)
  p.l('M0 7v12', C.steel.lo, 1.6)
}

export function fireworks(p: Pen, a: Tone, b: Tone, v: number) {
  let d = ''
  let e = ''
  for (let i = 0; i < 10; i++) {
    const deg = i * 36 + v * 10
    const [x0, y0] = polar(0, 0, 6, deg)
    const [x1, y1] = polar(0, 0, 18, deg)
    const seg = `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}`
    if (i % 2) d += seg
    else e += seg
  }
  p.k(d, a, 3.2)
  p.k(e, b, 3.2)
  for (let i = 0; i < 10; i++) {
    const [x, y] = polar(0, 0, 21, i * 36 + v * 10)
    p.c(x, y, 2.6, i % 2 ? a : b, 1.3)
  }
  p.sparkle(0, 0, 7)
}

export function candle(p: Pen, a: Tone, b: Tone) {
  p.inset('M-8 -14h16v36h-16z', a, (q) => q.l('M-10 -3L10 -11M-10 9L10 1M-10 21L10 13', b.mid, 3.6))
  p.r(-10, -17, 20, 5, C.steel, 1.5, 1.8)
  p.l('M-5 -10v28', '#fff', 1.5, 0.7)
}

export function ball(p: Pen, a: Tone, b: Tone) {
  p.inset(circ(0, 0, 16), a, (q) => q.f('M-18 -5c11 6 25 6 36 0v10c-11 6-25 6-36 0z', b.mid))
  p.shine(-6, -9, 5, 2.4)
}

export function beachball(p: Pen, a: Tone, b: Tone) {
  p.inset(circ(0, 0, 18), C.white, (q) => {
    q.f('M0 -18c-8 8-8 28 0 36 8-8 8-28 0-36z', a.mid)
    q.f('M0 -18c-14 4-20 14-18 24 6-10 10-16 18-24zM0 -18c14 4 20 14 18 24-6-10-10-16-18-24z', b.mid)
  })
  p.shine(-8, -9, 4, 2)
}

export function wheel(p: Pen, a: Tone, b: Tone) {
  p.c(0, 0, 18, C.iron)
  p.c(0, 0, 12, a, 1.8)
  let d = ''
  for (let i = 0; i < 5; i++) {
    const [x, y] = polar(0, 0, 11, i * 72 - 90)
    d += `M0 0L${x.toFixed(1)} ${y.toFixed(1)}`
  }
  p.l(d, a.lo, 3)
  p.c(0, 0, 4.5, b, 1.8)
  p.l('M-13 -9a16 16 0 0 1 9-7', '#fff', 1.8, 0.7)
}

export function drill(p: Pen, a: Tone, b: Tone) {
  p.r(-22, -9, 12, 18, b, 2)
  p.r(-11, -11, 4, 22, C.iron, 1, 1.8)
  p.p('M-7 -10L23 0-7 10z', a)
  p.l('M-3 -6l3 12M4 -4l2 9M10 -2l1 5M16 -1l.5 3', a.lo, 2.2)
}

export function shield(p: Pen, a: Tone, b: Tone) {
  p.p('M0 -22c7 5 12 6 18 6 1 20-5 31-18 39-13-8-19-19-18-39 6 0 11-1 18-6z', a)
  p.p('M0 -14c4 3 7 4 11 4 0 14-4 21-11 26-7-5-11-12-11-26 4 0 7-1 11-4z', b, 1.6)
  p.star(0, 0, 7, 3, 5, C.white, -90, 1.4)
  p.l('M-14 -12c0 8 1 13 3 18', '#fff', 1.8, 0.8)
}

export function goo(p: Pen, a: Tone, b: Tone) {
  p.p('M-20 8c0-14 8-22 20-22s20 8 20 22c0 6-4 8-6 6v5a3 3 0 0 1-6 0v-4c-3 2-7 2-10 0v6a3.5 3.5 0 0 1-7 0v-7c-3 3-11 2-11-8z', a)
  p.c(-6, -1, 3.2, C.white, 1.3)
  p.c(6, -1, 3.2, C.white, 1.3)
  p.dot(-5.4, -0.4, 1.6, INK)
  p.dot(6.6, -0.4, 1.6, INK)
  p.shine(-9, -9, 4, 2)
  p.c(14, -17, 3, b, 1.4)
}

export function drop(p: Pen, a: Tone) {
  p.p('M0 -22c6 10 15 18 15 28a15 15 0 0 1-30 0c0-10 9-18 15-28z', a)
  p.l('M-8 4a8 8 0 0 0 4 9', '#fff', 2.4, 0.9)
}

export function flask(p: Pen, a: Tone, b: Tone) {
  p.p('M-5 -20h10v10l11 16c4 7 0 14-7 14h-18c-7 0-11-7-7-14l11-16z', C.white)
  p.p('M-12 1h24l4 6c3 5 0 11-6 11h-20c-6 0-9-6-6-11z', a, 1.6)
  p.r(-7, -23, 14, 5, b, 1.5, 1.8)
  p.dot(-4, 9, 2.2, '#fff', 0.8)
  p.dot(4, 13, 1.5, '#fff', 0.8)
}

export function magnet(p: Pen, a: Tone) {
  const d = 'M-12 -16V2a12 12 0 0 0 24 0v-18'
  p.tube(d, a, 10)
  p.r(-17, -22, 10, 8, C.steel, 1, 2)
  p.r(7, -22, 10, 8, C.steel, 1, 2)
}

export function portal(p: Pen, a: Tone, b: Tone) {
  p.e(0, 0, 15, 22, a)
  p.e(0, 0, 10, 16, C.tar, 1.8)
  p.l('M0 -11c7 4 6 16-1 20-6-2-6-11 0-14 4 2 3 7-1 8', b.hi, 2.4)
  p.l('M-12 -8c1-6 4-10 8-12', '#fff', 1.8, 0.85)
}

export function vortex(p: Pen, a: Tone, b: Tone) {
  p.c(0, 0, 21, a)
  let d = ''
  for (let i = 0; i < 3; i++) {
    const s = i * 120
    const [x0, y0] = polar(0, 0, 18, s)
    const [x1, y1] = polar(0, 0, 20, s + 70)
    const [x2, y2] = polar(0, 0, 7, s + 120)
    d += `M${x0.toFixed(1)} ${y0.toFixed(1)}Q${x1.toFixed(1)} ${y1.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`
  }
  p.l(d, b.hi, 4)
  p.c(0, 0, 7, C.tar, 1.8)
}

export function tornado(p: Pen, a: Tone, b: Tone) {
  p.p('M-21 -20h42c-4 6-10 9-12 12 4 2 2 6-3 8 3 3 0 7-4 9 2 3 0 7-3 13l-3-1c-4-6-3-9-6-12-4-2-4-6-1-8-5-2-6-6-3-9-4-3-5-7-7-12z', a)
  p.l('M-17 -15c10 3 22 3 32 0M-10 -6c7 2 13 2 18 0M-7 3c4 1 9 1 12 0M-3 12c2 1 4 1 6 0', b.mid, 2.4)
  p.e(0, -20, 21, 3.5, C.white, 1.8)
}

export function mine(p: Pen, a: Tone, b: Tone) {
  for (let i = 0; i < 8; i++) {
    const deg = i * 45
    p.at(0, 0, (q) => q.r(12, -2.6, 9, 5.2, C.steel, 1.2, 1.8), 1, deg)
  }
  p.inset(circ(0, 0, 14), a, (q) => q.l('M-15 0h30', a.lo, 5))
  p.c(5, -5, 3.4, b, 1.6)
  p.shine(-6, -7, 4, 2)
}

export function arrow(p: Pen, a: Tone, b: Tone) {
  p.p('M-22 -6h18v-11l26 17-26 17V6h-18z', a)
  p.l('M-18 -2.5h18l-1-8 14 9', b.hi, 2, 0.9)
}

export function chain(p: Pen, a: Tone, b: Tone) {
  for (const [i, x] of [-13, 0, 13].entries()) {
    if (i % 2) p.r(x - 9, -3, 18, 6, b, 3, 2)
    else {
      p.l(`M${x - 6} -7h12a7 7 0 0 1 0 14h-12a7 7 0 0 1 0-14z`, INK, 7.6)
      p.l(`M${x - 6} -7h12a7 7 0 0 1 0 14h-12a7 7 0 0 1 0-14z`, a.mid, 5)
      p.l(`M${x - 5} -8h10`, a.hi, 1.5)
    }
  }
}

export function rope(p: Pen, a: Tone, b: Tone) {
  p.tube('M-18 -16c14-6 22 6 14 14s-10 10 2 14 16-6 20 2', a, 4.4)
  p.r(-23, -20, 9, 8, b, 2, 1.8)
  p.r(15, 10, 9, 8, b, 2, 1.8)
}

export function saw(p: Pen, a: Tone, b: Tone) {
  let d = ''
  for (let i = 0; i < 12; i++) {
    const [x0, y0] = polar(0, 0, 23, i * 30)
    const [x1, y1] = polar(0, 0, 16, i * 30 + 8)
    const [x2, y2] = polar(0, 0, 17, i * 30 + 22)
    d += `${i ? 'L' : 'M'}${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`
  }
  p.p(d + 'Z', a)
  p.c(0, 0, 10, a.lo, 0)
  p.c(0, 0, 6.5, b, 1.8)
  p.l('M-12 -6a13 13 0 0 1 7-7', '#fff', 2, 0.9)
}

export function hammer(p: Pen, a: Tone, b: Tone) {
  p.r(-3.5, -6, 7, 29, b, 2)
  p.r(-18, -21, 36, 17, a, 3)
  p.r(-19, -22, 6, 19, C.iron, 1.5, 1.8)
  p.r(13, -22, 6, 19, C.iron, 1.5, 1.8)
  p.l('M-10 -17h18', '#fff', 2, 0.85)
}

export function anvil(p: Pen, a: Tone, b: Tone) {
  p.p('M-23 -12h42c0 6-5 10-11 11l-1 7 8 5v8h-30v-8l8-5-1-7c-9-1-14-5-15-11z', a)
  p.l('M-19 -9h35', b.hi, 2, 0.9)
}

export function cloud(p: Pen, a: Tone) {
  p.p('M-14 12a10 10 0 0 1-2-20 13 13 0 0 1 24-4 10 10 0 0 1 8 12 7 7 0 0 1 0 12z', a)
  p.shine(-5, -11, 6, 2.4, -20)
}

export function raincloud(p: Pen, a: Tone, b: Tone) {
  p.at(0, -8, (q) => cloud(q, a), 0.92)
  for (const [x, y] of [[-11, 14], [0, 18], [11, 14]]) p.at(x, y, (q) => drop(q, b), 0.36)
}

export function stormcloud(p: Pen, a: Tone, b: Tone) {
  p.at(0, -10, (q) => cloud(q, a), 0.95)
  p.p('M2 -1l-10 13h7l-3 12 11-16H0l4-9z', b, 2)
}

export function meteor(p: Pen, a: Tone, b: Tone) {
  p.p('M6 -12C-6-10-14-6-25 0-14 6-6 10 6 12z', b)
  p.p('M6 -6C-2-5-8-3-15 0-8 3-2 5 6 6z', C.ember.hi, 0)
  p.at(8, 0, (q) => rock(q, a), 0.62, 20)
}

export function comet(p: Pen, a: Tone, b: Tone) {
  p.p('M4 -10C-6-8-16-4-25 0-16 4-6 8 4 10z', b, 1.8)
  p.star(8, 0, 14, 6.5, 5, a, 0)
  p.dot(6, -3, 2.4, '#fff', 0.9)
}

export function star(p: Pen, a: Tone, b: Tone) {
  p.star(0, 1, 22, 10, 5, a)
  p.star(0, 1, 10, 4.6, 5, b, -90, 1.2)
}

export function sun(p: Pen, a: Tone, b: Tone) {
  p.star(0, 0, 23, 14, 12, b)
  p.ball(0, 0, 12.5, a, 2)
}

export function orb(p: Pen, a: Tone, b: Tone) {
  p.glow(0, 0, 23, a.hi, 0.8)
  p.c(0, 0, 15, a)
  p.l('M-9 3c3-8 8-9 11-5s6 6 8 1', b.hi, 2.4, 0.9)
  p.shine(-6, -7, 4.5, 2.2)
}

export function orbit(p: Pen, a: Tone, b: Tone) {
  p.l('M-21 0a21 9 0 1 0 42 0a21 9 0 1 0-42 0', INK, 4.4)
  p.l('M-21 0a21 9 0 1 0 42 0a21 9 0 1 0-42 0', b.hi, 2.2)
  p.ball(0, 0, 10, a)
  p.ball(-19, 3, 4.5, b, 1.8)
  p.ball(17, -5, 4.5, b, 1.8)
}

export function ring(p: Pen, a: Tone, b: Tone) {
  p.l('M-14 0a14 14 0 1 0 28 0a14 14 0 1 0-28 0', INK, 11)
  p.l('M-14 0a14 14 0 1 0 28 0a14 14 0 1 0-28 0', a.mid, 8)
  p.l('M-13 -6a14 14 0 0 1 10-9', a.hi, 2.4)
  for (let i = 0; i < 4; i++) {
    const [x, y] = polar(0, 0, 14, i * 90 + 45)
    p.c(x, y, 2.8, b, 1.3)
  }
}

export function rays(p: Pen, a: Tone, b: Tone) {
  let d = ''
  for (let i = 0; i < 8; i++) {
    const [x, y] = polar(0, 0, 22, i * 45)
    d += `M0 0L${x.toFixed(1)} ${y.toFixed(1)}`
  }
  p.k(d, a, 3.6)
  p.l(d, '#fff', 1.2)
  p.ball(0, 0, 7, b, 2)
}

export function crystal(p: Pen, a: Tone, b: Tone) {
  p.p('M0 -23l14 12-5 34h-18l-5-34z', a)
  p.f('M0 -23l14 12-5 34H0z', a.lo, 0.5)
  p.l('M-14 -11L0 -5l14-6M0 -5v28', b.hi, 1.6, 0.9)
}

export function prism(p: Pen, a: Tone) {
  p.k('M-24 4L-8 0', C.white, 3)
  for (const [i, c] of [C.red, C.gold, C.green, C.sky].entries()) p.k(`M4 ${i * 2 - 2}L24 ${i * 7 - 10}`, c, 3)
  p.p('M0 -20l17 36h-34z', a)
  p.l('M0 -12l-10 22', '#fff', 2, 0.9)
}

export function bubble(p: Pen, a: Tone, b: Tone) {
  p.c(-3, 3, 16, a)
  p.c(13, -13, 7, b, 2)
  p.l('M-13 0a10 10 0 0 1 7-8', '#fff', 2.6)
  p.dot(-13, 5, 1.4, '#fff')
  p.dot(10, -16, 1.8, '#fff', 0.9)
}

export function balloon(p: Pen, a: Tone, b: Tone) {
  p.l('M0 13c-4 4 4 6 0 10', INK, 1.6)
  p.p('M-3 15l3-5 3 5z', b, 1.4)
  p.e(0, -5, 15, 17, a)
  p.shine(-6, -12, 4.5, 2.4)
}

export function ghost(p: Pen, a: Tone, b: Tone) {
  p.p('M-16 21V-4a16 16 0 0 1 32 0v25l-5-5-5 5-6-5-6 5-5-5z', a)
  p.e(-6, -4, 3, 4, INK, 0)
  p.e(6, -4, 3, 4, INK, 0)
  p.e(0, 6, 3, 3.5, b, 1.2)
  p.shine(-8, -13, 3.5, 1.6)
}

export function saucer(p: Pen, a: Tone, b: Tone) {
  p.f('M-10 8L-18 24H18L10 8z', b.hi, 0.6)
  p.p('M-11 0a11 11 0 0 1 22 0z', C.ice)
  p.e(0, 3, 23, 7, a)
  for (const x of [-12, 0, 12]) p.c(x, 4, 2.2, b, 1.1)
  p.shine(-4, -6, 3, 1.5)
}

export function blimp(p: Pen, a: Tone, b: Tone) {
  p.p('M-14 -6l-9-8v22l9-8z', b, 2)
  p.r(-6, 8, 12, 7, C.iron, 2, 1.8)
  p.inset('M-19 -2a21 11 0 1 0 42 0a21 11 0 1 0 -42 0z', a, (q) => q.l('M-4 -14v24', b.mid, 3.4))
  p.shine(6, -8, 6, 2, -5)
}

export function barrel(p: Pen, a: Tone, b: Tone) {
  p.inset('M-13 -20h26c4 12 4 28 0 40h-26c-4-12-4-28 0-40z', a, (q) => q.l('M-18 -9h36M-18 9h36', b.mid, 3.4))
  p.l('M-9 -16c-2 10-2 22 0 32', '#fff', 1.8, 0.7)
}

export function coin(p: Pen, a: Tone) {
  p.c(0, 0, 18, a)
  p.l('M-12 0a12 12 0 1 0 24 0a12 12 0 1 0-24 0', a.lo, 2)
  p.star(0, 0, 7.5, 3.4, 5, C.white, -90, 1.3)
  p.shine(-9, -11, 4, 1.8)
}

export function clover(p: Pen, a: Tone, b: Tone) {
  p.k('M0 0c2 10 6 16 10 21', b, 3)
  for (const [x, y] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) p.ball(x, y, 10, a, 2)
  p.dot(0, 0, 3, a.lo)
}

export function feather(p: Pen, a: Tone, b: Tone) {
  p.p('M18 -20C-4 -20-14 -6-14 12c14 2 30-10 32-32z', a)
  p.k('M-20 21C-10 8 0-4 12-14', b, 2)
}

export function spike(p: Pen, a: Tone, b: Tone) {
  p.p('M-16 -7L24 0l-40 7z', a)
  p.r(-22, -9, 7, 18, b, 2)
  p.l('M-12 -3L12 -1', '#fff', 1.5, 0.9)
}

export function blade(p: Pen, a: Tone, b: Tone) {
  p.p('M-20 16C-16-6-2-20 22-20 6-14-2-2-2 18z', a)
  p.p('M-20 16l5-6 13 2v6z', b, 1.6)
  p.l('M-12 6c4-10 10-16 20-21', '#fff', 1.6, 0.8)
}

export function cube(p: Pen, a: Tone, b: Tone) {
  box(p, a, b)
  p.c(-9, 6, 2.6, b, 1.2)
}

export function dice(p: Pen, a: Tone, b: Tone) {
  p.r(-17, -17, 34, 34, a, 7)
  for (const [x, y] of [[-8, -8], [8, -8], [0, 0], [-8, 8], [8, 8]]) p.dot(x, y, 3.2, b.mid)
}

export function mystery(p: Pen, a: Tone, b: Tone) {
  p.r(-18, -18, 36, 36, a, 6)
  p.k('M-6 -6a6 6 0 1 1 8 5.6C0 1 0 2 0 5', b, 4)
  p.c(0, 12, 3, b, 1.5)
}

export function clock(p: Pen, a: Tone, b: Tone) {
  p.r(-4, -23, 8, 6, b, 1.5, 1.8)
  p.c(0, 2, 18, a)
  p.c(0, 2, 13, C.white, 1.6)
  p.l('M0 -7v9l6 4', INK, 2.6)
}

export function jetpack(p: Pen, a: Tone, b: Tone) {
  p.p('M-12 10l5 14 5-14zM2 10l5 14 5-14z', C.ember, 1.8)
  p.r(-15, -18, 13, 29, a, 6)
  p.r(2, -18, 13, 29, a, 6)
  p.r(-16, -5, 32, 6, b, 1, 1.8)
  p.l('M-11 -13v5M6 -13v5', '#fff', 1.8, 0.9)
}

export function spring(p: Pen, a: Tone, b: Tone) {
  p.k('M-12 -12l24 5-24 5 24 5-24 5 24 5', a, 3.4)
  p.r(-16, -19, 32, 7, b, 2)
  p.r(-16, 13, 32, 7, b, 2)
}

export function wing(p: Pen, a: Tone, b: Tone) {
  p.p('M-18 14C-20-6-6-20 20-20c0 10-6 14-12 16 4 1 6 3 6 4-4 6-10 7-14 6 2 3 2 5 1 7-6 4-13 3-19 1z', a)
  p.l('M-14 10C-8 0 0-8 12-14M-12 12c4-4 9-7 14-9', b.mid, 2)
}

export function wave(p: Pen, a: Tone) {
  p.p('M-23 20C-23-4-10-20 6-20c10 0 16 6 16 12-4-5-10-6-14-2-6 6-2 18 15 22v8z', a)
  p.l('M-16 8C-14-4-6-13 4-15', '#fff', 2.4, 0.9)
  p.r(-24, 16, 48, 7, a.lo, 2, 1.6)
}

export function fountain(p: Pen, a: Tone, b: Tone) {
  p.tube('M0 14V-14', a, 6)
  p.tube('M0 -16c-10-4-17 4-18 16M0 -16c10-4 17 4 18 16', a, 3.6)
  p.ball(0, -18, 5, a, 1.8)
  p.p('M-18 12h36l-4 10h-28z', b)
}

export function sound(p: Pen, a: Tone, b: Tone) {
  p.p('M-21 -7h8l12-11v36L-13 7h-8z', a)
  p.k('M6 -8a11 11 0 0 1 0 16M13 -15a20 20 0 0 1 0 30', b, 3.2)
}

export function quake(p: Pen, a: Tone, b: Tone) {
  p.p('M-23 2h18l3 8-4 4 4 9H-23z', a)
  p.p('M23 2H5l3 8-4 4 4 9h15z', a)
  p.k('M-20 -10h8l4-9 5 14 5-12 4 10 3-3h11', b, 2.8)
}

export function crosshair(p: Pen, a: Tone, b: Tone) {
  p.c(0, 0, 18, C.white)
  p.c(0, 0, 12, a, 1.6)
  p.c(0, 0, 6, C.white, 1.4)
  p.dot(0, 0, 2.8, b.mid)
  p.k('M0 -23v9M0 14v9M-23 0h9M14 0h9', b, 2.4)
}

export function gun(p: Pen, a: Tone, b: Tone) {
  p.r(-4, -5, 26, 7, C.steel, 1.5)
  p.p('M-12 2h10l-3 16h-10z', b)
  p.r(-22, -10, 24, 14, a, 3)
  p.l('M-19 -6h16', '#fff', 1.6, 0.8)
  p.star(25, -1.5, 5, 2, 6, C.gold, 0, 1.4)
}

export function cannon(p: Pen, a: Tone, b: Tone) {
  p.at(0, -3, (q) => {
    q.p('M-18 -9h34l4-2v22l-4-2h-34a3 3 0 0 1-3-3v-12a3 3 0 0 1 3-3z', a)
    q.r(-6, -10, 4, 20, b, 1, 1.6)
    q.l('M-16 -5h10M2 -5h12', '#fff', 1.8, 0.85)
  }, 1, -22)
  p.c(-5, 11, 10, C.wood)
  p.c(-5, 11, 3, C.iron, 1.4)
}

export function revolver(p: Pen, a: Tone, b: Tone) {
  p.c(0, 0, 18, a)
  for (let i = 0; i < 6; i++) {
    const [x, y] = polar(0, 0, 10.5, i * 60 - 90)
    p.c(x, y, 4, b, 1.5)
  }
  p.c(0, 0, 3, C.iron, 1.2)
}

export function bee(p: Pen, a: Tone) {
  p.e(-6, -11, 8, 6, C.ice, 1.6)
  p.e(6, -11, 8, 6, C.ice, 1.6)
  p.p('M-14 3l-9 1 9 4z', C.iron, 1.6)
  p.inset('M-16 4a16 11 0 1 0 32 0a16 11 0 1 0 -32 0z', a, (q) => q.f('M-7 -8h5v24h-5zM2 -8h5v24H2z', INK, 0.85))
  p.dot(11, 1, 2, INK)
  p.shine(-8, -1, 3, 1.4)
}

export function bugs(p: Pen, a: Tone, b: Tone) {
  for (const [x, y, s] of [[-10, -10, 0.55], [10, -4, 0.65], [-6, 12, 0.6]] as const)
    p.at(x, y, (q) => {
      q.k('M-14 -10L14 10M14 -10L-14 10M-16 0h32', INK, 1.5)
      q.e(0, 0, 12, 14, a)
      q.c(0, -14, 6, b, 1.8)
      q.l('M0 -10v22', a.lo, 1.8)
    }, s)
}

export function hive(p: Pen, a: Tone, b: Tone) {
  p.e(0, 12, 16, 7, a)
  p.e(0, 2, 18, 7.5, a)
  p.e(0, -8, 14, 7, a)
  p.e(0, -16, 8, 5, a)
  p.e(0, 14, 4, 3, b, 1.4)
}

export function spiderArt(p: Pen, a: Tone, b: Tone) {
  let d = ''
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const y = -7 + i * 5
      d += `M${s * 5} ${y}L${s * 15} ${y - 8 + i * 3}L${s * 22} ${y + 4 + i * 3}`
    }
  p.k(d, a.lo, 2.6)
  p.e(0, 5, 11, 12, a)
  p.c(0, -9, 7.5, a)
  p.p('M0 0l4 5-4 5-4-5z', b, 1.3)
  p.dot(-3, -10, 2, '#fff')
  p.dot(3, -10, 2, '#fff')
  p.shine(-5, 0, 2.6, 1.3)
}

export function smoke(p: Pen, a: Tone) {
  p.ball(-9, 8, 10, a, 2)
  p.ball(8, 10, 9, a, 2)
  p.ball(0, -6, 13, a, 2)
}

export function popper(p: Pen, a: Tone, b: Tone) {
  for (const [x, y, c] of [[12, -16, C.sky], [19, -3, C.gold], [2, -20, C.green], [18, 10, C.red]] as const) p.r(x - 3, y - 2.5, 6, 5, c, 1, 1.4)
  p.inset('M-20 20l10-30 20 20z', a, (q) => q.l('M-17 2l15 15M-13 -6l19 19', b.mid, 2.6))
}

export function bulb(p: Pen, a: Tone, b: Tone) {
  p.p('M0 -21a15 15 0 0 1 9 27v5h-18V6a15 15 0 0 1 9-27z', a)
  p.l('M-5 0l3-4 4 5 3-5', b.lo, 2)
  p.r(-7, 11, 14, 9, C.steel, 2)
  p.shine(-7, -12, 3.6, 1.8)
}

export function battery(p: Pen, a: Tone, b: Tone) {
  p.r(-5, -23, 10, 6, C.steel, 1.5, 1.8)
  p.r(-12, -18, 24, 39, a, 4)
  p.p('M3 -12L-7 4h6l-2 12 10-16H1z', b, 1.6)
}

export function coil(p: Pen, a: Tone, b: Tone) {
  p.r(-4, -8, 8, 28, C.iron, 1)
  for (const y of [-4, 3, 10]) p.e(0, y, 10, 3, b, 1.6)
  p.r(-12, 17, 24, 6, C.steel, 1.5)
  p.ball(0, -13, 9, a)
}

export function lightningRod(p: Pen, a: Tone, b: Tone) {
  p.p('M6 -23L-4 -8h7l-3 10 10-15h-7z', b, 2)
  p.r(-2.5, 2, 5, 20, C.steel, 1, 1.8)
  p.r(-10, 18, 20, 5, a, 1.5, 1.8)
}

export function satellite(p: Pen, a: Tone, b: Tone) {
  p.r(-23, -8, 13, 16, C.blue, 1.5, 1.8)
  p.r(10, -8, 13, 16, C.blue, 1.5, 1.8)
  p.l('M-16.5 -8v16M16.5 -8v16', C.blue.hi, 1.4)
  p.r(-10, -10, 20, 20, a, 3)
  p.p('M-5 10h10l3 7h-16z', b, 1.8)
  p.k('M0 -10v-8', C.steel, 1.8)
  p.c(0, -19, 2.8, b, 1.4)
}

export function swap(p: Pen, a: Tone, b: Tone) {
  p.at(0, -9, (q) => arrow(q, a, b), 0.85)
  p.at(0, 9, (q) => arrow(q, b, a), 0.85, 180)
}

export function dash(p: Pen, a: Tone, b: Tone) {
  p.k('M-22 -9h9M-24 0h10M-22 9h9', b, 3)
  p.p('M-10 -13h14L20 0 4 13h-14l8-13z', a)
  p.l('M-3 -9h6L17 0', '#fff', 1.8, 0.85)
}

export function lift(p: Pen, a: Tone, b: Tone) {
  p.p('M0 -23l15 15H6v8H-6V-8h-9z', b)
  p.r(-15, 4, 30, 8, a, 2)
  p.r(-20, 13, 40, 9, a, 2)
}

export function sink(p: Pen, a: Tone, b: Tone) {
  p.r(-23, 6, 46, 16, a, 2)
  p.at(0, -8, (q) => arrow(q, b, C.white), 0.8, 90)
}

export function dozer(p: Pen, a: Tone, b: Tone) {
  p.r(-12, -16, 14, 14, C.ice, 2)
  p.r(-20, -4, 30, 14, a, 3)
  p.r(-22, 9, 30, 12, C.iron, 6)
  for (const x of [-15, -7, 1]) p.dot(x, 15, 2.6, '#aab4c8')
  p.p('M12 -2c6 0 10 6 11 22H12z', b)
}

export function lollipop(p: Pen, a: Tone, b: Tone) {
  p.k('M0 0v22', C.white, 3.4)
  p.c(0, -6, 16, a)
  p.l('M0 -6c3-2 6 1 4 4s-9 1-9-5 8-9 13-4 3 15-8 16', b.hi, 2.8)
}

export function cauldron(p: Pen, a: Tone, b: Tone) {
  p.p('M-17 -4h34c4 14-4 25-17 25s-21-11-17-25z', a)
  p.e(0, -5, 18, 5.5, b)
  p.ball(-6, -12, 4, b, 1.4)
  p.ball(7, -16, 3, b, 1.4)
  p.l('M-12 2c0 5 2 9 5 12', '#fff', 1.8, 0.6)
}

export function lock(p: Pen, a: Tone, b: Tone) {
  p.k('M-9 -2v-8a9 9 0 0 1 18 0v8', C.steel, 4)
  p.r(-16, -3, 32, 24, a, 4)
  p.c(0, 7, 3.6, b, 1.4)
  p.l('M0 9v6', INK, 2.4)
}

export function yoyo(p: Pen, a: Tone, b: Tone) {
  p.k('M0 -22V0', C.white, 1.6)
  p.c(0, 6, 15, a)
  p.c(0, 6, 8, b, 1.6)
  p.dot(0, 6, 2.5, INK)
  p.shine(-7, -2, 3.4, 1.7)
}

export function paddle(p: Pen, a: Tone, b: Tone) {
  p.k('M-10 6l-10 14', C.wood, 4.5)
  p.c(-4, 0, 13, a)
  p.l('M6 -6l8-8', INK, 1.4, 1, '2 2')
  p.ball(15, -15, 6, b, 1.8)
}

export function popcorn(p: Pen, a: Tone, b: Tone) {
  for (const [x, y] of [[-10, -10], [0, -15], [10, -10], [-4, -6], [6, -6]]) p.ball(x, y, 7, b, 1.8)
  p.inset('M-15 -4h30l-5 26h-20z', a, (q) => q.l('M-6 -5l2 28M6 -5l-2 28', '#fff', 3.4))
}

export function lemon(p: Pen) {
  p.p('M-22 0c3-4 5-4 8-8 8-8 20-8 28 0 3 4 5 4 8 8-3 4-5 4-8 8-8 8-20 8-28 0-3-4-5-4-8-8z', C.gold)
  p.shine(-6, -6, 6, 2.2, -10)
}

export function pie(p: Pen, a: Tone, b: Tone) {
  p.p('M-21 4h42l-5 15h-32z', b)
  p.p('M-22 4c2-14 12-18 22-18s20 4 22 18z', a)
  p.l('M-12 -2c4-6 8-8 12-8', '#fff', 2, 0.7)
  p.l('M-14 10h28', b.lo, 1.6)
}

export function rainbow(p: Pen) {
  const cols = [C.red, C.orange, C.gold, C.green, C.sky]
  p.l('M-20 12a20 20 0 0 1 40 0', INK, 18)
  cols.forEach((c, i) => p.l(`M${-27 + i * 3.2} 12a${27 - i * 3.2} ${27 - i * 3.2} 0 0 1 ${(27 - i * 3.2) * 2} 0`, c.mid, 3.3))
}

export function slingshot(p: Pen, a: Tone, b: Tone) {
  p.tube('M0 22V6C-8 2-13-6-13-18M0 6c8-4 13-12 13-24', a, 5)
  p.k('M-13 -16L0 -6 13 -16', b, 2.2)
  p.ball(0, -8, 5, C.iron, 1.6)
}

export function pillow(p: Pen, a: Tone) {
  p.p('M-20 -16c10 4 30 4 40 0-4 10-4 22 0 32-10-4-30-4-40 0 4-10 4-22 0-32z', a)
  p.l('M-12 -9c6 2 12 2 18 1', '#fff', 2, 0.9)
  p.l('M-8 4c4 2 10 2 14 0', a.lo, 1.6)
}

export function trace(p: Pen, a: Tone, b: Tone) {
  for (const [i, y] of [-18, -2, 14].entries()) {
    const c = i % 2 ? b : a
    p.k(`M-20 18Q-6 ${y - 8} 18 ${y}`, c, 2.4)
    p.c(18, y, 3.6, c, 1.6)
  }
}

export function wrecker(p: Pen, a: Tone, b: Tone) {
  p.k('M0 -23V-6', b, 3.4)
  p.ball(0, 7, 14, a)
}

export function wire(p: Pen, a: Tone, b: Tone) {
  p.k('M-22 -8c10 8 20 8 44 0M-22 8c10 8 20 8 44 0', a, 2.6)
  let d = ''
  for (let x = -16; x <= 16; x += 11) d += `M${x - 3} -9l6 8m0-8l-6 8M${x - 3} 7l6 8m0-8l-6 8`
  p.k(d, b, 1.6)
}

export function pipe(p: Pen, a: Tone, b: Tone) {
  p.tube('M-22 -8h22v20', a, 10)
  p.r(-20, -15, 5, 14, C.iron, 1, 1.6)
  p.r(-7, 10, 14, 5, C.iron, 1, 1.6)
  p.ball(12, 16, 4.5, b, 1.6)
}

export function sunburst(p: Pen, a: Tone, b: Tone) {
  p.star(0, 0, 23, 8, 8, a)
  p.star(0, 0, 14, 6, 8, b, -67.5, 1.5)
  p.c(0, 0, 4.5, C.white, 1.2)
}

export function hose(p: Pen, a: Tone, b: Tone) {
  p.p('M-4 -4L23 -14v28L-4 4z', b, 1.8)
  p.l('M0 -1l20-8M0 1l20 8M2 0h18', '#fff', 1.6, 0.85)
  p.r(-22, -6, 18, 12, a, 2)
  p.r(-6, -7, 5, 14, C.steel, 1, 1.6)
}

export function nozzle(p: Pen, a: Tone, b: Tone) {
  p.p('M-6 -3c8-4 12-10 29-12-4 6-2 9 1 12-3 2-3 4 0 6-3 3-5 6-1 12C6 7 2 1-6 -3z', b)
  p.f('M-2 0c8-3 14-7 22-8-2 4-2 12 0 16-8-1-14-5-22-8z', '#fff6a0', 0.85)
  p.r(-23, -5, 19, 10, a, 2)
  p.r(-8, -6, 5, 12, C.steel, 1, 1.6)
}

export function puzzle(p: Pen, a: Tone) {
  p.p('M-16 -12h10a5 5 0 1 1 8 0h12v10a5 5 0 1 1 0 8v12H-2a5 5 0 1 0-8 0h-6z', a)
  p.l('M-12 -8v22', '#fff', 1.8, 0.8)
}

export function heart(p: Pen, a: Tone) {
  p.p('M0 20C-26 2-20-20-10-20c6 0 9 4 10 7 1-3 4-7 10-7 10 0 16 22-10 40z', a)
  p.shine(-10, -11, 4, 2)
}

export function frog(p: Pen, a: Tone, b: Tone) {
  p.c(-9, -10, 7, a)
  p.c(9, -10, 7, a)
  p.e(0, 6, 20, 14, a)
  p.e(0, 11, 12, 7, b, 0)
  for (const x of [-9, 9]) {
    p.c(x, -11, 4, C.white, 1.3)
    p.dot(x + 0.6, -10.5, 2, INK)
  }
  p.l('M-8 4c5 4 11 4 16 0', INK, 1.8)
}

export function toaster(p: Pen, a: Tone, b: Tone) {
  p.r(-10, -20, 8, 14, b, 3)
  p.r(2, -20, 8, 14, b, 3)
  p.r(-19, -9, 38, 28, a, 8)
  p.l('M-13 -3h22', '#fff', 2, 0.8)
  p.r(18, 0, 5, 4, C.iron, 1, 1.4)
}

export function blender(p: Pen, a: Tone, b: Tone) {
  p.p('M-14 -18h28l-5 28h-18z', C.ice)
  p.p('M-12 -6h24l-3 16h-18z', a, 1.6)
  p.r(-15, -23, 30, 6, C.iron, 2)
  p.p('M-12 10h24l4 12h-32z', b)
}

export function disco(p: Pen, a: Tone) {
  p.k('M0 -23v5', C.steel, 1.6)
  p.inset(circ(0, 2, 18), a, (q) => {
    q.l('M-20 2h40M-20 -8h40M-20 12h40M0 -18v40M-8 -16c-4 10-4 26 0 36M8 -16c4 10 4 26 0 36', a.lo, 1.4)
    q.r(-7, -6, 6, 6, '#fff', 0, 0)
    q.r(2, 4, 6, 6, C.pink.hi, 0, 0)
  })
}

export function phoenix(p: Pen, a: Tone, b: Tone) {
  p.p('M0 -14c4-8 14-10 23-8-4 8-10 14-16 16 4 4 4 10 0 14-2 4-4 10-7 15-3-5-5-11-7-15-4-4-4-10 0-14-6-2-12-8-16-16 9-2 19 0 23 8z', a)
  p.p('M0 -6c4 6 4 14 0 24-4-10-4-18 0-24z', b, 1.3)
  p.c(0, -14, 5, b, 1.8)
}

export function potato(p: Pen, a: Tone) {
  p.p('M-19 -2c0-10 10-14 19-13 12 1 20 7 20 16 0 10-10 15-21 15-11 0-18-7-18-18z', a)
  for (const [x, y] of [[-8, 0], [6, -5], [8, 8], [-3, 9]]) p.dot(x, y, 1.6, a.lo)
  p.shine(-10, -8, 3.6, 1.6)
}

export function flare(p: Pen, a: Tone, b: Tone) {
  p.r(-5, -2, 10, 24, a, 2)
  p.r(-5, 6, 10, 4, C.white, 0, 1.2)
  p.star(0, -11, 13, 6, 8, b)
  p.c(0, -11, 4, '#fff', 0)
}

export function moles(p: Pen, a: Tone, b: Tone) {
  p.p('M-20 18C-20-6-10-16 0-16s20 10 20 34z', a)
  p.p('M-6 -15c4 2 8 2 12 0l4 14H-10z', b, 1.4)
  p.dot(-8, -1, 2.2, INK)
  p.dot(8, -1, 2.2, INK)
  p.c(0, 5, 3.4, C.pink, 1.3)
}

export function torpedo(p: Pen, a: Tone, b: Tone) {
  p.p('M-14 -4l-9-7v22l9-7z', b, 2)
  p.r(-16, -8, 34, 16, a, 8)
  p.p('M8 -8h2c7 0 12 4 12 8s-5 8-12 8H8z', b, 2)
  p.l('M-12 -4h16', '#fff', 1.8, 0.85)
}

export function glob(p: Pen, a: Tone, b: Tone) {
  p.p('M-16 4c-4-10 4-18 12-17 6-6 18-2 18 7 6 4 4 16-4 18-6 5-16 3-20-1-4-1-6-4-6-7z', a)
  p.c(6, 6, 3, b, 1.2)
  p.shine(-7, -7, 4.5, 2.2)
}

export function pellets(p: Pen, a: Tone, b: Tone) {
  const pts = [[-12, -12], [4, -16], [15, -6], [-2, -2], [-15, 6], [8, 10], [-4, 16]]
  pts.forEach(([x, y], i) => p.ball(x, y, i % 2 ? 5.5 : 6.5, i % 3 ? a : b, 1.8))
}

export function cone(p: Pen, a: Tone, b: Tone) {
  p.p('M-14 -2h28L0 23z', C.tan)
  p.l('M-7 2l9 12M7 2l-9 12', C.tan.lo, 1.4)
  p.p('M-16 -2a16 16 0 0 1 32 0z', a)
  p.p('M-9 -14a9 9 0 0 1 18 0z', b, 1.6)
  p.shine(-8, -8, 3, 1.4)
}

export function hover(p: Pen, a: Tone, b: Tone) {
  p.at(-10, -10, (q) => box(q, a, b), 0.55)
  p.at(11, 0, (q) => box(q, b, a), 0.5)
  p.at(-6, 13, (q) => box(q, a, b), 0.45)
}

export function coins(p: Pen, a: Tone, b: Tone) {
  p.p('M-18 0h36c4 12-4 22-18 22S-22 12-18 0z', b)
  for (const [x, y] of [[-9, -3], [2, -7], [11, -2], [-3, -15]]) p.ball(x, y, 6, a, 1.8)
  p.r(-20, -1, 40, 6, b, 3)
}

export function antenna(p: Pen, a: Tone, b: Tone) {
  p.k('M0 0v22M-8 22h16', C.iron, 3)
  p.p('M-18 -12a18 18 0 0 0 30 16z', a)
  p.k('M-3 -4L8 -15', C.steel, 2)
  p.c(9, -16, 4, b, 1.6)
}

export function web(p: Pen, a: Tone, b: Tone) {
  let d = ''
  for (let i = 0; i < 8; i++) {
    const [x, y] = polar(0, 0, 22, i * 45)
    d += `M0 0L${x.toFixed(1)} ${y.toFixed(1)}`
  }
  for (const r of [8, 15]) {
    for (let i = 0; i <= 8; i++) {
      const [x, y] = polar(0, 0, r, i * 45)
      d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
    }
  }
  p.k(d, a, 1.8)
  p.ball(0, 0, 5, b, 1.6)
}

export function grid(p: Pen, a: Tone, b: Tone) {
  p.k('M-14 -14h28v28h-28zM-14 -14L14 14M14 -14L-14 14', a, 2.6)
  for (const [x, y] of [[-14, -14], [14, -14], [14, 14], [-14, 14]]) p.ball(x, y, 6, b, 1.8)
}

export function spiral(p: Pen, a: Tone) {
  p.tube('M0 0a3 3 0 0 1 6 0 6 6 0 0 1-12 0 10 10 0 0 1 20 0 14 14 0 0 1-28 0 18 18 0 0 1 36 0', a, 4)
}

export function platform(p: Pen, a: Tone, b: Tone) {
  p.r(-22, 10, 44, 11, b, 2)
  p.r(-9, -12, 18, 23, a, 2)
  p.r(-15, -19, 30, 8, b, 2)
}

export function island(p: Pen, a: Tone, b: Tone) {
  p.e(0, 15, 23, 7, C.sky)
  p.p('M-13 14c2-10 6-14 13-14s11 4 13 14z', a)
  p.k('M0 0c0-8 2-12 4-16', C.wood, 2.4)
  p.p('M4 -16c-8-6-14-2-16 2 6-2 10-2 16-2zM4 -16c8-6 14-2 16 2-6-2-10-2-16-2z', b, 1.6)
}

export function twinWalls(p: Pen, a: Tone, b: Tone) {
  for (const x of [-13, 13]) p.at(x, 0, (q) => wall(q, a, b), 0.9)
}

export const SUBJECTS = {
  boom, shell, bullet, rocket, bomb, dropBomb, grenade, dynamite, laser, beam, bolt, worm, bot, drone, turret,
  flame, fireball, ice, flake, snowball, dirtball, mound, rock, wall, twinWalls, tower, dome, box, tree, flower,
  mountain, volcano, pit, cave, bridge, funnel, spikes, shovel, fireworks, candle, ball, beachball, wheel, drill,
  shield, goo, drop, flask, magnet, portal, vortex, tornado, mine, arrow, chain, rope, saw, hammer, anvil, cloud,
  raincloud, stormcloud, meteor, comet, star, sun, orb, orbit, ring, rays, crystal, prism, bubble, balloon, ghost,
  saucer, blimp, barrel, coin, clover, feather, spike, blade, cube, dice, mystery, clock, jetpack, spring, wing,
  wave, fountain, sound, quake, crosshair, gun, cannon, revolver, bee, bugs, hive, spider: spiderArt, smoke, popper,
  bulb, battery, coil, lightningRod, satellite, swap, dash, lift, sink, dozer, lollipop, cauldron, lock, yoyo,
  paddle, popcorn, lemon, pie, rainbow, slingshot, pillow, trace, wrecker, wire, pipe, sunburst, hose, nozzle,
  puzzle, heart, frog, toaster, blender, disco, phoenix, potato, flare, moles, torpedo, glob, pellets, cone, hover,
  coins, antenna, web, grid, spiral, platform, island,
} satisfies Record<string, Subject>

export type SubjectName = keyof typeof SUBJECTS

/** Subjects drawn pointing right, which can be aimed along the flight path. */
export const AIMED = new Set<SubjectName>(['shell', 'bullet', 'rocket', 'dropBomb', 'laser', 'beam', 'fireball', 'drill', 'arrow', 'chain', 'meteor', 'comet', 'spike', 'gun', 'hose', 'nozzle', 'torpedo'])
