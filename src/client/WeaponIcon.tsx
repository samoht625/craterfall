import { memo } from 'react'
import { WEAPONS, weapon } from '../shared/weapons'
import { CLASSIC_ART, TILES } from './weaponart/classic'
import { drawPlan, history, planIcon, type Plan } from './weaponart/compose'
import { C, Pen } from './weaponart/draw'
import { boom } from './weaponart/subjects'

let plans: Map<string, Plan> | null = null

/** Plans every expansion icon in roster order so neighbours get distinct colours. */
function planOf(id: string) {
  if (!plans) {
    plans = new Map()
    const hist = history()
    for (const d of WEAPONS) if (d.spec && !CLASSIC_ART[d.id]) plans.set(d.id, planIcon(d, d.spec, hist))
  }
  return plans.get(id)
}

export function weaponSvg(id: string) {
  weapon(id)
  const p = new Pen()
  const art = CLASSIC_ART[id]
  if (art) {
    art.draw(p)
    return p.done(TILES[art.tile])
  }
  const plan = planOf(id)
  if (plan) {
    drawPlan(p, plan)
    return p.done(TILES[plan.tile])
  }
  p.at(32, 32, (q) => boom(q, C.orange, C.gold))
  return p.done(TILES.sky)
}

const urls = new Map<string, string>()
function urlOf(id: string) {
  let u = urls.get(id)
  if (!u) {
    u = URL.createObjectURL(new Blob([weaponSvg(id)], { type: 'image/svg+xml' }))
    urls.set(id, u)
  }
  return u
}

/** An illustrated weapon tile, drawn once as vector art and reused everywhere. */
export const WeaponIcon = memo(function WeaponIcon({ id, size = 40 }: { id: string; size?: number }) {
  return <img className="wicon" src={urlOf(id)} width={size} height={size} style={{ width: size, height: size }} alt="" aria-hidden draggable={false} />
})
