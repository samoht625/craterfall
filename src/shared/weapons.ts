import { EXPANSION, PACKS } from './arsenal'
import type { Spec } from './arsenal/spec'

export type Category = 'Explosive' | 'Spread' | 'Homing' | 'Burrowing' | 'Terrain' | 'Precision' | 'Energy' | 'Elemental' | 'Utility'

export { PACKS }

export type WeaponKind =
  | 'shell'
  | 'spread'
  | 'jackhammer'
  | 'heatseeker'
  | 'tracer'
  | 'piledriver'
  | 'dirtmover'
  | 'crazyivan'
  | 'spider'
  | 'sniper'
  | 'magicwall'
  | 'dirtslinger'
  | 'zapper'
  | 'napalm'
  | 'hail'
  | 'groundhog'
  | 'worm'
  | 'homingworm'
  | 'skipper'
  | 'chain'
  | 'pineapple'
  | 'firecracker'
  | 'homingmissile'
  | 'dirtball'
  | 'tommygun'
  | 'mountainmover'
  | 'scatter'
  | 'cruiser'
  | 'pack'

export interface WeaponDef {
  id: string
  name: string
  kind: WeaponKind
  desc: string
  /** Blast radius of the main explosion. */
  radius: number
  /** Max points of one explosion at its center. */
  damage: number
  color: string
  /** Number of projectiles or repeats. */
  count: number
  /** Rough value used by the CPU when drafting. */
  value: number
  utility?: 'clear' | 'dirt' | 'aim' | 'move'
  pack: string
  cat?: Category
  spec?: Spec
  /** Behavior reconstructed from partial documentation. */
  approx?: boolean
}

const w = (
  id: string,
  name: string,
  kind: WeaponKind,
  desc: string,
  radius: number,
  damage: number,
  color: string,
  value: number,
  count = 1,
  utility?: WeaponDef['utility'],
): WeaponDef => ({ id, name, kind, desc, radius, damage, color, value, count, utility, pack: 'original' })

