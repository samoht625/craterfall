import { parsePayload } from '../../shared/arsenal/parse'
import type { Effect, Mat, Spec } from '../../shared/arsenal/spec'
import type { WeaponDef } from '../../shared/weapons'
import { TILES, type TileName } from './classic'
import { C, INK, Pen, polar, type Tone, type ToneName } from './draw'
import { AIMED, SUBJECTS, boom, type SubjectName } from './subjects'

export type Cue = 'spread' | 'count' | 'bounce' | 'homing' | 'down' | 'up' | 'burst' | 'dig' | 'roll' | 'ghost' | 'back' | 'forward' | 'wrap' | 'none'

export interface Plan {
  subject: SubjectName
  a: ToneName
  b: ToneName
  tile: TileName
  cue: Cue
  front: Cue
  count: number
  extra?: SubjectName
  volley?: boolean
  extraTone?: ToneName
  v: number
}

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

function flatten(list: Effect[]): Effect[] {
  const out: Effect[] = []
  for (const e of list) {
    if (e.op === 'wait') continue
    if (e.op === 'repeat' || e.op === 'onHit' || e.op === 'my' || e.op === 'foe') out.push(...flatten(e.fx))
    else out.push(e)
  }
  return out
}

const QUIET = new Set<SubjectName>(['boom', 'sunburst', 'sun', 'fireworks', 'rays', 'flame', 'fireball', 'ice', 'flake', 'drop', 'wave', 'raincloud', 'stormcloud', 'ghost', 'orbit', 'ring', 'meteor', 'comet', 'dozer', 'pit', 'cave', 'shovel', 'tree', 'wall', 'fountain', 'sound', 'quake'])
const MAT_THINGS = new Set<SubjectName>(['mound', 'dirtball', 'rock', 'wall', 'twinWalls', 'pit', 'shovel', 'cave', 'dome', 'drill', 'funnel', 'dozer', 'mountain'])

const MAT: Record<Mat, [ToneName, ToneName]> = {
  dirt: ['dirt', 'green'],
  rubber: ['pink', 'gold'],
  glue: ['goo', 'white'],
  ice: ['ice', 'white'],
  tar: ['tar', 'violet'],
  metal: ['steel', 'blue'],
  leaf: ['green', 'wood'],
  candy: ['pink', 'white'],
}

