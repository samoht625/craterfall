import type { ReactNode } from 'react'
import { weapon } from '../shared/weapons'

const dot = (x: number, y: number, r = 2.5) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="currentColor" />
const line = (d: string, w = 2.2) => <path key={d} d={d} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
const fill = (d: string) => <path key={d} d={d} fill="currentColor" />
const burst = (x: number, y: number, r: number) => {
  const pts: string[] = []
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    const rr = i % 2 ? r * 0.5 : r
    pts.push(`${(x + Math.cos(a) * rr).toFixed(1)},${(y + Math.sin(a) * rr).toFixed(1)}`)
  }
  return <polygon key={`b${x}${y}`} points={pts.join(' ')} fill="currentColor" />
}

const ICONS: Record<string, ReactNode> = {
  'single-shot': [line('M4 20 Q10 6 17 9'), dot(18, 11, 3.5)],
  'big-shot': burst(12, 12, 10),
  '3-shot': [dot(6, 16), dot(12, 9), dot(18, 16)],
  '5-shot': [dot(4, 15, 2), dot(8, 10, 2), dot(12, 7, 2), dot(16, 10, 2), dot(20, 15, 2)],
  jackhammer: [line('M12 3v10M8 7l4-4 4 4'), line('M5 19h14M8 16h8')],
  heatseeker: [line('M3 18 Q12 18 14 10 T19 6'), dot(19, 6, 3)],
  tracer: [line('M4 20 L20 6M4 20 L20 12M4 20 L18 18', 1.6), dot(20, 6, 1.8)],
  'pile-driver': [line('M12 3v12M8 11l4 4 4-4'), line('M7 21v-4M17 21v-4')],
  'dirt-mover': [fill('M3 12 L21 4 L21 20 Z')],
  'crazy-ivan': [line('M4 6l5 4-2 5 6-2 2 6 5-5'), burst(17, 6, 4)],
  spider: [line('M12 2v20M2 12h20M5 5l14 14M19 5L5 19', 1.3), <circle key="c" cx="12" cy="12" r="5" fill="none" stroke="currentColor" strokeWidth="1.5" />],
  'sniper-rifle': [<circle key="c" cx="12" cy="12" r="7" fill="none" stroke="currentColor" strokeWidth="2" />, line('M12 2v6M12 16v6M2 12h6M16 12h6')],
  'magic-wall': [fill('M9 3h6v18H9z'), line('M4 21h16')],
  'dirt-slinger': line('M3 6 L12 19 L21 6', 4),
  zapper: fill('M13 2 L5 14 H11 L10 22 L19 9 H13 Z'),
  napalm: fill('M12 2 C16 8 19 10 19 15 A7 7 0 0 1 5 15 C5 11 8 10 9 6 C10 9 11 10 12 10 C12 7 11 5 12 2Z'),
  'hail-storm': [dot(6, 6, 2), dot(13, 4, 2), dot(19, 8, 2), dot(9, 12, 2), dot(16, 14, 2), dot(5, 18, 2), dot(12, 20, 2), dot(19, 20, 2)],
  'ground-hog': [line('M2 8h20', 1.5), line('M4 5 L20 19', 3), dot(20, 19, 2.5)],
  worm: line('M4 5 C6 22 18 22 20 6', 3.5),
  'homing-worm': [line('M4 5 C4 20 16 20 17 12 V5', 3), fill('M13 7 L17 2 L21 7Z')],
  skipper: [line('M2 18 Q5 8 9 18 Q12 11 15 18 Q17 14 20 18'), dot(20, 18, 2.5)],
  'chain-reaction': [burst(7, 15, 5), burst(14, 9, 4), burst(19, 16, 3.5)],
  pineapple: [<ellipse key="e" cx="12" cy="14" rx="6" ry="7" fill="currentColor" />, line('M12 7 L8 2M12 7V1M12 7l4-5')],
  firecracker: [burst(4, 15, 3), burst(12, 12, 4), burst(20, 15, 3)],
  'homing-missile': [line('M3 8 H15 V18'), fill('M11 16 L15 22 L19 16Z')],
  dirtball: dot(12, 12, 9),
  'tommy-gun': [line('M3 7h8M8 12h10M5 17h9', 2.4), dot(20, 7, 1.5), dot(18, 17, 1.5)],
  'mountain-mover': [fill('M2 21 L9 9 L12 13 L15 9 L22 21Z'), line('M8 4l8 4M16 4l-8 4', 1.8)],
  'scatter-shot': [line('M12 20 L4 7M12 20 L8 4M12 20V3M12 20l4-16M12 20l8-13', 1.6), dot(12, 20, 2.5)],
  cruiser: [<circle key="c" cx="14" cy="13" r="6" fill="none" stroke="currentColor" strokeWidth="2.5" />, line('M2 10h4M2 14h3M2 21h20', 1.8)],
}

export function WeaponIcon({ id, size = 28 }: { id: string; size?: number }) {
  const w = weapon(id)
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-lg"
      style={{ width: size + 10, height: size + 10, color: w.color, background: `color-mix(in srgb, ${w.color} 16%, #0f172a)` }}
    >
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        {ICONS[id]}
      </svg>
    </span>
  )
}
