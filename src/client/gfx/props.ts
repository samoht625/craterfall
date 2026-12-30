import type { Rng } from '../../shared/math'
import { glowplant, mushroom, tendril } from './art-alien'
import { penguin } from './art-fauna'
import { REDWOOD, agave, bush, cactus, cherry, cypress, fern, flowers, maple, oak, palm, pine, redwood } from './art-flora'
import { Scene } from './art-scene'
import { arch, charred, coral, crystal, lantern, obsidian, pillar, rock, shard, urn, vent } from './art-stone'
import { canvas, type Biome, type PropKind } from './biome'

export const PROP_W = 64
export const PROP_H = 80
/** Sprite pixels per world unit. */
export const PROP_RES = 3.5

/** Props that stay rigid in the wind. */
const RIGID = new Set<PropKind>(['rock', 'cactus', 'agave', 'crystal', 'shard', 'obsidian', 'vent', 'charred', 'coral', 'lantern', 'pillar', 'arch', 'urn', 'mushroom', 'penguin', 'redwood'])
export const isRigid = (k: PropKind) => RIGID.has(k)

/** A scenery sprite that stands on the terrain line, centred, two units above its bottom edge. Most are PROP_W by PROP_H. */
export function propSprite(b: Biome, kind: PropKind, L: number, rng: Rng): HTMLCanvasElement {
  const S = PROP_RES
  const w = kind === 'redwood' ? REDWOOD.w : PROP_W
  const h = kind === 'redwood' ? REDWOOD.h : PROP_H
  const [cv, g] = canvas(w * S, h * S)
  const sc = new Scene(b, L, Math.floor(rng.next() * 4294967296), w, h, S)
  const r = sc.r
  /** Silhouette light for plants; self-lit props skip it. */
  const foliage = () => {
    r.groundAO(5, 0.3)
    r.edgeLight(0.6, b.moon ? 0.4 : 0.28, 0.2)
  }
  switch (kind) {
    case 'pine':
    case 'snowpine':
      pine(sc, kind === 'snowpine')
      foliage()
      break
    case 'oak':
      oak(sc)
      foliage()
      break
    case 'cherry':
      cherry(sc)
      foliage()
      break
    case 'maple':
      maple(sc)
      foliage()
      break
    case 'bush':
      bush(sc)
      r.edgeLight(0.6, 0.3, 0.2)
      break
    case 'flowers':
      flowers(sc)
      break
    case 'rock':
      rock(sc)
      r.edgeLight(0.5, 0.3, 0.2)
      break
    case 'cactus':
      cactus(sc)
      break
    case 'agave':
      agave(sc)
      r.edgeLight(0.5, 0.3)
      break
    case 'crystal':
      crystal(sc)
      break
    case 'shard':
      shard(sc)
      break
    case 'obsidian':
      obsidian(sc)
      break
    case 'vent':
      vent(sc)
      break
    case 'charred':
      charred(sc)
      break
    case 'palm':
      palm(sc)
      foliage()
      break
    case 'fern':
      fern(sc)
      r.edgeLight(0.5, 0.25)
      break
    case 'coral':
      coral(sc)
      break
    case 'lantern':
      lantern(sc)
      break
    case 'pillar':
      pillar(sc)
      r.edgeLight(0.5, 0.3)
      break
    case 'arch':
      arch(sc)
      r.edgeLight(0.5, 0.3)
      break
    case 'urn':
      urn(sc)
      break
    case 'glowplant':
      glowplant(sc)
      break
    case 'mushroom':
      mushroom(sc)
      break
    case 'tendril':
      tendril(sc)
      break
    case 'penguin':
      penguin(sc)
      r.edgeLight(0.5, 0.3)
      break
    case 'redwood':
      redwood(sc)
      foliage()
      break
    case 'cypress':
      cypress(sc)
      foliage()
      break
    default: {
      const never: never = kind
      return never
    }
  }
  return r.toCanvas(cv, g)
}