/** Name cues that pin a subject when the name is unmistakable. */
const NAMED: [RegExp, SubjectName, ToneName?, ToneName?][] = [
  [/cannon ball/, 'ball', 'iron', 'gold'],
  [/bowling|trick shot/, 'ball'],
  [/grenade towers/, 'tower', 'olive', 'gold'],
  [/gravity grenade/, 'vortex'],
  [/chaos grenade/, 'dice', 'pink', 'white'],
  [/grenade/, 'grenade'],
  [/solar flare|sunburn/, 'sun'],
  [/acid rain/, 'raincloud', 'white', 'goo'],
  [/quicksand/, 'sink', 'tan', 'red'],
  [/crazy wall/, 'twinWalls', 'violet', 'gold'],
  [/shock wave/, 'sound', 'blue', 'gold'],
  [/flying wall/, 'shell'],
  [/upheaval/, 'satellite', 'gold', 'orange'],
  [/laser tracer/, 'trace', 'sky', 'pink'],
  [/run 'n' gun|ricochet/, 'gun'],
  [/gamma blaster|x-ray/, 'beam'],
  [/bouncy dirt/, 'spring', 'pink', 'gold'],
  [/bouncy bomb/, 'bomb', 'pink', 'gold'],
  [/flash freeze|frostbite/, 'flake', 'ice', 'white'],
  [/liquid nitrogen/, 'flask', 'ice', 'sky'],
  [/snowdrift/, 'mound', 'white', 'ice'],
  [/spike pit/, 'spikes', 'steel', 'dirt'],
  [/magnet|lodestone|magna/, 'magnet'],
  [/lemon/, 'lemon'],
  [/popcorn/, 'popcorn', 'red', 'white'],
  [/beehive/, 'hive', 'gold', 'iron'],
  [/\bant\b|stinger|flea/, 'bugs'],
  [/firefly|\bbee\b/, 'bee', 'gold'],
  [/badger|ground hog/, 'moles', 'iron', 'white'],
  [/robotic worm/, 'worm', 'steel', 'red'],
  [/worm/, 'worm'],
  [/gravity|graviton|matter blaster/, 'vortex'],
  [/warp gate|portal/, 'portal', 'violet', 'sky'],
  [/tornado|cyclone|whirlwind/, 'tornado'],
  [/volcano|eruption/, 'volcano', 'tar'],
  [/meteor|mass driver/, 'meteor'],
  [/comet/, 'comet', 'ice', 'sky'],
  [/shield|shelter|^bunker$/, 'shield'],
  [/saucer|orbiter/, 'saucer'],
  [/blimp/, 'blimp'],

  [/turret|laser battery|matic/, 'turret'],
  [/battery\b/, 'battery', 'green', 'gold'],
  [/tesla|coil/, 'coil', 'sky', 'gold'],
  [/lightning rod/, 'lightningRod', 'steel', 'gold'],
  [/phantom|shadow/, 'ghost'],
  [/lollipop/, 'lollipop', 'pink', 'white'],
  [/cauldron/, 'cauldron', 'iron', 'goo'],
  [/lock box|safe\b/, 'lock', 'pink', 'gold'],
  [/yo-yo/, 'yoyo', 'red', 'white'],
  [/paddle/, 'paddle', 'red', 'white'],
  [/toaster/, 'toaster', 'steel', 'tan'],
  [/blender/, 'blender', 'orange', 'red'],
  [/mirror ball|disco/, 'disco', 'steel'],
  [/phoenix/, 'phoenix', 'orange', 'gold'],
  [/potato/, 'potato', 'wood'],
  [/pie\b/, 'pie', 'dirt', 'tan'],
  [/rainbow dirt/, 'rainbow'],
  [/slingshot/, 'slingshot', 'wood', 'red'],
  [/pillow/, 'pillow', 'white'],
  [/puzzle/, 'puzzle', 'violet'],
  [/charmed/, 'heart', 'pink'],
  [/frog/, 'frog', 'green', 'lime'],
  [/island/, 'island', 'tan', 'green'],
  [/torpedo/, 'torpedo', 'sky', 'red'],
  [/pipe/, 'pipe', 'steel', 'sky'],
  [/wire|barbed/, 'wire', 'steel', 'red'],
  [/bungee/, 'ball', 'lime', 'gold'],
  [/rope|tether|whip/, 'rope'],
  [/wrecker/, 'wrecker', 'iron', 'steel'],
  [/anvil|sinker/, 'anvil', 'iron', 'steel'],
  [/toy hammer/, 'hammer', 'pink', 'gold'],
  [/hammer|pounder|slammer/, 'hammer'],
  [/bulldozer|excavator|earth mover/, 'dozer'],
  [/roller\b|steamroller/, 'wheel'],
  [/snow cone/, 'cone', 'ice', 'pink'],
  [/lead balloon/, 'balloon', 'steel', 'iron'],
  [/balloon/, 'balloon'],
  [/bubble|fuzz|fizz/, 'bubble'],
  [/barrel|oil slick/, 'barrel'],
  [/flare\b/, 'flare'],
  [/time bomb/, 'clock', 'red', 'gold'],
  [/six shooter/, 'revolver', 'steel', 'gold'],
  [/mystery|chaos|grab bag|wacky/, 'mystery'],
  [/lucky|clover/, 'clover', 'green', 'lime'],
  [/golden bullet/, 'bullet', 'gold', 'gold'],
  [/gold/, 'coins', 'gold', 'iron'],
  [/heat lamp/, 'bulb', 'ember', 'red'],
  [/forest|hedge|beans|bushwhack/, 'tree'],
  [/flower|bloomer/, 'flower'],
  [/funnel/, 'funnel'],
  [/bridge/, 'bridge', 'wood', 'orange'],
  [/cavern|tunnel/, 'cave'],
  [/hover block/, 'hover', 'sky', 'white'],
  [/elevator/, 'tower'],
  [/pedestal|rampart/, 'platform', 'tan', 'dirt'],
  [/claymore|ambush|strip mine/, 'mine'],
  [/space laser|space cannon/, 'satellite'],
  [/spectra|prism|collide/, 'prism', 'ice'],
  [/grid|\bnet\b/, 'grid'],
  [/laser/, 'laser'],
  [/phaser|beam|ray\b/, 'beam'],
  [/ion cannon/, 'beam', 'sky', 'violet'],
  [/bots?\b|robot|explode-a/, 'bot'],
  [/scrambler|sprinkler|sparkatron/, 'drone'],
  [/web\b/, 'web', 'white', 'red'],
  [/topsy|spiral/, 'spiral'],
  [/drill|boring|digger|corkscrew|mineshaft/, 'drill'],
  [/saw|shredder|mower|spinner|flywheel/, 'saw'],
  [/flamethrower|blowtorch/, 'nozzle', 'iron', 'orange'],
  [/fire hose|washer/, 'hose', 'red', 'sky'],
  [/glue gun|paintball gun|bubble gun|glitter gun|stun gun|nail gun|minigun|railgun|zipper|cheap shot/, 'gun'],
  [/bazooka|howitzer|cannon\b/, 'cannon'],
  [/rocket|missile|bombard|barrage|sky strike|crash dive|dive bomb/, 'rocket'],
    [/dynamite|sticks 'n stones/, 'dynamite'],
  [/turn and burn/, 'jetpack', 'orange', 'white'],
  [/napalm|bonfire|wildfire|blaze|hot foot|hot seat|\bchar\b|burn|scorch|fire wall|fire storm|fire in the hole|coal/, 'flame'],
  [/fireball|fire bolt|zinger/, 'fireball', 'red', 'gold'],
  [/lava|melt/, 'glob', 'ember', 'gold'],
  [/snowball|avalanche|snowblower/, 'snowball'],
  [/\bice\b|icicle|frost|freeze|glacier|nitrogen/, 'ice'],
  [/wave|tide|flood|rapid/, 'wave'],
  [/faithful|hot spring|geyser/, 'fountain', 'sky', 'tan'],
  [/aqua|water|puddle/, 'drop', 'sky'],
  [/acid/, 'flask', 'goo'],
  [/goo|glue|slime|putty|foam|sticker/, 'goo'],
  [/plastic|paint|\btar\b|mud|tar ball/, 'glob'],
  [/smoke|dust|chalk|blackout|sand storm/, 'smoke'],
  [/sand/, 'mound', 'tan', 'gold'],
  [/\brain\b|acid rain/, 'raincloud'],
  [/lightning|crackdown/, 'stormcloud', 'steel', 'gold'],
  [/spark storm/, 'flame'],
  [/zap|shock|electric|static|spark|power/, 'bolt'],
  [/solar|sun|nova/, 'sun', 'gold', 'orange'],
  [/dazzl|flash|neon|pulsar/, 'sunburst'],
  [/roman candle/, 'candle', 'red', 'gold'],
  [/popper/, 'popper', 'violet', 'gold'],
  [/streamer|chroma|color|confetti/, 'fireworks'],
  [/star/, 'star'],
  [/orb\b|plasma/, 'orb'],
  [/fission|particle|sonic/, 'ring'],
  [/porc|quill|pin cushion|needle|spike/, 'spike'],
  [/boomerang|skimmer/, 'blade'],
  [/beach ball/, 'beachball', 'red', 'sky'],
  [/bowling|cannon ball/, 'ball'],
  [/bumper/, 'twinWalls', 'pink', 'gold'],
  [/earthquake|roar|fracture/, 'quake', 'dirt', 'red'],
  [/bounce house/, 'box', 'pink', 'gold'],
  [/quantum cube/, 'cube', 'blue', 'ice'],
  [/rock|coal|stones/, 'rock'],
  [/dirt|mud/, 'dirtball'],
  [/wall|blockade/, 'wall'],
  [/jet|boost|retreat|backfire|breakout|blast off/, 'jetpack'],
  [/dash/, 'dash'],
  [/kick|fling|bump|knock/, 'arrow'],
  [/shot\b|buckshot|flak|pothole|backtrack/, 'bullet'],
  [/bomb/, 'dropBomb'],
  [/crater|chasm|trench|pit/, 'pit'],
  [/upheaval|sneak/, 'arrow'],
]

/** Default colour families for subjects whose identity depends on colour. */
const FIXED: Partial<Record<SubjectName, [ToneName[], ToneName[]]>> = {
  flame: [['red', 'orange'], ['gold', 'ember']],
  fireball: [['red', 'orange'], ['gold', 'ember']],
  ice: [['ice', 'sky'], ['white', 'ice']],
  flake: [['ice', 'sky'], ['white']],
  snowball: [['white', 'ice'], ['ice']],
  dirtball: [['dirt'], ['tan', 'wood']],
  shovel: [['red', 'blue'], ['wood']],
  drop: [['sky', 'blue'], ['white']],
  wave: [['sky', 'blue', 'teal'], ['white']],
  fountain: [['sky', 'goo'], ['tan', 'steel']],
  raincloud: [['white', 'steel'], ['sky', 'goo', 'orange', 'ice']],
  stormcloud: [['steel', 'iron', 'white'], ['gold', 'sky', 'pink']],
  bolt: [['gold', 'sky', 'lime', 'pink', 'violet'], ['white']],
  meteor: [['dirt', 'iron', 'tar'], ['orange', 'red', 'gold', 'violet']],
  boom: [['red', 'orange', 'pink', 'violet', 'sky', 'lime'], ['gold', 'white', 'ember', 'ice']],
  bomb: [['iron', 'blue', 'red', 'violet', 'green'], ['gold', 'white', 'red']],
  dropBomb: [['olive', 'iron', 'blue', 'red', 'violet'], ['gold', 'orange', 'white']],
  grenade: [['olive', 'green', 'blue', 'violet'], ['steel', 'gold']],
  mine: [['iron', 'olive', 'blue'], ['red', 'gold', 'lime']],
  nozzle: [['iron', 'red', 'steel'], ['orange', 'red', 'ember']],
  hose: [['red', 'blue', 'steel'], ['sky', 'goo', 'pink']],
  saw: [['steel', 'white'], ['red', 'gold', 'blue', 'orange']],
  drill: [['steel', 'gold', 'sky'], ['orange', 'red', 'blue', 'green']],
  hammer: [['steel', 'iron', 'red', 'blue'], ['wood', 'gold', 'iron']],
  anvil: [['iron', 'steel'], ['steel']],
  coin: [['gold'], ['white']],
  clover: [['green', 'lime'], ['gold', 'wood']],
  goo: [['goo', 'lime', 'violet', 'pink', 'sky'], ['white', 'gold']],
  magnet: [['red', 'blue'], ['steel']],
  gun: [['iron', 'steel', 'blue', 'red'], ['wood', 'gold', 'orange']],
  cannon: [['iron', 'steel', 'blue', 'olive'], ['gold', 'red']],
  tree: [['green', 'lime', 'pink', 'orange'], ['wood']],
  barrel: [['wood', 'red', 'olive', 'blue'], ['iron', 'gold']],
  smoke: [['white', 'steel', 'tar', 'tan', 'lime'], ['white']],
  cloud: [['white', 'steel', 'lime', 'tan'], ['white']],
  dynamite: [['red', 'orange'], ['wood', 'gold']],
  quake: [['dirt', 'tan'], ['red', 'orange']],
  pit: [['dirt', 'tan'], ['green', 'lime', 'gold']],
  cave: [['dirt', 'tan', 'steel'], ['gold', 'white']],
  volcano: [['tar', 'dirt'], ['orange']],
  sun: [['gold', 'white', 'orange'], ['orange', 'red', 'gold', 'pink']],
  lift: [['tan', 'dirt', 'steel'], ['green', 'sky', 'gold']],
  sink: [['tan', 'dirt'], ['red', 'orange', 'blue']],
  tower: [['steel', 'tan', 'dirt'], ['red', 'blue', 'gold']],
  wall: [['dirt', 'steel', 'red', 'tan'], ['white', 'gold']],
  twinWalls: [['dirt', 'steel', 'red', 'tan'], ['white', 'gold']],
  mound: [['dirt', 'tan'], ['green', 'lime', 'gold']],
  star: [['gold', 'orange', 'pink'], ['orange', 'white', 'red']],
  dozer: [['gold', 'orange', 'red'], ['steel', 'iron']],
  flare: [['red', 'orange', 'blue'], ['gold', 'pink', 'ice']],
  satellite: [['steel', 'gold'], ['red', 'sky', 'lime']],
  rock: [['steel', 'dirt', 'tan', 'iron'], ['white']],
  flask: [['goo', 'lime', 'violet', 'pink'], ['wood', 'steel']],
}

const VIVID: ToneName[] = ['red', 'orange', 'gold', 'lime', 'green', 'teal', 'sky', 'blue', 'violet', 'pink']
const PAIR: Record<string, ToneName[]> = {
  red: ['gold', 'white', 'steel'],
  orange: ['gold', 'white', 'blue'],
  gold: ['red', 'orange', 'blue'],
  lime: ['gold', 'white', 'green'],
  green: ['gold', 'lime', 'white'],
  teal: ['white', 'gold', 'blue'],
  sky: ['white', 'gold', 'ice'],
  blue: ['gold', 'white', 'ice'],
  violet: ['gold', 'pink', 'white'],
  pink: ['white', 'gold', 'violet'],
}

/** Tiles that contrast with each subject colour. */
const CONTRAST: Partial<Record<ToneName, TileName[]>> = {
  red: ['sky', 'mint', 'butter', 'aqua', 'lilac'],
  orange: ['sky', 'mint', 'lilac', 'indigo', 'aqua'],
  gold: ['indigo', 'lilac', 'sky', 'rose', 'aqua'],
  lime: ['lilac', 'indigo', 'rose', 'coral'],
  green: ['butter', 'peach', 'rose', 'lilac', 'cream'],
  teal: ['peach', 'rose', 'butter', 'coral'],
  sky: ['peach', 'butter', 'rose', 'coral'],
  blue: ['butter', 'peach', 'lime', 'coral'],
  violet: ['lime', 'butter', 'mint', 'peach'],
  pink: ['mint', 'aqua', 'lime', 'sky'],
  goo: ['lilac', 'indigo', 'rose', 'coral'],
  ember: ['indigo', 'sky', 'aqua', 'lilac'],
  ice: ['indigo', 'lilac', 'coral', 'rose'],
  white: ['indigo', 'coral', 'rose', 'sky', 'lilac'],
  steel: ['coral', 'indigo', 'mint', 'peach', 'rose', 'sky'],
  iron: ['butter', 'lime', 'peach', 'mint', 'rose', 'sky'],
  dirt: ['sky', 'mint', 'lime', 'lilac', 'aqua'],
  tan: ['indigo', 'sky', 'aqua', 'rose', 'mint'],
  wood: ['sky', 'mint', 'lilac', 'aqua'],
  olive: ['steel', 'coral', 'rose', 'sky', 'lilac'],
  tar: ['butter', 'lime', 'peach', 'sky', 'mint'],
}

type Pick = { s: SubjectName[]; a?: ToneName; b?: ToneName }

function effectPick(e: Effect, sp: Spec): Pick {
  switch (e.op) {
    case 'blast':
      if (e.d === 0) return { s: ['pit', 'shovel', 'mountain'] }
      if (!e.carve && e.style) return { s: ['sunburst', 'orb', 'sun'] }
      if (e.style === 'electric' || sp.style === 'electric') return { s: ['orb', 'bolt'] }
      if (sp.style === 'plasma' && !e.carve) return { s: ['orb', 'sunburst'] }
      if (e.r >= 60) return { s: ['boom', 'bomb', 'dropBomb'] }
      return { s: ['shell', 'bomb', 'grenade', 'dynamite', 'boom'] }
    case 'safe':
      return { s: ['boom', 'dropBomb'] }
    case 'chain':
      if (e.pat === 'down' || e.pat === 'column' || e.pat === 'up') return { s: ['dynamite', 'boom', 'chain'] }
      return { s: ['chain', 'boom', 'dynamite'] }
    case 'burst': {
      const sub = parsePayload(e.sub)
      const inner = flatten(sub.effects).find((x) => x.op !== 'burst' && x.op !== 'blast')
      if (sub.flight.look === 'missile') return { s: ['rocket'] }
      if (sub.flight.dig !== 'none') return { s: [sub.flight.look === 'worm' ? 'worm' : 'drill'] }
      if (inner) return effectPick(inner, sp)
      if (sub.flight.roll !== 'none') return { s: ['wheel', 'mine'] }
      if (e.pat === 'rain' || e.pat === 'down' || e.pat === 'sky') return { s: ['dropBomb', 'flare'] }
      if (sp.style === 'firework') return { s: ['fireworks', 'popper', 'star'] }
      return { s: ['grenade', 'bomb', 'mine', 'pellets'] }
    }
    case 'pellets': {
      const kind = e.kind
      switch (kind) {
        case 'snow': return { s: ['flake', 'snowball'], a: 'ice' }
        case 'glass': return { s: ['crystal', 'pellets'], a: 'ice' }
        case 'gold': return { s: ['coin', 'coins'], a: 'gold' }
        case 'fire': return { s: ['fireball', 'flame'], a: 'red' }
        case 'candy': return { s: ['popper', 'lollipop'] }
        case 'rock': return { s: ['rock'] }
        case 'bubble': return { s: ['bubble'] }
        case 'spark': return { s: ['pellets', 'fireworks'] }
        default: {
          const never: never = kind
          return never
        }
      }
    }
    case 'flow': {
      const kind = e.kind
      switch (kind) {
        case 'fire': return { s: ['flame', 'fireball'] }
        case 'lava': return { s: ['glob', 'volcano'], a: 'ember', b: 'gold' }
        case 'water': return e.coat === 'ice' ? { s: ['flask', 'drop'], a: 'ice' } : { s: ['drop', 'wave', 'fountain'], a: 'sky' }
        case 'acid': return { s: ['flask', 'glob', 'cauldron'], a: 'goo', b: 'lime' }
        case 'goo': return { s: ['goo', 'flask'] }
        case 'mud': return { s: ['glob', 'mound'], a: e.coat && e.coat !== 'dirt' ? MAT[e.coat][0] : 'dirt', b: 'tan' }
        case 'paint': return { s: ['drop', 'glob'] }
        case 'oil': return { s: ['barrel'], a: 'tar', b: 'violet' }
        default: {
          const never: never = kind
          return never
        }
      }
    }
    case 'build': {
      const [a, b] = MAT[e.mat]
      const m = (s: SubjectName[]): Pick => ({ s, a, b })
      const shape = e.shape
      switch (shape) {
        case 'ball': return m([e.mat === 'dirt' ? 'dirtball' : e.mat === 'ice' ? 'snowball' : 'ball'])
        case 'mound':
        case 'coat': return m([e.mat === 'ice' ? 'snowball' : e.mat === 'glue' ? 'goo' : 'mound'])
        case 'wall': return m(['wall'])
        case 'walls': return m(['twinWalls'])
        case 'dome': return m([e.mat === 'rubber' ? 'shield' : 'dome'])
        case 'ring': return m(['ring'])
        case 'box': return m(['box'])
        case 'funnel': return m(['funnel'])
        case 'forest': return m(['tree'])
        case 'lollipop': return m(['lollipop'])
        case 'spike': return m(['spikes'])
        case 'cone': return e.mat === 'ice' ? m(['cone']) : e.mat === 'tar' ? m(['volcano']) : m(['mountain'])
        case 'bridge': return m(['bridge'])
        case 'tower': return m(['tower'])
        case 'rubble': return m(['rock'])
        case 'float': return m(['hover'])
        default: {
          const never: never = shape
          return never
        }
      }
    }
    case 'cut': {
      const shape = e.shape
      switch (shape) {
        case 'tube':
        case 'cone': return { s: ['drill', 'cave'] }
        case 'cave': return { s: ['cave'] }
        case 'spiral': return { s: ['drill', 'spiral'] }
        case 'strip': return { s: ['dozer', 'shovel'] }
        case 'island': return { s: ['island'] }
        case 'crack': return { s: ['quake'] }
        case 'shaft': return { s: ['shovel', 'drill', 'pit'] }
        case 'pit':
        case 'vee':
        case 'bowl': return { s: ['pit', 'shovel', 'dozer'] }
        default: {
          const never: never = shape
          return never
        }
      }
    }
    case 'zap':
      return e.style === 'laser' ? { s: ['laser', 'rays'] } : { s: ['bolt', 'coil', 'battery'] }
    case 'beam':
      return e.style === 'zap' ? { s: ['bolt', 'antenna'] } : { s: ['beam', 'laser', 'antenna'] }
    case 'shove':
      if (e.mode === 'pull' || e.mode === 'toward') return { s: ['magnet', 'rope'] }
      return { s: ['arrow', 'spring', 'hammer'] }
    case 'pull': return { s: ['vortex', 'magnet', 'portal'] }
    case 'cloud': return { s: ['smoke', 'cloud'] }
    case 'turret': return { s: e.hover > 20 ? ['drone', 'bot'] : ['turret', 'bot'] }
    case 'swarm': return { s: e.ghost ? ['ghost', 'drone', 'bee'] : ['bugs', 'drone', 'bee', 'bot'] }
    case 'strike': {
      const kind = e.kind
      switch (kind) {
        case 'lightning': return { s: ['stormcloud', 'lightningRod', 'bolt'] }
        case 'laser': return { s: ['satellite', 'laser'] }
        case 'meteor': return { s: ['meteor', 'comet'] }
        case 'missile': return { s: ['rocket', 'dropBomb'] }
        default: {
          const never: never = kind
          return never
        }
      }
    }
    case 'orbit': return { s: ['orbit', 'ring'] }
    case 'rays': return { s: ['rays', 'sunburst'] }
    case 'jump': return { s: ['jetpack', 'spring', 'wing'] }
    case 'leap': return { s: ['wing', 'jetpack', 'rocket'] }
    case 'dash': return { s: ['dash'] }
    case 'lift': return { s: ['lift', 'platform'] }
    case 'sink': return { s: ['sink', 'anvil'] }
    case 'stick': return { s: ['goo', 'web'] }
    case 'roar': return { s: ['quake', 'sound'] }
    case 'field': {
      const mode = e.mode
      switch (mode) {
        case 'tornado': return { s: ['tornado'] }
        case 'vortex': return { s: ['vortex'] }
        case 'grind': return { s: ['saw', 'blender'] }
        case 'wave': return { s: ['wave'] }
        default: {
          const never: never = mode
          return never
        }
      }
    }
    case 'trace': return { s: ['trace'] }
    case 'chaos': return { s: ['mystery', 'dice'] }
    case 'hammer': return { s: ['hammer', 'anvil'] }
    case 'exchange': return { s: ['swap', 'portal'] }
    case 'tether': return { s: ['rope', 'chain'] }
    case 'rain':
      return { s: ['raincloud'], b: ({ water: 'sky', acid: 'goo', fire: 'orange', snow: 'ice' } as const)[e.kind] }
    case 'lucky': return { s: ['coin', 'clover'] }
    case 'onHit':
    case 'my':
    case 'foe':
    case 'repeat':
      return effectPick(e.fx.find((x) => x.op !== 'wait') ?? e.fx[0], sp)
    case 'wait':
      return { s: ['clock'] }
    default: {
      const never: never = e
      return never
    }
  }
}

const SHAPED: Partial<Record<string, SubjectName>> = {
  ball: 'ball', rock: 'rock', cube: 'cube', star: 'star', ring: 'ring', blade: 'blade', bubble: 'bubble', saw: 'saw',
  saucer: 'saucer', barrel: 'barrel', hammer: 'hammer', coin: 'coin', feather: 'feather', spike: 'spike',
  clover: 'flower', ghost: 'ghost', anvil: 'anvil', crystal: 'crystal', fog: 'cloud', turret: 'turret', vortex: 'tornado',
}

function toneOfHex(hex: string): ToneName | null {
  const v = parseInt(hex.slice(1), 16)
  const r = ((v >> 16) & 255) / 255, g = ((v >> 8) & 255) / 255, b = (v & 255) / 255
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn
  if (mx < 0.3) return 'tar'
  if (d < 0.18) return mx > 0.85 ? 'white' : mx > 0.5 ? 'steel' : 'iron'
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  if (h >= 15 && h < 50 && (d / mx < 0.6 || mx < 0.7)) return mx > 0.8 ? 'tan' : 'dirt'
  if (h < 12 || h >= 345) return 'red'
  if (h < 40) return 'orange'
  if (h < 65) return 'gold'
  if (h < 100) return 'lime'
  if (h < 155) return 'green'
  if (h < 180) return 'teal'
  if (h < 205) return 'sky'
  if (h < 255) return 'blue'
  if (h < 290) return 'violet'
  return 'pink'
}

const STYLE_TONE: Record<string, ToneName> = {
  fire: 'orange', ice: 'sky', electric: 'sky', dirt: 'dirt', plasma: 'violet', tiny: 'steel', nuke: 'lime', acid: 'goo', water: 'sky', firework: 'pink',
}

function hashOptions<T>(list: readonly T[], h: number) {
  return list[h % list.length]
}

/** Stand-ins that break up long runs of the same named subject. */
const ALT: Partial<Record<SubjectName, SubjectName>> = { flame: 'fireball', bullet: 'shell', bolt: 'orb' }

export interface History {
  recent: Plan[]
  bySubject: Map<SubjectName, Plan[]>
  seen: Map<SubjectName, number>
}

export const history = (): History => ({ recent: [], bySubject: new Map(), seen: new Map() })

export function planIcon(d: WeaponDef, sp: Spec, hist: History): Plan {
  const h = hash(d.id)
  const f = sp.flight
  const fx = flatten([...sp.effects, ...f.trail, ...f.onBounce])
  const name = d.name.toLowerCase()
  // Prefer the most distinctive effect over a plain blast.
  const lead = fx.find((e) => e.op !== 'blast' && e.op !== 'stick' && !(e.op === 'build' && (e.shape === 'coat' || e.shape === 'rubble'))) ?? fx[0]
  let pick: Pick = lead ? effectPick(lead, sp) : { s: ['shell'] }
  const shaped = SHAPED[f.shape]
  const plain = !lead || lead.op === 'blast'

  if (plain) {
    if (f.dig !== 'none') pick = { s: f.look === 'worm' ? ['worm'] : f.dig === 'seek' ? ['worm', 'drill', 'moles'] : ['drill', 'worm'] }
    else if (f.roll !== 'none') pick = { s: ['wheel', 'mine', 'ball'] }
    else if (shaped && f.shape !== 'ball') pick = { s: [shaped] }
    else if (f.look === 'missile') pick = { s: ['rocket'] }
    else if (f.look === 'bullet') pick = { s: f.kind === 'line' ? ['crosshair', 'bullet', 'gun'] : ['bullet', 'gun'] }
    else if (f.look === 'bomb') pick = { s: ['dropBomb', 'bomb'] }
    else if (f.look === 'fire') pick = { s: ['fireball', 'flame'] }
    else if (f.look === 'zap') pick = { s: ['orb', 'bolt'] }
    else if (f.bounce || f.shape === 'ball') pick = { s: ['ball', 'bomb', 'grenade'] }
    else if (f.home) pick = { s: ['rocket', 'drone'] }
    else if (f.shape === 'bead') pick = { s: ['orb', 'drop'] }
  } else if (shaped && (f.shape === 'saw' || f.shape === 'hammer' || f.shape === 'anvil' || f.shape === 'saucer' || f.shape === 'barrel' || f.shape === 'ghost' || f.shape === 'bubble' || f.shape === 'feather' || f.shape === 'crystal' || f.shape === 'vortex')) {
    pick = { ...pick, s: [shaped, ...pick.s] }
  } else if (f.look === 'missile' && (lead.op === 'chain' || lead.op === 'shove')) pick = { ...pick, s: ['rocket'] }

  let subject: SubjectName | undefined
  let fa: ToneName | undefined
  let fb: ToneName | undefined
  for (const [re, s, a, b] of NAMED) {
    if (re.test(name)) {
      subject = s
      fa = a
      fb = b
      break
    }
  }
  if (!subject) subject = hashOptions(pick.s, h >>> 3)
  else if (!fa && ALT[subject]) {
    const seen = hist.seen.get(subject) ?? 0
    hist.seen.set(subject, seen + 1)
    if (seen % 2) subject = ALT[subject]!
  }

  // Keep material colours of things that are built.
  const built = fx.find((e): e is Extract<Effect, { op: 'build' }> => e.op === 'build')
  const builtLike = ['wall', 'twinWalls', 'dome', 'tower', 'mound', 'box', 'funnel', 'spikes', 'shield', 'tree', 'cave'].includes(subject)
  let base = fa ?? pick.a
  let baseB = fb ?? pick.b
  if (!fa && builtLike && built) [base, baseB] = [MAT[built.mat][0], MAT[built.mat][1]]
  if (!fa && (subject === 'goo' || subject === 'flame' || subject === 'grenade' || subject === 'fireball' || subject === 'bolt' || subject === 'saw' || subject === 'drill' || subject === 'gun' || subject === 'hammer' || subject === 'bullet' || subject === 'boom')) { base = undefined; baseB = undefined; pick = { s: pick.s } }
  if (!fa && (subject === 'wave' || subject === 'drop' || subject === 'fountain') && pick.a) base = pick.a

  const fixed = FIXED[subject]
  const own = toneOfHex(d.color) ?? STYLE_TONE[sp.style ?? 'fire']
  let palette: ToneName[]
  if (fa) palette = [fa]
  else if (base && (builtLike || (pick.a && pick.s.includes(subject)))) palette = [base]
  else if (fixed) palette = fixed[0].includes(own) ? [own, ...fixed[0].filter((x) => x !== own)] : fixed[0]
  else palette = VIVID.includes(own) ? [own, ...VIVID.filter((x) => x !== own)] : VIVID.includes(STYLE_TONE[sp.style ?? 'fire']) ? [STYLE_TONE[sp.style ?? 'fire'], ...VIVID] : VIVID
  if (subject === 'smoke' && /blackout/.test(name)) palette = ['tar']
  if (subject === 'smoke' && /sand/.test(name)) palette = ['tan']
  if (subject === 'glob' && /\btar\b|tar ball/.test(name)) palette = ['tar']
  if (subject === 'glob' && /mud/.test(name)) palette = ['dirt']
  if (subject === 'glob' && /paint|plastic/.test(name)) palette = ['pink', 'violet', 'sky']
  if (subject === 'tree' && /black/.test(name)) palette = ['tar']
  if (subject === 'wave' && /sand/.test(name)) palette = ['tan']
  if (subject === 'wave' && /flood/.test(name)) palette = ['blue']
  if (subject === 'beam' || subject === 'laser' || subject === 'orb' || subject === 'rays' || subject === 'sunburst' || subject === 'worm' || subject === 'rocket') palette = fa ? [fa] : VIVID.includes(own) ? [own, ...VIVID.filter((x) => x !== own)] : VIVID
  if (subject === 'flask' && pick.a) palette = [pick.a]
  if (subject === 'flame' || subject === 'fireball') palette = fa ? [fa] : FIXED.flame![0]
  if (subject === 'bullet') palette = fa ? [fa] : ['gold', 'orange', 'steel', 'red', 'sky']
  if (subject === 'ice' || subject === 'snowball') palette = [fa ?? FIXED[subject]![0][0]]
  if (subject === 'crystal' && sp.style === 'ice') palette = ['ice', 'sky']

  const same = hist.bySubject.get(subject) ?? []
  const nearA = new Set(hist.recent.slice(-3).map((x) => x.a))
  const nearTile = new Set(hist.recent.slice(-3).map((x) => x.tile))
  const sameA = new Set(same.slice(-4).map((x) => x.a))
  const sameT = new Set(same.slice(-5).map((x) => x.tile))
  if (palette.length > 1) {
    const start = palette[0]
    const rest = palette.slice(1)
    const off = (h >>> 7) % rest.length
    palette = [start, ...rest.slice(off), ...rest.slice(0, off)]
  }
  const a = palette.find((x) => !nearA.has(x) && !sameA.has(x)) ?? palette.find((x) => !nearA.has(x)) ?? palette[0]
  let b: ToneName
  if (fb) b = fb
  else if (baseB && baseB !== a && (fa || builtLike || pick.s.includes(subject))) b = baseB
  else if (fixed) b = fixed[1].find((_, i) => i === (h >>> 11) % fixed[1].length)!
  else b = hashOptions(PAIR[a] ?? ['gold', 'white'], h >>> 11)
  if (subject === 'shell' || subject === 'bullet') b = fb ?? (a === 'gold' ? 'orange' : 'gold')
  if (subject === 'rocket') b = fb ?? (['white', 'steel', 'gold'] as const)[(h >>> 13) % 3]
  if (b === a) b = a === 'white' ? 'gold' : 'white'

  const tiles = CONTRAST[a] ?? (Object.keys(TILES) as TileName[])
  const toff = (h >>> 17) % tiles.length
  const order = [...tiles.slice(toff), ...tiles.slice(0, toff)]
  const tile = order.find((x) => !nearTile.has(x) && !sameT.has(x)) ?? order.find((x) => !nearTile.has(x)) ?? order[0]

  // Effect cues.
  const strike = fx.find((e): e is Extract<Effect, { op: 'strike' }> => e.op === 'strike')
  const burst = fx.find((e): e is Extract<Effect, { op: 'burst' }> => e.op === 'burst')
  const subFlight = burst ? parsePayload(burst.sub).flight : null
  const jump = fx.find((e): e is Extract<Effect, { op: 'jump' }> => e.op === 'jump')
  const shove = fx.find((e): e is Extract<Effect, { op: 'shove' }> => e.op === 'shove')
  const homing = f.home > 0 || f.dig === 'seek' || (subFlight?.home ?? 0) > 0 || burst?.pat === 'seek' || f.kind === 'under'
  const count = Math.max(f.n, strike?.n ?? 0, burst && burst.n > 1 ? Math.min(burst.n, 99) : 0)

  let cue: Cue = 'none'
  if (f.dig !== 'none' || f.pierce || f.kind === 'under') cue = 'dig'
  else if (strike || f.drop || f.kind === 'sky' || burst?.pat === 'rain' || burst?.pat === 'down') cue = 'down'
  else if (f.wrap) cue = 'wrap'
  else if (jump?.back || f.roll === 'back') cue = 'back'
  else if (f.bounce > 1 || burst?.pat === 'up' || jump || fx.some((e) => e.op === 'leap')) cue = f.bounce > 1 || jump || fx.some((e) => e.op === 'leap') ? 'bounce' : 'up'
  else if (f.roll !== 'none' || fx.some((e) => e.op === 'dash')) cue = 'roll'
  else if (shove?.mode === 'up' || fx.some((e) => e.op === 'lift')) cue = 'up'
  else if (shove && (shove.mode === 'push' || shove.mode === 'toss')) cue = 'forward'
  else if (shove && (shove.mode === 'pull' || shove.mode === 'toward')) cue = 'back'
  else if (f.ghost) cue = 'ghost'
  else if ((f.n > 2 && (f.spread > 0 || f.jitter > 2 || f.line > 0)) || burst?.pat === 'radial') cue = 'spread'
  else if (fx.some((e) => (e.op === 'blast' && e.d > 0 && e.r >= 20) || e.op === 'chain' || e.op === 'burst')) cue = d.damage >= 30 && !QUIET.has(subject) && (h >>> 27) % 3 !== 0 ? 'burst' : 'none'

  const front: Cue = homing ? 'homing' : (f.n > 1 && f.n <= 12) || (strike && strike.n > 1 && strike.n <= 12) ? 'count' : 'none'

  // A secondary effect shown as a small companion.
  let extra: SubjectName | undefined
  let extraTone: ToneName | undefined
  const second = fx.find((e) => e !== lead && e.op !== 'blast' && e.op !== 'burst' && e.op !== 'chain')
  if (second && front === 'none') {
    const sp2 = effectPick(second, sp)
    const s2 = sp2.s[0]
    if (s2 !== subject && !(MAT_THINGS.has(s2) && MAT_THINGS.has(subject))) {
      extra = s2
      const cand = sp2.a ?? FIXED[s2]?.[0][0] ?? (h & 1 ? 'gold' : 'sky')
      extraTone = cand === a ? (FIXED[s2]?.[0][1] ?? 'gold') : cand
    }
  }
  const volley = f.n > 2 && f.kind !== 'self' && !f.ghost && (subject === 'shell' || subject === 'bullet' || subject === 'rocket' || subject === 'dropBomb' || subject === 'ball' || subject === 'spike') && (cue === 'spread' || (f.n > 12 && cue === 'none') || (cue === 'none' && f.n > 1))
  const plan: Plan = { subject, a, b, tile, cue: volley ? 'spread' : cue, front: volley && front === 'count' && count > 9 ? 'none' : front, count, extra, extraTone, volley: volley || undefined, v: (h >>> 21) % 6 }
  if (d.id === 'fire-and-ice') Object.assign(plan, { subject: 'flame', a: 'red', b: 'gold', tile: 'indigo', extra: 'ice', extraTone: 'ice' })
  hist.recent.push(plan)
  if (hist.recent.length > 6) hist.recent.shift()
  hist.bySubject.set(plan.subject, [...same, plan].slice(-6))
  return plan
}

const white = '#ffffff'

function cueBack(p: Pen, cue: Cue, accent: Tone, v: number, subject: SubjectName) {
  switch (cue) {
    case 'spread': {
      let d = ''
      for (const deg of [-150, -110, -70, -30]) {
        const [x0, y0] = polar(32, 50, 10, deg)
        const [x1, y1] = polar(32, 50, 40, deg)
        d += `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}`
      }
      p.l(d, white, 4, 0.45)
      for (const [x, y] of [[11, 12], [53, 13]]) p.ball(x, y, 4, accent, 1.6)
      return
    }
    case 'bounce':
      p.k('M8 54q8-20 14 0 6-12 11 0', white, 2)
      p.r(4, 55, 56, 6, INK, 0, 0)
      return
    case 'down':
      p.k('M10 10v16M17 8v10', white, 2)
      return
    case 'burst':
      p.at(42, 22, (q) => boom(q, C.ember, C.white, v), 0.85)
      return
    case 'dig':
      p.r(4, 40, 56, 22, C.dirt, 0, 0)
      p.r(4, 38, 56, 5, C.green, 0, 0)
      p.l('M4 38H60', INK, 2)
      p.k('M9 56q10-10 20-4', C.tan, 2.4)
      return
    case 'roll':
      p.k('M8 22h9M6 31h10M8 40h8', white, 2.4)
      p.r(4, 55, 56, 6, INK, 0, 0)
      return
    case 'ghost':
      p.at(24, 38, (q) => SUBJECTS[subject](q, C.white, C.ice, v), 0.6)
      p.raw('<rect x="4" y="4" width="56" height="56" fill="#fff" opacity=".28"/>')
      return
    case 'wrap':
      p.at(14, 46, (q) => SUBJECTS.portal(q, C.violet, C.sky), 0.55)
      return
    case 'up':
    case 'back':
    case 'forward':
      return
    case 'count':
    case 'homing':
    case 'none':
      return
    default: {
      const never: never = cue
      return never
    }
  }
}

function countBadge(p: Pen, n: number, tone: Tone) {
  p.c(50, 14, 9, tone, 2)
  const s = String(n)
  p.raw(`<text x="50" y="${s.length > 1 ? 18 : 19}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="${s.length > 1 ? 11 : 14}" fill="#fff" stroke="${INK}" stroke-width="2.4" paint-order="stroke">${s}</text>`)
}

function reticle(p: Pen, x: number, y: number) {
  p.c(x, y, 7.5, C.white, 2)
  p.c(x, y, 3.6, C.red, 1.4)
  p.l(`M${x} ${y - 10}v4M${x} ${y + 6}v4M${x - 10} ${y}h4M${x + 6} ${y}h4`, INK, 2.2)
}

const DIRECTION: Partial<Record<Cue, number>> = { down: 90, up: -90, back: 180, forward: 0 }

export function drawPlan(p: Pen, plan: Plan) {
  const a = C[plan.a]
  const b = C[plan.b]
  const accent = plan.b === 'white' || plan.b === 'iron' ? C.gold : b
  const aimed = AIMED.has(plan.subject)
  if (plan.volley) {
    const spots = aimed ? ([[26, 17, -50], [36, 29, -35], [42, 44, -18]] as const) : ([[19, 22, -15], [43, 20, 15], [31, 43, 0]] as const)
    for (const [i, [sx, sy, sr]] of spots.entries()) {
      if (aimed) p.k(`M${sx - 16} ${sy + 12}l7-5`, white, 1.8)
      p.at(sx, sy, (q) => SUBJECTS[plan.subject](q, a, i === 1 ? b : accent, plan.v), plan.subject === 'rocket' ? 0.5 : 0.56, sr)
    }
  } else cueBack(p, plan.cue, accent, plan.v, plan.subject)
  let rot = 0
  if (aimed) {
    rot = [-35, -20, 0, -45, -10, -30][plan.v]
    if (plan.cue === 'down') rot = 70 + plan.v * 4
    if (plan.cue === 'dig') rot = 35 + plan.v * 4
    if (plan.subject === 'gun' || plan.subject === 'nozzle' || plan.subject === 'hose') rot = plan.cue === 'down' ? 30 : -10 - plan.v * 4
    if (plan.subject === 'arrow' && plan.cue === 'up') rot = -90
    if (plan.subject === 'meteor' || plan.subject === 'comet') rot = 125
  } else if (plan.cue === 'none' && plan.v === 3) rot = -10
  else if (plan.v === 5 && !['wall', 'tree', 'dome', 'tower', 'mound', 'pit'].includes(plan.subject)) rot = 10

  const crowded = plan.cue !== 'none' || plan.front !== 'none' || !!plan.extra
  const s = crowded ? 0.9 : 1.02
  let x = 32
  let y = 32
  if (plan.cue === 'roll' || plan.cue === 'up' || plan.cue === 'down' || plan.cue === 'back' || plan.cue === 'forward') x = 35
  if (plan.cue === 'burst') (x = 30), (y = 34)
  if (plan.cue === 'bounce' || plan.cue === 'roll') y = 29
  if (plan.extra) (x -= 3), (y -= 2)
  if (plan.front !== 'none') (x -= 2), (y += 3)
  if (plan.subject === 'dynamite' || plan.subject === 'bomb') y += 2
  const sc = plan.subject === 'twinWalls' || plan.subject === 'laser' || plan.subject === 'beam' ? s * 0.92 : s
  if (!plan.volley) p.at(x, y, (q) => SUBJECTS[plan.subject](q, a, b, plan.v), sc, rot)

  if (plan.extra && plan.extraTone) {
    p.dot(48, 48, 11, white, 0.75)
    p.at(48, 48, (q) => SUBJECTS[plan.extra!](q, C[plan.extraTone!], plan.extraTone === 'gold' ? C.red : C.white, 0), 0.42, AIMED.has(plan.extra) ? -35 : 0)
  }
  const dir = DIRECTION[plan.cue]
  if (dir !== undefined) p.at(15, 49, (q) => q.p('M-9 -3.5h8V-8l10 8-10 8V3.5h-8z', accent), 1, dir)
  if (plan.front === 'homing') reticle(p, 49, 15)
  if (plan.front === 'count') countBadge(p, plan.count, plan.a === 'red' ? C.blue : C.red)
}