export const ORIGINAL_WEAPONS: readonly WeaponDef[] = [
  w('single-shot', 'Single Shot', 'shell', 'Balanced shell with a medium blast and solid points.', 32, 50, '#fbbf24', 7),
  w('big-shot', 'Big Shot', 'shell', 'Huge blast radius with a lower point cap.', 60, 30, '#f97316', 6),
  w('3-shot', '3 Shot', 'spread', 'Fires three shells in a tight spread.', 24, 26, '#facc15', 8, 3),
  w('5-shot', '5 Shot', 'spread', 'Five shells in a wide spread with smaller blasts.', 17, 17, '#fde047', 7, 5),
  w('jackhammer', 'Jackhammer', 'jackhammer', 'Bounces straight up and explodes five times on one spot.', 24, 16, '#94a3b8', 7, 5),
  w('heatseeker', 'Heatseeker', 'heatseeker', 'Curves toward the enemy tank when it flies nearby.', 28, 40, '#ef4444', 9),
  w('tracer', 'Tracer', 'tracer', 'Five harmless tracers that mark angle adjustments.', 0, 0, '#22d3ee', 3, 5, 'aim'),
  w('pile-driver', 'Pile Driver', 'piledriver', 'Drills a deep vertical shaft to sink a tank.', 18, 5, '#a8a29e', 4, 7),
  w('dirt-mover', 'Dirt Mover', 'dirtmover', 'Clears a cone of dirt along your aim. Safe for digging out.', 0, 0, '#d6a46b', 5, 1, 'clear'),
  w('crazy-ivan', 'Crazy Ivan', 'crazyivan', 'Splits into chaotic explosions near a tank.', 20, 12, '#e879f9', 7, 6),
  w('spider', 'Spider', 'spider', 'Bursts into a web and sprays the closest tank.', 12, 9, '#e2e8f0', 7, 8),
  w('sniper-rifle', 'Sniper Rifle', 'sniper', 'Direct hit only: 100 points and heavy knockback.', 0, 100, '#f8fafc', 6),
  w('magic-wall', 'Magic Wall', 'magicwall', 'Grows a tall dirt wall where it lands.', 0, 0, '#a78bfa', 3, 1, 'dirt'),
  w('dirt-slinger', 'Dirt Slinger', 'dirtslinger', 'Splashes a V of dirt to bury or block tanks.', 0, 0, '#b45309', 4, 1, 'dirt'),
  w('zapper', 'Zapper', 'zapper', 'Zaps a nearby tank with an electric beam as it passes.', 18, 45, '#60a5fa', 8),
  w('napalm', 'Napalm', 'napalm', 'Fiery liquid that flows downhill and burns tanks.', 10, 3, '#fb923c', 8, 18),
  w('hail-storm', 'Hail Storm', 'hail', 'Dozens of bouncing ice pellets roll across the ground.', 5, 2, '#bae6fd', 6, 36),
  w('ground-hog', 'Ground Hog', 'groundhog', 'Tunnels straight through dirt and explodes on exit.', 30, 45, '#a16207', 6),
  w('worm', 'Worm', 'worm', 'Burrows in and curves back up to the surface.', 30, 45, '#f472b6', 6),
  w('homing-worm', 'Homing Worm', 'homingworm', 'Digs beneath the enemy and rises straight into it.', 26, 35, '#c084fc', 9),
  w('skipper', 'Skipper', 'skipper', 'Skips across the terrain several times, then explodes.', 28, 40, '#34d399', 5, 4),
  w('chain-reaction', 'Chain Reaction', 'chain', 'A cascading cluster of explosions around the impact.', 18, 12, '#f43f5e', 8, 9),
  w('pineapple', 'Pineapple', 'pineapple', 'Bursts near a tank into many tiny, hard-hitting blasts.', 9, 10, '#a3e635', 8, 14),
  w('firecracker', 'Firecracker', 'firecracker', 'Explosions march left and right along the ground.', 14, 10, '#fb7185', 7, 8),
  w('homing-missile', 'Homing Missile', 'homingmissile', 'Drops straight down when it passes over a tank.', 28, 40, '#f87171', 8),
  w('dirtball', 'Dirtball', 'dirtball', 'Leaves a solid ball of dirt where it lands.', 42, 0, '#92400e', 4, 1, 'dirt'),
  w('tommy-gun', 'Tommy Gun', 'tommygun', 'Rapid stream of tiny bullets. Safe up close.', 6, 5, '#fcd34d', 6, 16),
  w('mountain-mover', 'Mountain Mover', 'mountainmover', 'Massive dirt-clearing blast that deals no damage.', 110, 0, '#d97706', 4, 1, 'clear'),
  w('scatter-shot', 'Scatter Shot', 'scatter', 'Splits into five upward sub-shells on impact.', 18, 16, '#2dd4bf', 7, 5),
  w('cruiser', 'Cruiser', 'cruiser', 'Rolls along the terrain for a few seconds, then blows.', 30, 45, '#818cf8', 6),
]

export const WEAPONS: readonly WeaponDef[] = [...ORIGINAL_WEAPONS, ...EXPANSION]

const BY_PACK = new Map<string, WeaponDef[]>()
for (const d of WEAPONS) {
  const l = BY_PACK.get(d.pack) ?? []
  l.push(d)
  BY_PACK.set(d.pack, l)
}
export const packWeapons = (pack: string) => BY_PACK.get(pack) ?? []
export const isPack = (id: unknown): id is string => typeof id === 'string' && BY_PACK.has(id)

/** Weapons available from the chosen packs, falling back to the full arsenal. */
export function arsenal(packs?: readonly string[]): readonly WeaponDef[] {
  if (!packs?.length) return WEAPONS
  const set = new Set(packs)
  const out = WEAPONS.filter((d) => set.has(d.pack))
  return out.length ? out : WEAPONS
}

const BY_ID = new Map(WEAPONS.map((d) => [d.id, d]))

export function weapon(id: string): WeaponDef {
  const d = BY_ID.get(id)
  if (!d) throw new Error(`Unknown weapon ${id}`)
  return d
}

export function isWeapon(id: unknown): id is string {
  return typeof id === 'string' && BY_ID.has(id)
}
