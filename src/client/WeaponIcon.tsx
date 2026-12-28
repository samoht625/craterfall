import type { ReactNode } from 'react'
import type { Effect, Shape, Spec } from '../shared/arsenal/spec'
import { weapon } from '../shared/weapons'
import { iconColor } from './armory'

const S = (d: string, o: { w?: number; dash?: string; a?: number } = {}) => (
  <path key={`s${d}`} d={d} fill="none" stroke="currentColor" strokeWidth={o.w ?? 2} strokeDasharray={o.dash} opacity={o.a} />
)
const F = (d: string, a = 1) => <path key={d} d={d} fill="currentColor" opacity={a} />
const D = (x: number, y: number, r = 2.2, a = 1) => <circle key={`${x},${y},${r}`} cx={x} cy={y} r={r} fill="currentColor" opacity={a} />
const R = (x: number, y: number, r: number, w = 2) => <circle key={`r${x},${y}`} cx={x} cy={y} r={r} fill="none" stroke="currentColor" strokeWidth={w} />
const burst = (x: number, y: number, r: number, n = 8, a = 1) => {
  const pts: string[] = []
  for (let i = 0; i < n * 2; i++) {
    const t = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2
    const rr = i % 2 ? r * 0.48 : r
    pts.push(`${(x + Math.cos(t) * rr).toFixed(1)},${(y + Math.sin(t) * rr).toFixed(1)}`)
  }
  return <polygon key={`b${x},${y},${r}`} points={pts.join(' ')} fill="currentColor" opacity={a} />
}
const shell = (x: number, y: number, rot: number, s = 1) => (
  <g key={`s${x},${y}`} transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
    <path d="M-6 -3h6c3 0 5 1.5 6 3-1 1.5-3 3-6 3h-6z" fill="currentColor" />
    <path d="M-3 -3v6" stroke="rgba(10,14,24,.55)" strokeWidth="1.3" />
  </g>
)
const ground = S('M4 26h24', { a: 0.45 })

