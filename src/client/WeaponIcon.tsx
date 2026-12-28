import type { ReactNode } from 'react'
import { categoryColor } from './armory'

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

export function WeaponGlyph({ id, size = 24 }: { id: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[id] ?? burst(16, 16, 10)}
    </svg>
  )
}

export function WeaponIcon({ id, size = 40 }: { id: string; size?: number }) {
  const color = categoryColor(id)
  return (
    <span className="wicon" style={{ width: size, height: size, color, ['--c' as string]: color }}>
      <WeaponGlyph id={id} size={Math.round(size * 0.68)} />
    </span>
  )
}
