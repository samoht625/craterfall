import { PACKS, arsenal, weapon, type Category, type WeaponDef, type WeaponKind } from '../shared/weapons'
import { hex, mix } from './gfx/biome'

export type { Category }

export const CATEGORIES: Record<Category, string> = {
  Explosive: '#ff8a4c',
  Spread: '#f5c451',
  Homing: '#ff5f7e',
  Burrowing: '#c08cff',
  Terrain: '#7fd18b',
  Precision: '#5cc8ff',
  Energy: '#22e3c5',
  Elemental: '#f0a3ff',
  Utility: '#c7d27a',
}

export function categoryOfKind(kind: WeaponKind): Category {
  switch (kind) {
    case 'shell':
    case 'jackhammer':
    case 'napalm':
    case 'skipper':
    case 'cruiser':
    case 'pack':
      return 'Explosive'
    case 'spread':
    case 'crazyivan':
    case 'spider':
    case 'hail':
    case 'chain':
    case 'pineapple':
    case 'firecracker':
    case 'scatter':
      return 'Spread'
    case 'heatseeker':
    case 'homingmissile':
    case 'homingworm':
      return 'Homing'
    case 'piledriver':
    case 'groundhog':
    case 'worm':
      return 'Burrowing'
    case 'dirtmover':
    case 'magicwall':
    case 'dirtslinger':
    case 'dirtball':
    case 'mountainmover':
      return 'Terrain'
    case 'tracer':
    case 'sniper':
    case 'zapper':
    case 'tommygun':
      return 'Precision'
    default: {
      const never: never = kind
      return never
    }
  }
}

export const categoryOf = (d: WeaponDef): Category => d.cat ?? categoryOfKind(d.kind)
export const category = (id: string) => categoryOf(weapon(id))

const PACK_BY_ID = new Map(PACKS.map((p) => [p.id, p]))
export const packOf = (id: string) => PACK_BY_ID.get(weapon(id).pack) ?? PACKS[0]

/** Weapons that fire tracers and leave aim hints. */
export const isTracer = (d: WeaponDef) => d.kind === 'tracer' || d.spec?.effects[0]?.op === 'trace'

/** Lowercased search text for the arsenal browser. */
const searchIndex = new Map<string, string>()
export function matches(d: WeaponDef, q: string) {
  if (!q) return true
  let s = searchIndex.get(d.id)
  if (!s) {
    s = `${d.name} ${d.desc} ${categoryOf(d)} ${packOf(d.id).name}`.toLowerCase()
    searchIndex.set(d.id, s)
  }
  return q.toLowerCase().split(/\s+/).every((w) => !w || s.includes(w))
}
export const categoryColor = (id: string) => CATEGORIES[category(id)]

const iconColors = new Map<string, string>()
/** Icon tint: the weapon's own color for expansions, lifted so it reads on dark panels. */
export function iconColor(id: string) {
  let c = iconColors.get(id)
  if (!c) {
    const d = weapon(id)
    c = categoryColor(id)
    if (d.spec) {
      const [r, g, b] = hex(d.color)
      const lum = (r * 0.3 + g * 0.59 + b * 0.11) / 255
      const lifted = lum < 0.6 ? mix(d.color, '#ffffff', (0.6 - lum) * 0.9) : d.color
      c = mix(lifted, c, 0.25)
    }
    iconColors.set(id, c)
  }
  return c
}

export const packsLabel = (packs?: readonly string[]) => {
  if (!packs?.length || packs.length === PACKS.length) return 'All packs'
  const set = new Set(packs)
  const same = (ids: string[]) => ids.length === set.size && ids.every((i) => set.has(i))
  for (const p of PRESETS) if (p.id !== 'all' && same(p.packs)) return p.name
  if (packs.length === 1) return PACK_BY_ID.get(packs[0])?.name ?? '1 pack'
  return `${packs.length} packs`
}

export const PRESETS: { id: string; name: string; packs: string[] }[] = [
  { id: 'all', name: 'All packs', packs: PACKS.map((p) => p.id) },
  { id: 'classic', name: 'PC Classic', packs: PACKS.filter((p) => p.era === 'classic').map((p) => p.id) },
  { id: 'deluxe', name: 'Original + Deluxe', packs: ['original', 'deluxe'] },
  { id: 'original', name: 'Original 30', packs: ['original'] },
]

export const arsenalSize = (packs?: readonly string[]) => arsenal(packs).length