const ICONS: Record<string, ReactNode> = {
  'single-shot': [S('M5 26C8 14 13 9 19 10', { dash: '1 3.4' }), shell(22, 11, 20, 1.25)],
  'big-shot': [burst(16, 16, 13, 10, 0.35), burst(16, 16, 8.5, 8)],
  '3-shot': [S('M5 27L13 13M5 27l13-9M5 27l17-3', { w: 1.4, a: 0.5 }), D(14, 11, 3), D(20, 17, 3), D(24, 24, 3)],
  '5-shot': [S('M16 28L5 13M16 28L10 8M16 28V6M16 28L22 8M16 28l11-15', { w: 1.2, a: 0.45 }), D(5, 12, 2.2), D(10, 7.5, 2.2), D(16, 5.5, 2.2), D(22, 7.5, 2.2), D(27, 12, 2.2)],
  jackhammer: [F('M9 5h14v5H9z'), F('M13 10h6v8h-6z', 0.7), S('M16 18v7'), S('M6 27h20M9 23l-3-2M23 23l3-2', { a: 0.6 })],
  heatseeker: [S('M4 25c8 0 8-11 15-12', { dash: '2 3' }), shell(22, 12, -25, 1.1), S('M22 22l2-3 2 3M25 26l2-3', { w: 1.5, a: 0.6 })],
  tracer: [S('M4 26Q12 8 27 7M4 26Q14 14 28 15M4 26q12-4 24-3', { w: 1.6, dash: '1.5 3' }), D(27, 7, 2), D(28, 15, 2), D(28, 23, 2)],
  'pile-driver': [F('M11 4h10v6H11z'), F('M14 10h4v9l-2 4-2-4z', 0.8), S('M4 15h6v13M28 15h-6v13', { a: 0.5 })],
  'dirt-mover': [F('M5 16L27 6v20z', 0.3), S('M5 16l22-10M5 16l22 10'), D(17, 16, 1.8), D(23, 12, 1.6), D(23, 20, 1.6)],
  'crazy-ivan': [S('M4 22l5-6-1 7 7-8 1 7 6-6', { w: 1.8 }), burst(23, 10, 6, 7), burst(9, 9, 3.5, 6, 0.7), burst(24, 24, 3.5, 6, 0.7)],
  spider: [S('M16 3v26M3 16h26M7 7l18 18M25 7L7 25', { w: 1.1, a: 0.5 }), R(16, 16, 8, 1.1), D(16, 16, 3.4)],
  'sniper-rifle': [R(16, 16, 9), S('M16 3v7M16 22v7M3 16h7M22 16h7'), D(16, 16, 1.8)],
  'magic-wall': [F('M12 9h8v18h-8z', 0.85), S('M12 15h8M12 21h8M16 9v6M16 21v6', { w: 1, a: 0.4 }), S('M6 8v4M4 10h4M26 12v4M24 14h4', { w: 1.5 }), ground],
  'dirt-slinger': [F('M4 10c5 4 8 10 12 15 4-5 7-11 12-15-2 9-6 15-12 17-6-2-10-8-12-17z', 0.85), D(7, 6, 1.6), D(25, 6, 1.6), D(16, 12, 1.8)],
  zapper: [F('M18 3L8 18h7l-2 11 11-16h-7z'), S('M5 9l3 2M27 22l-3-2', { w: 1.5, a: 0.6 })],
  napalm: [F('M16 3c2 6 9 9 9 16a9 9 0 0 1-18 0c0-4 2-6 4-8 0 3 1 4 3 5 1-4 1-8 2-13z'), <path key="i" d="M16 17c1 3 4 4 4 7a4 4 0 0 1-8 0c0-2 2-3 4-7z" fill="rgba(10,14,24,.5)" />],
  'hail-storm': [S('M16 4v24M5.6 10l20.8 12M5.6 22l20.8-12'), S('M13 6l3 3 3-3M13 26l3-3 3 3', { w: 1.6 }), D(16, 16, 2.4)],
  'ground-hog': [S('M4 11h24', { a: 0.5 }), S('M6 11l14 14', { w: 5, a: 0.3 }), shell(19, 23, 45, 1.1), D(8, 7, 1.5), D(12, 5, 1.2)],
  worm: [S('M4 9h24', { a: 0.5 }), S('M8 9c0 18 14 18 15 3', { w: 4 }), D(23, 11, 3.2)],
  'homing-worm': [S('M4 10h24', { a: 0.5 }), S('M6 10c0 14 4 15 11 15 5 0 6-3 6-9', { w: 3.4 }), F('M19 15l4-5 4 5z'), R(23, 5, 2.2, 1.5)],
  skipper: [S('M3 22q5-14 10 0 4-10 8 0 3-6 6-1', { dash: '2 3' }), D(27, 21, 3), ground],
  'chain-reaction': [S('M8 22l8-9 8 8M16 13l-6-6', { w: 1.4, a: 0.5 }), burst(8, 22, 5.5), burst(16, 13, 6.5), burst(24, 21, 5), burst(10, 7, 3.5, 6, 0.7)],
  pineapple: [<ellipse key="e" cx="16" cy="19" rx="7" ry="9" fill="currentColor" />, S('M16 10c-1-3-3-5-5-6M16 10c1-3 3-5 5-6M16 10V3'), <path key="x" d="M11 15l10 9M21 15l-10 9" stroke="rgba(10,14,24,.5)" strokeWidth="1.3" />],
  firecracker: [burst(16, 14, 5.5), burst(7, 19, 3.8, 6, 0.8), burst(25, 19, 3.8, 6, 0.8), S('M10 26H4M22 26h6M4 26l2-2M28 26l-2-2', { w: 1.6, a: 0.7 })],
  'homing-missile': [S('M4 14q8-10 14-6', { dash: '2 3' }), shell(19, 16, 90, 1.2), S('M13 27h12', { a: 0.6 })],
  dirtball: [D(17, 15, 9, 0.9), <g key="p" fill="rgba(10,14,24,.45)"><circle cx="14" cy="12" r="1.8" /><circle cx="20" cy="17" r="2.2" /><circle cx="14" cy="19" r="1.2" /></g>, S('M4 22l4-3M5 27l5-4', { w: 1.5, a: 0.6 })],
  'tommy-gun': [F('M4 12h18v5H4z'), F('M22 13h6v2h-6z'), F('M8 17h4l-1 7H7z', 0.8), D(16, 20, 3.5, 0.7)],
  'mountain-mover': [F('M3 26l8-13 5 7 4-5 9 11z', 0.35), S('M3 26l8-13 5 7 4-5 9 11z'), S('M12 4l2 4M20 4l-2 4M16 3v4', { w: 1.6 })],
  'scatter-shot': [S('M16 26V14M16 26l-9-9M16 26l9-9M16 26l-5-12M16 26l5-12', { w: 1.4, a: 0.5 }), D(16, 10, 2.4), D(6, 15, 2.2), D(26, 15, 2.2), D(10, 11, 2), D(22, 11, 2)],
  cruiser: [R(18, 17, 7, 2.4), S('M18 10v14M11 17h14', { w: 1.4, a: 0.6 }), S('M3 14h5M2 18h6M4 22h4', { w: 1.6, a: 0.6 }), S('M4 27h24', { a: 0.45 })],
}

