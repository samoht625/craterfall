import { weapon, type WeaponKind } from '../shared/weapons'

export type Category = 'Explosive' | 'Spread' | 'Homing' | 'Burrowing' | 'Terrain' | 'Precision'

export const CATEGORIES: Record<Category, string> = {
  Explosive: '#ff8a4c',
  Spread: '#f5c451',
  Homing: '#ff5f7e',
  Burrowing: '#c08cff',
  Terrain: '#7fd18b',
  Precision: '#5cc8ff',
}

export function categoryOfKind(kind: WeaponKind): Category {
  switch (kind) {
    case 'shell':
    case 'jackhammer':
    case 'napalm':
    case 'skipper':
    case 'cruiser':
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

export const category = (id: string) => categoryOfKind(weapon(id).kind)
export const categoryColor = (id: string) => CATEGORIES[category(id)]