function effectGlyph(e: Effect, v: number): ReactNode[] {
  switch (e.op) {
    case 'blast':
      if (e.r >= 60) return [burst(16, 16, 13, 9 + (v % 4), 0.35), burst(16, 16, 8, 7)]
      if (e.d === 0) return [S('M4 14c4 0 5 12 12 12s8-12 12-12', { w: 2.4 }), D(10, 8, 1.8), D(17, 6, 2), D(23, 9, 1.6)]
      return [burst(16, 16, 10 + (v % 3), 6 + (v % 5)), <circle key="c" cx="16" cy="16" r="3" fill="rgba(10,14,24,.45)" />]
    case 'chain':
      return [S('M7 23L14 15 20 21 26 10', { w: 1.3, a: 0.5 }), burst(7, 23, 4.5), burst(14, 15, 5.5), burst(20, 21, 4), burst(26, 10, 4.5)]
    case 'burst':
    case 'pellets':
      return [burst(16, 16, 6, 8), ...[0, 1, 2, 3, 4, 5].map((i) => D(+(16 + Math.cos(i + v) * 11).toFixed(1), +(16 + Math.sin(i + v) * 11).toFixed(1), 1.9, 0.85))]
    case 'flow':
      if (e.kind === 'fire' || e.kind === 'lava') return [F('M16 3c2 6 9 9 9 16a9 9 0 0 1-18 0c0-4 2-6 4-8 0 3 1 4 3 5 1-4 1-8 2-13z'), <path key="i" d="M16 17c1 3 4 4 4 7a4 4 0 0 1-8 0c0-2 2-3 4-7z" fill="rgba(10,14,24,.5)" />]
      return [F('M16 4c4 6 8 10 8 15a8 8 0 0 1-16 0c0-5 4-9 8-15z'), <path key="h" d="M12 19a4 4 0 0 0 3 4" fill="none" stroke="rgba(10,14,24,.5)" strokeWidth="1.6" />]
    case 'build':
      if (e.shape === 'wall' || e.shape === 'walls' || e.shape === 'tower' || e.shape === 'box') return [F('M11 6h10v20H11z', 0.85), S('M11 13h10M11 20h10', { w: 1, a: 0.3 }), ground]
      if (e.shape === 'dome' || e.shape === 'ring') return [S('M5 25a11 11 0 0 1 22 0', { w: 3 }), ground]
      if (e.shape === 'forest' || e.shape === 'lollipop') return [S('M16 27V15', { w: 3 }), D(16, 11, 8)]
      if (e.shape === 'spike' || e.shape === 'cone') return [F('M4 27l6-14 4 8 4-15 4 12 3-6 3 15z')]
      if (e.shape === 'float') return [F('M5 8h8v7H5z'), F('M17 5h9v7h-9z'), F('M11 17h8v6h-8z', 0.8), ground]
      return [F('M3 26c4-12 8-16 13-16s9 4 13 16z'), S('M8 20l3-4', { w: 1.3, a: 0.4 })]
    case 'cut':
      if (e.shape === 'tube' || e.shape === 'cone') return [S('M4 16h18', { w: 6, a: 0.35 }), F('M20 9l8 7-8 7z')]
      if (e.shape === 'spiral') return [S('M16 16a2 2 0 0 1 4 0 4 4 0 0 1-8 0 7 7 0 0 1 14 0 10 10 0 0 1-20 0', { w: 2 })]
      return [S('M3 10h7v16h12V10h7', { w: 2.2 }), S('M16 4v12M12 12l4 4 4-4', { w: 1.8, a: 0.7 })]
    case 'zap':
      return e.style === 'laser'
        ? [D(8, 24, 3.5), S('M8 24L25 7', { w: 2.4 }), burst(25, 7, 4.5, 6)]
        : [F('M18 3L8 18h7l-2 11 11-16h-7z')]
    case 'beam':
      return [F('M3 13h7v6H3z'), S('M10 16h18', { w: 2 + Math.min(3, e.r / 4) }), S('M12 11h12M12 21h12', { w: 1.1, a: 0.45 })]
    case 'shove':
      return [S('M5 16h18', { w: 3 }), F('M20 8l9 8-9 8z'), S('M5 9v14', { w: 2, a: 0.6 })]
    case 'pull':
      return [D(16, 16, 4), S('M16 3v6M16 23v6M3 16h6M23 16h6', { w: 2 }), R(16, 16, 9, 1.2)]
    case 'cloud':
      return [F('M8 24a6 6 0 0 1 0-12 8 8 0 0 1 15-2 6 6 0 0 1 2 14z', 0.9)]
    case 'turret':
      return [F('M8 26h16l-3-8h-10z'), D(16, 16, 5), S('M16 16l9-8', { w: 3 }), D(27, 6, 2)]
    case 'swarm':
      return [0, 1, 2, 3, 4, 5, 6].map((i) => D(+(16 + Math.cos(i * 2.4 + v) * (4 + i)).toFixed(1), +(16 + Math.sin(i * 2.4 + v) * (4 + i)).toFixed(1), 2.4 - (i % 2) * 0.6))
    case 'strike':
      if (e.kind === 'lightning') return [F('M6 10a5 5 0 0 1 5-6 7 7 0 0 1 12 1 4 4 0 0 1 3 5z', 0.6), F('M17 10l-6 10h5l-2 9 8-12h-5z')]
      return [shell(16, 15, 90, 1.2), S('M11 3v6M21 3v6M16 2v4', { w: 1.4, a: 0.6 }), burst(16, 27, 5, 6, 0.6)]
    case 'orbit':
      return [R(16, 16, 10, 1.3), D(26, 16, 3), D(11, 7.3, 3), D(11, 24.7, 3), D(16, 16, 2.5)]
    case 'rays':
      return [S('M16 3v26M3 16h26M7 7l18 18M25 7L7 25', { w: 1.6 }), D(16, 16, 3.5)]
    case 'jump':
    case 'leap':
      return [S('M5 25C8 8 22 6 26 20', { w: 2.4 }), F('M21 19l6 7 2-9z'), ground]
    case 'dash':
      return [S('M3 11h9M2 16h10M3 21h9', { w: 2, a: 0.6 }), F('M14 9h8l7 7-7 7h-8z')]
    case 'lift':
      return [F('M12 14h8v13h-8z', 0.5), S('M16 10V3M12 7l4-4 4 4')]
    case 'sink':
      return [S('M3 10h26', { a: 0.5 }), S('M16 8v16M11 19l5 5 5-5', { w: 2.6 })]
    case 'stick':
      return [F('M4 22c0-6 6-8 12-8s12 2 12 8v4H4z', 0.9), D(11, 9, 2.5), D(21, 7, 2)]
    case 'roar':
      return [S('M3 20l5-8 4 10 5-14 4 12 4-6 4 6', { w: 2.4 })]
    case 'field':
      if (e.mode === 'wave') return [S('M3 20c5 0 5-8 10-8s5 8 10 8 4-5 6-5', { w: 2.6 }), S('M3 26c5 0 5-4 10-4s5 4 10 4 4-3 6-3', { w: 1.6, a: 0.6 })]
      if (e.mode === 'grind') return [burst(16, 16, 12, 12), <circle key="g" cx="16" cy="16" r="4" fill="rgba(10,14,24,.6)" />]
      return [S('M6 6h20M8 12h16M11 18h11M14 24h5M16 29h1', { w: 2.4 })]
    case 'trace':
      return [S('M4 26Q12 8 27 7M4 26Q14 14 28 15M4 26q12-4 24-3', { w: 1.6, dash: '1.5 3' }), D(27, 7, 2), D(28, 15, 2), D(28, 23, 2)]
    case 'chaos':
      return [S('M11 11a5 5 0 1 1 7 4.5c-1.5.7-2 1.5-2 3.5', { w: 2.8 }), D(16, 25, 2)]
    case 'hammer':
      return [F('M7 5h18v8H7z'), S('M16 13v12', { w: 3 }), ground]
    case 'exchange':
      return [S('M5 11h20M21 6l5 5-5 5M27 21H7M11 16l-5 5 5 5')]
    case 'tether':
      return [S('M6 6c12 0-2 10 10 10s-2 10 10 10', { w: 2.2 }), D(6, 6, 3), D(26, 26, 3)]
    case 'safe':
      return [burst(16, 18, 10, 8, 0.85), S('M16 3v6', { w: 2.4 })]
    case 'rain':
      return [F('M7 14a5 5 0 0 1 2-9 7 7 0 0 1 13 1 4 4 0 0 1 3 8z'), S('M9 18l-1 5M14 18l-1 7M19 18l-1 5M24 18l-1 7', { w: 1.8 })]
    case 'lucky':
      return [D(16, 16, 11, 0.9), <path key="l" d="M16 9v14M12 12h8M12 20h8" stroke="rgba(10,14,24,.5)" strokeWidth="1.6" />]
    case 'onHit':
    case 'my':
    case 'foe':
    case 'repeat':
      return effectGlyph(e.fx.find((x) => x.op !== 'wait') ?? e.fx[0], v)
    case 'wait':
      return [R(16, 16, 10), S('M16 10v6l4 3')]
    default: {
      const never: never = e
      return never
    }
  }
}

function shapeGlyph(sh: Shape): ReactNode[] | null {
  switch (sh) {
    case 'saucer':
      return [<ellipse key="s" cx="16" cy="17" rx="13" ry="5" fill="currentColor" />, F('M9 15a7 7 0 0 1 14 0z', 0.6), S('M12 24l-2 4M20 24l2 4', { w: 1.6, a: 0.6 })]
    case 'barrel':
      return [<rect key="b" x="9" y="5" width="14" height="22" rx="3" fill="currentColor" />, <path key="k" d="M9 11h14M9 21h14" stroke="rgba(10,14,24,.5)" strokeWidth="1.6" />]
    case 'hammer':
      return [F('M7 5h18v8H7z'), S('M16 13v14', { w: 3 })]
    case 'coin':
      return [D(16, 16, 11), <circle key="c" cx="16" cy="16" r="7" fill="none" stroke="rgba(10,14,24,.45)" strokeWidth="1.5" />]
    case 'saw':
      return [burst(16, 16, 13, 12), <circle key="g" cx="16" cy="16" r="4" fill="rgba(10,14,24,.6)" />]
    case 'crystal':
      return [F('M16 3l7 9-3 17h-8L9 12z', 0.9), <path key="c" d="M16 3v26M9 12h14" stroke="rgba(10,14,24,.4)" strokeWidth="1.2" />]
    case 'clover':
      return [D(12, 11, 5), D(20, 11, 5), D(12, 19, 5), D(20, 19, 5), S('M16 16l4 12', { w: 1.8 })]
    case 'ghost':
      return [F('M7 28V14a9 9 0 0 1 18 0v14l-3-3-3 3-3-3-3 3-3-3z'), <g key="e" fill="rgba(10,14,24,.6)"><circle cx="12.5" cy="14" r="1.8" /><circle cx="19.5" cy="14" r="1.8" /></g>]
    case 'anvil':
      return [F('M4 8h22c0 4-3 6-7 6l-1 5 4 3v3H10v-3l4-3-1-5C8 14 5 12 4 8z')]
    case 'feather':
      return [F('M26 4C12 5 7 15 8 24c9 0 17-7 18-20z'), S('M5 28L20 11', { w: 1.6 })]
    case 'bubble':
      return [R(14, 17, 9), R(25, 7, 3, 1.5), S('M9 14a6 6 0 0 1 4-3', { w: 1.5, a: 0.7 })]
    case 'cube':
      return [F('M16 4l11 6v12l-11 6-11-6V10z', 0.85), <path key="c" d="M5 10l11 6 11-6M16 16v12" fill="none" stroke="rgba(10,14,24,.5)" strokeWidth="1.4" />]
    case 'star':
      return [burst(16, 16, 13, 5)]
    case 'blade':
      return [F('M4 26C6 12 14 5 28 5c-10 3-14 10-14 21z')]
    case 'spike':
      return [F('M16 3l3 20-3 6-3-6z'), F('M10 24h12v2H10z')]
    case 'ring':
      return [R(16, 16, 10, 4)]
    case 'rock':
      return [F('M6 20l4-10 9-3 8 8-2 9-10 3z', 0.9), <path key="r" d="M10 10l6 8 11-3M16 18l-1 9" fill="none" stroke="rgba(10,14,24,.4)" strokeWidth="1.3" />]
    case 'turret':
      return [F('M8 26h16l-3-8h-10z'), D(16, 16, 5), S('M16 16l9-8', { w: 3 })]
    default:
      return null
  }
}

function flightMark(sp: Spec): ReactNode {
  const f = sp.flight
  if (f.dig !== 'none' || f.pierce || f.ghost) return <path key="m" d="M2 29l4-4h8" fill="none" stroke="currentColor" strokeWidth="1.6" opacity=".55" />
  if (f.bounce) return <path key="m" d="M2 28q3-7 6 0 2-4 4 0" fill="none" stroke="currentColor" strokeWidth="1.5" opacity=".55" />
  if (f.n > 1) return <g key="m">{[0, 1, 2].slice(0, Math.min(3, f.n)).map((i) => <circle key={i} cx={4 + i * 3.6} cy="29" r="1.3" fill="currentColor" opacity=".7" />)}</g>
  if (f.home) return <path key="m" d="M3 28a6 6 0 0 1 6-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="1.5 2" opacity=".6" />
  return null
}

const cache = new Map<string, ReactNode>()
function packGlyph(id: string, sp: Spec): ReactNode {
  const hit = cache.get(id)
  if (hit) return hit
  let v = 0
  for (let i = 0; i < id.length; i++) v = (v * 31 + id.charCodeAt(i)) >>> 0
  const f = sp.flight
  const main = sp.effects.find((e) => e.op !== 'wait') ?? sp.effects[0]
  let body: ReactNode[]
  const shaped = shapeGlyph(f.shape)
  if (f.dig !== 'none' && (!main || main.op === 'blast' || main.op === 'chain')) body = [S('M4 10h24', { a: 0.5 }), S('M7 10c2 14 12 14 18 6', { w: 3.6 }), D(25, 15, 3.4)]
  else if (f.roll !== 'none' && (!main || main.op === 'blast')) body = [R(18, 17, 7, 2.4), D(18, 17, 2.5), S('M3 14h5M2 19h6', { w: 1.6, a: 0.6 }), ground]
  else if ((f.look === 'missile') && (!main || main.op === 'blast' || main.op === 'chain')) body = [shell(18, 14, -35 + (v % 30), 1.5), S('M4 26l6-6M7 29l5-5', { w: 1.5, a: 0.55 })]
  else if (f.kind === 'line' && f.look === 'bullet' && (!main || main.op === 'blast')) body = [R(16, 16, 10, 1.8), S('M16 3v8M16 21v8M3 16h8M21 16h8', { w: 1.8 }), D(16, 16, 2)]
  else if (shaped && (v % 3 !== 0 || !main || main.op === 'blast')) body = shaped
  else if (main) body = effectGlyph(main, v % 7)
  else body = [burst(16, 16, 10)]
  const node = [body, flightMark(sp)]
  cache.set(id, node)
  return node
}

export function WeaponGlyph({ id, size = 24 }: { id: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[id] ?? (weapon(id).spec ? packGlyph(id, weapon(id).spec!) : burst(16, 16, 10))}
    </svg>
  )
}

export function WeaponIcon({ id, size = 40 }: { id: string; size?: number }) {
  const color = iconColor(id)
  return (
    <span className="wicon" style={{ width: size, height: size, color, ['--c' as string]: color }}>
      <WeaponGlyph id={id} size={Math.round(size * 0.68)} />
    </span>
  )
}
