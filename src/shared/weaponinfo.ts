import { parsePayload } from './arsenal/parse'
import type { BuildShape, Effect, Flight, Mat, Spec } from './arsenal/spec'
import type { WeaponDef } from './weapons'

/** Player-facing summary of a weapon, derived from its definition and the simulation. */
export interface WeaponInfo {
  /** One or two plain-language sentences. */
  about: string
  /** Damage of one hit, at the center of a blast. */
  perHit: string
  /** Damage if every hit lands in full. */
  total: string
  /** Why the total is open-ended, if it is. */
  totalNote: string
  radiusLabel: string
  radius: string
  terrain: string
  /** Projectile count or multi-hit behavior. */
  shots: string
  tags: string[]
}

type Of<K extends Effect['op']> = Extract<Effect, { op: K }>

const secs = (ticks: number) => {
  const s = Math.round((ticks / 60) * 10) / 10
  return `${s}s`
}
const num = (n: number) => String(Math.round(n * 10) / 10)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const article = (s: string) => (/^[aeiou]/i.test(s) ? `an ${s}` : `a ${s}`)
function join(list: string[]) {
  if (list.length <= 1) return list[0] ?? ''
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}
const MAT: Record<Mat, string> = { dirt: 'dirt', rubber: 'springy rubber', glue: 'sticky glue', ice: 'ice', tar: 'tar', metal: 'metal', leaf: 'leaves', candy: 'candy' }
/** Number of pulses an anchored effect deals over its life. */
const pulses = (life: number, every: number) => Math.floor((life - 1) / every)

class Acc {
  lo = Infinity
  hi = 0
  sum = 0
  open = new Set<string>()
  blast = 0
  reach = 0
  crater = 0
  carve: string[] = []
  build: string[] = []
  tags = new Set<string>()
  /** Secondary projectiles and hits produced by the payload. */
  children = new Map<string, number>()
  hits = 0
  random = false

  hit(d: number, n: number, openEnded = false) {
    const v = Math.round(d)
    if (v <= 0 || n <= 0) return
    this.lo = Math.min(this.lo, v)
    this.hi = Math.max(this.hi, v)
    if (openEnded) return
    this.sum += v * n
    this.hits += n
  }
  boom(d: number, r: number, n: number, carve = true, openEnded = false) {
    if (r > 0 && d > 0) {
      this.blast = Math.max(this.blast, r)
      this.hit(d, n, openEnded)
    }
    if (carve && r > 0) this.crater = Math.max(this.crater, r)
  }
  area(d: number, r: number, n: number, openEnded = false) {
    if (d <= 0) return
    this.reach = Math.max(this.reach, r)
    this.hit(d, n, openEnded)
  }
  child(kind: string, n: number) {
    if (n > 0) this.children.set(kind, (this.children.get(kind) ?? 0) + n)
  }
  dig(s: string) {
    if (!this.carve.includes(s)) this.carve.push(s)
  }
  fill(s: string) {
    if (!this.build.includes(s)) this.build.push(s)
  }
  tag(t: string) {
    this.tags.add(t)
  }
}

/* ---------- Flight ---------- */

function shellNoun(f: Flight): [string, string] {
  if (f.shape === 'bubble') return ['bubble', 'bubbles']
  if (f.shape === 'rock') return ['rock', 'rocks']
  if (f.shape === 'saw') return ['sawblade', 'sawblades']
  if (f.shape === 'saucer') return ['saucer', 'saucers']
  if (f.shape === 'spike') return ['spike', 'spikes']
  if (f.shape === 'star') return ['star', 'stars']
  if (f.shape === 'crystal') return ['crystal', 'crystals']
  if (f.shape === 'feather') return ['feather', 'feathers']
  if (f.shape === 'blade') return ['blade', 'blades']
  if (f.shape === 'barrel') return ['barrel', 'barrels']
  switch (f.look) {
    case 'bullet':
      return ['round', 'rounds']
    case 'missile':
      return ['missile', 'missiles']
    case 'bomb':
      return ['bomb', 'bombs']
    case 'worm':
      return ['worm', 'worms']
    case 'fire':
      return ['flame', 'flames']
    default:
      return ['shell', 'shells']
  }
}

/** Adjectives for how a projectile moves. */
function flightAdjs(f: Flight): string[] {
  const out: string[] = []
  if (f.home) out.push('homing')
  if (f.bounce && !f.ghost && !f.pierce) out.push('bouncing')
  if (f.roll !== 'none') out.push('rolling')
  if (f.dig !== 'none') out.push(f.dig === 'seek' ? 'homing and burrowing' : 'burrowing')
  if (f.ghost && !f.pierce) out.push('phasing')
  if (f.pierce) out.push('piercing')
  return out
}

function flightStats(a: Acc, f: Flight, top = true) {
  if (f.home) a.tag('Homing')
  if (f.drop) a.tag('Overhead drop')
  if (f.pierce) {
    a.tag('Piercing')
    a.dig(`${num(f.digR)} tunnel`)
  } else if (f.ghost) a.tag('Phasing')
  if (f.bounce && !f.ghost && !f.pierce) a.tag('Bouncing')
  if (f.prox) a.tag('Proximity')
  if (f.air || f.apex) a.tag('Airburst')
  if (f.fuse && top) a.tag('Timed fuse')
  if (f.roll !== 'none') {
    a.tag('Rolling')
    if (f.through) a.dig(`${num(f.digR + 6)} path`)
  }
  if (f.dig !== 'none') {
    a.tag('Burrowing')
    if (f.dig === 'seek') a.tag('Homing')
    a.dig(`${num(f.digR)} tunnel`)
  }
  if (f.wrap) a.tag('Wraps around')
  else if (f.walls) a.tag('Wall bounce')
  if (f.wobble >= 1.5) a.tag('Wobbly')
  if (f.direct) a.tag('Direct hit')
}

function payload(a: Acc, f: Flight, fx: Effect[], n: number, depth: number, open = false) {
  flightStats(a, f, depth === 0)
  effects(a, fx, n, depth, open)
  if (f.onBounce.length && f.bounce && !f.ghost && !f.pierce) effects(a, f.onBounce, n * f.bounce, depth + 1, open)
  if (f.every && f.trail.length) {
    a.tag('Trail')
    const probe = new Acc()
    effects(probe, f.trail, 1, depth + 1, true)
    if (probe.hi > 0) a.open.add('trail')
    effects(a, f.trail, n, depth + 1, true)
  }
}

/* ---------- Effect numbers ---------- */

function effects(a: Acc, list: Effect[], n: number, depth: number, open = false) {
  if (depth > 4) return
  for (const e of list) effect(a, e, n, depth, open)
}

function effect(a: Acc, e: Effect, n: number, depth: number, open: boolean) {
  const kid = (kind: string, k: number) => !open && a.child(kind, k)
  switch (e.op) {
    case 'blast':
      a.boom(e.d, e.r, n, e.carve, open)
      if (!e.carve && e.d > 0) a.tag('No crater')
      if (e.kick >= 1.8 && e.d > 0) a.tag('Knockback')
      if (e.d === 0 && e.carve) a.tag('Digs')
      return
    case 'chain':
      a.boom(e.d, e.r, n * e.n, true, open)
      kid('blast', n * e.n)
      a.tag('Chain')
      return
    case 'burst': {
      const p = parsePayload(e.sub)
      if (!p.effects.some((x) => x.op === 'burst') || p.effects.some((x) => x.op === 'blast')) kid('sub-shell', n * e.n)
      a.tag(e.n > 1 || n > 1 ? 'Splits' : 'Secondary')
      if (e.pat === 'seek') a.tag('Seeks')
      if (e.pat === 'sky') a.tag('Airstrike')
      payload(a, p.flight, p.effects, n * e.n, depth + 1, open)
      return
    }
    case 'pellets':
      a.hit(e.d, n * e.n, open)
      if (e.d > 0) kid('pellet', n * e.n)
      a.tag('Pellets')
      if (e.kind === 'fire') a.dig('2 scorch marks')
      if (e.kind === 'rock') a.fill('rock debris')
      return
    case 'flow':
      if (e.d > 0) {
        a.area(e.d, 14, n * e.n, open)
        a.open.add('lingering flow')
        kid('droplet', n * e.n)
      }
      a.tag('Flows')
      if (e.kind === 'lava') a.dig('a scorched path')
      if (e.kind === 'acid') a.dig('acid channels')
      if (e.kind === 'water') a.dig('light erosion')
      if (e.kind === 'mud' || e.kind === 'goo') a.fill(`hardened ${MAT[e.coat ?? (e.kind === 'goo' ? 'glue' : 'dirt')]}`)
      else if (e.coat) a.fill(`a ${MAT[e.coat]} coating`)
      return
    case 'build':
      a.fill(buildStat(e))
      a.tag('Builds')
      if (e.mat === 'rubber') a.tag('Rubber')
      if (e.mat === 'glue') a.tag('Glue')
      return
    case 'cut':
      a.dig(CUT_STAT[e.shape](e))
      a.tag('Digs')
      if (e.shape === 'island') a.area(8, e.r, n, open)
      return
    case 'zap':
      a.area(e.d, e.r, n * e.n, open)
      if (e.n > 1 || n > 1) kid(e.style === 'zap' ? 'zap' : 'laser', n * e.n)
      a.tag(e.style === 'zap' ? 'Zap' : 'Laser')
      return
    case 'beam':
      a.hit(e.d, n * e.n, open)
      a.reach = Math.max(a.reach, 12 + e.r * 0.5)
      if (e.r > 0) a.dig(`${num(e.r)} wide channel`)
      a.tag('Beam')
      if (e.pierce) a.tag('Piercing')
      if (e.push) a.tag('Knockback')
      return
    case 'shove':
      a.area(e.d, e.r, n, open)
      a.tag('Knockback')
      return
    case 'pull':
      a.area(e.d, e.r / 2, n * pulses(e.life, 8), open)
      a.dig(`up to ${num(Math.min(30, 6 + e.life * 0.25))} pit`)
      a.tag('Pulls')
      return
    case 'cloud':
      a.area(e.d, e.r + 8, n * pulses(e.life, 8), open)
      a.tag('Cloud')
      return
    case 'turret': {
      a.tag('Turret')
      const k = n * e.n
      const kind = e.kind
      switch (kind) {
        case 'laser':
          a.hit(e.d, k, open)
          a.crater = Math.max(a.crater, 6)
          kid('laser', k)
          return
        case 'missile':
          a.boom(e.d, 10 + e.d * 0.6, k, true, open)
          kid('missile', k)
          return
        case 'bolt':
          a.boom(e.d, 7, k, true, open)
          kid('bolt', k)
          return
        case 'bomb':
          a.boom(e.d, 16, k, true, open)
          kid('bomb', k)
          return
        case 'flame':
          effect(a, { op: 'flow', kind: 'fire', n: 3, d: e.d, life: 70, force: 1.2 }, k, depth, open)
          return
        case 'spray':
          a.boom(e.d, 9, k, true, open)
          kid('droplet', k)
          return
        default: {
          const never: never = kind
          throw new Error(never)
        }
      }
    }
    case 'swarm':
      a.boom(e.d, 10, n * e.n, true, open)
      kid('drone', n * e.n)
      a.tag('Swarm')
      a.tag('Homing')
      if (e.ghost) a.tag('Phasing')
      return
    case 'strike':
      a.boom(e.d, e.r, n * e.n, true, open)
      kid('strike', n * e.n)
      a.tag('Airstrike')
      return
    case 'orbit':
      a.hit(e.d, n * e.n, true)
      a.boom(e.d * 2, 12, n * e.n, true, open)
      if (e.d > 0) a.open.add('orbit contact')
      a.dig('5 cuts')
      kid('orb', n * e.n)
      a.tag('Orbit')
      return
    case 'jump':
      a.tag('Moves you')
      return
    case 'dash':
      a.area(e.d, 28, n, open)
      a.dig('18 path')
      a.tag('Moves you')
      a.tag('Knockback')
      return
    case 'lift':
      a.fill(`${e.who === 'me' ? 'metal' : 'dirt'} pillar`)
      if (e.who !== 'foe') a.tag('Moves you')
      if (e.who !== 'me') a.tag('Moves foe')
      return
    case 'sink':
      a.dig(`${num(e.depth)} deep pit`)
      a.tag('Sinks tanks')
      return
    case 'stick':
      a.fill('glue on nearby tanks')
      a.tag('Glue')
      return
    case 'roar':
      a.area(4, 320, n * e.n, open)
      a.dig('10 potholes')
      a.tag('Quake')
      return
    case 'wait':
      return
    case 'field':
      a.area(e.d, e.r + 10, n * pulses(e.life, 6), open)
      if (e.mode === 'grind') a.dig(`${num(e.r * 0.4)} trench`)
      if (e.mode === 'wave') a.dig(`${num(e.r * 0.3)} scour`)
      if (e.mode === 'vortex') a.dig('8 cuts')
      a.tag(FIELD_TAG[e.mode])
      return
    case 'trace':
      a.tag('Aim aid')
      return
    case 'chaos':
      a.random = true
      a.open.add('random effects')
      a.tag('Random')
      return
    case 'onHit':
      a.tag('Hit bonus')
      effects(a, e.fx, n, depth, open)
      return
    case 'my':
      effects(a, e.fx, n, depth, open)
      return
    case 'foe':
      a.tag('Targets foe')
      effects(a, e.fx, n, depth, open)
      return
    case 'repeat': {
      if (e.n > 1) a.tag('Repeats')
      effects(a, e.fx, n * e.n, depth, open)
      const only = e.fx[0]
      if (e.n > 1 && e.fx.length === 1 && only.op === 'blast' && only.d > 0) kid('blast', n * e.n)
      return
    }
    case 'rays':
      a.area(e.d, e.len, n * e.n, open)
      if (e.r > 0) a.dig(`${num(e.r)} cuts`)
      kid('ray', n * e.n)
      a.tag('Rays')
      return
    case 'hammer':
      a.boom(e.d, e.r, n * e.n, true, open)
      kid('slam', n * e.n)
      a.tag('Multi-hit')
      return
    case 'exchange':
      a.tag('Swaps tanks')
      return
    case 'tether':
      a.area(e.d, 80, n * e.n, open)
      kid('yank', n * e.n)
      a.tag('Tether')
      return
    case 'safe':
      a.boom(e.d, e.r, n, false, open)
      a.tag('Spares you')
      return
    case 'leap':
      a.tag('Moves you')
      a.dig('14 path')
      return
    case 'rain':
      a.hit(e.d * 2, n * e.n, open)
      if (e.d > 0) {
        a.hit(e.d, n, true)
        a.reach = Math.max(a.reach, 16)
        kid('drop', n * e.n)
      }
      if (e.kind === 'acid') a.dig('5 acid pits')
      if (e.kind === 'fire') a.dig('3 scorch marks')
      if (e.kind === 'snow') a.fill('thin layer of ice')
      a.tag('Rain')
      return
    case 'lucky':
      a.crater = Math.max(a.crater, e.r)
      if (e.d > 0) {
        a.blast = Math.max(a.blast, e.r)
        a.hit(e.d, n, true)
        a.open.add('lucky blasts')
      }
      a.tag('Lucky')
      return
    default: {
      const never: never = e
      throw new Error(String(never))
    }
  }
}

const FIELD_TAG: Record<Of<'field'>['mode'], string> = { tornado: 'Tornado', vortex: 'Vortex', grind: 'Grinder', wave: 'Wave' }

function buildStat(e: Of<'build'>) {
  const m = MAT[e.mat]
  const r = num(e.r)
  const h = num(e.h)
  const text: Record<BuildShape, string> = {
    ball: `${r}-radius ball of ${m}`,
    mound: `mound of ${m}`,
    wall: `${h} high wall of ${m}`,
    walls: `two ${h} high walls`,
    dome: `${r}-radius dome of ${m}`,
    box: `box of ${m}`,
    funnel: `funnel of ${m}`,
    forest: `grove of ${m}`,
    spike: `spikes of ${m}`,
    bridge: `bridge of ${m}`,
    tower: `${h} tower of ${m}`,
    lollipop: `${r} orb on a stalk`,
    ring: `${r} ring of ${m}`,
    rubble: `rubble of ${m}`,
    float: `floating blocks of ${m}`,
    coat: `a ${m} coating`,
    cone: `${h} high cone of ${m}`,
  }
  return text[e.shape]
}

const CUT_STAT: Record<Of<'cut'>['shape'], (e: Of<'cut'>) => string> = {
  pit: (e) => `${num(e.r)}-radius crater`,
  shaft: (e) => `${num(e.h)} deep shaft`,
  vee: (e) => `${num(e.h)} deep V`,
  strip: (e) => `${num(e.h)} long level strip`,
  cave: (e) => `${num(e.r)} cave`,
  cone: (e) => `${num(e.h)} long cone`,
  tube: (e) => `${num(e.h)} long tunnel`,
  spiral: (e) => `${num(e.r)} spiral`,
  bowl: (e) => `${num(e.r)} bowl`,
  island: (e) => `${num(e.r)} ring moat`,
  crack: (e) => `${num(e.h)} long cracks`,
}

/* ---------- Effect prose ---------- */

const BUILD: Record<BuildShape, (m: string) => string> = {
  ball: (m) => `leaves a ball of ${m}`,
  mound: (m) => `heaps up a mound of ${m}`,
  wall: (m) => `raises a wall of ${m}`,
  walls: (m) => `raises two walls of ${m}`,
  dome: (m) => `builds a dome of ${m}`,
  box: (m) => `builds a box of ${m}`,
  funnel: (m) => `builds a funnel of ${m}`,
  forest: (m) => `grows a grove of ${m}`,
  spike: (m) => `sprouts spikes of ${m}`,
  bridge: (m) => `builds a bridge of ${m} back toward you`,
  tower: (m) => `raises a tower of ${m} that lifts a nearby tank`,
  lollipop: (m) => `grows a stalk topped with a ball of ${m}`,
  ring: (m) => `rings the area in ${m}`,
  rubble: (m) => `scatters rubble of ${m}`,
  float: (m) => `hangs floating blocks of ${m} in the air`,
  coat: (m) => `coats the ground in ${m}`,
  cone: (m) => `builds a cone of ${m}`,
}

const CUT: Record<Of<'cut'>['shape'], string> = {
  pit: 'digs a crater',
  shaft: 'digs a deep shaft',
  vee: 'carves a V-shaped trench',
  strip: 'levels the ground ahead of your tank',
  cave: 'hollows out a cave underground',
  cone: 'clears a cone along your aim',
  tube: 'bores a tunnel along your aim',
  spiral: 'spins spiral tunnels into the ground',
  bowl: 'scoops out a bowl',
  island: 'cuts a moat around a nearby tank',
  crack: 'cracks the ground open',
}

const CHAIN: Record<Of<'chain'>['pat'], string> = {
  ring: 'in a ring',
  spiral: 'in a widening spiral',
  down: 'straight down',
  up: 'straight up',
  line: 'forward along the ground',
  scatter: 'all around',
  column: 'above and below',
  cross: 'in an X pattern',
  wave: 'both ways along the ground',
}

const BURST: Record<Of<'burst'>['pat'], string> = {
  up: 'upward',
  radial: 'in every direction',
  down: 'downward',
  aim: 'straight ahead',
  forward: 'forward',
  rain: 'in a falling spread',
  fountain: 'in a fountain',
  seek: 'toward the nearest tank',
  sky: 'out of the sky',
}

const SHOVE: Record<Of<'shove'>['mode'], string> = {
  push: 'knocks nearby tanks away',
  up: 'launches nearby tanks into the air',
  pull: 'drags nearby tanks inward',
  toward: 'yanks nearby tanks toward you',
  down: 'pushes nearby tanks downward',
  random: 'flings nearby tanks at random',
  toss: 'tosses nearby tanks forward',
}

const FLOW: Record<Of<'flow'>['kind'], string> = {
  fire: 'spills fire downhill',
  lava: 'spills lava that runs downhill and burns the ground',
  water: 'spills a flood of water that pushes tanks',
  acid: 'spills acid that runs downhill and eats the ground',
  goo: 'splatters goo that hardens',
  mud: 'splatters mud that hardens',
  paint: 'splatters paint',
  oil: 'spills oil that runs downhill',
}

const PELLET: Record<Of<'pellets'>['kind'], string> = {
  snow: 'snowballs',
  gold: 'bouncing coins',
  fire: 'bouncing embers',
  spark: 'bouncing sparks',
  glass: 'bouncing glass shards',
  candy: 'bouncing candy',
  rock: 'rocks',
  bubble: 'floating bubbles',
}

const TURRET: Record<Of<'turret'>['kind'], string> = {
  laser: 'laser shots',
  missile: 'homing missiles',
  bomb: 'bombs',
  bolt: 'fast bolts',
  flame: 'bursts of fire',
  spray: 'arcing droplets',
}

const FIELD: Record<Of<'field'>['mode'], string> = {
  tornado: 'spawns a tornado that roams the ground',
  vortex: 'opens a vortex that grinds the ground',
  grind: 'releases a grinder that chews forward',
  wave: 'sends a wave rushing along the ground',
}

function describe(e: Effect, onMe = false): string {
  switch (e.op) {
    case 'blast':
      if (e.d === 0) return e.carve ? 'carves a crater' : 'flashes harmlessly'
      return e.carve ? 'explodes' : 'bursts'
    case 'chain':
      return `${e.d > 0 ? 'sets off' : 'carves out'} ${e.n} ${e.d > 0 ? 'explosions' : 'pits'} ${CHAIN[e.pat]}`
    case 'burst': {
      const p = parsePayload(e.sub)
      const [one, many] = shellNoun(p.flight)
      const adj = flightAdjs(p.flight).slice(0, 2).join(', ')
      const noun = `${adj ? `${adj} ` : ''}${e.n === 1 ? one : many}`
      const what = describeList(p.effects, false, 2, e.n > 1)
      const where = onMe && e.pat === 'seek' ? 'from your tank toward the enemy' : BURST[e.pat]
      const verb = e.pat === 'radial' || e.pat === 'rain' ? 'scatters' : e.pat === 'seek' || e.pat === 'aim' ? 'fires' : e.pat === 'sky' ? 'drops' : 'throws'
      const count = e.n === 1 ? article(noun) : `${e.n} ${noun}`
      const head = `${verb} ${count} ${where}`
      if (!what) return head
      const split = p.effects.find((x): x is Of<'burst'> => x.op === 'burst')
      if (split && p.effects.every((x) => x.op === 'burst' || x.op === 'wait')) {
        let stages = 1
        let cur = parsePayload(split.sub)
        for (let next = cur.effects.find((x): x is Of<'burst'> => x.op === 'burst'); next; next = cur.effects.find((x): x is Of<'burst'> => x.op === 'burst')) {
          stages++
          cur = parsePayload(next.sub)
        }
        const act = describeList(cur.effects, false, 1, true) || 'explode'
        const when = p.flight.apex ? (e.n === 1 ? ' at its peak' : ' at their peak') : ''
        return `${head} that ${e.n === 1 ? 'splits' : 'split'} ${stages === 1 ? 'again' : `again over ${stages} stages`}${when}, and the pieces ${act}`
      }
      if ((what === 'explode' || what === 'explodes' || what === 'burst' || what === 'bursts') && !p.flight.apex) return e.n === 1 ? `${verb} ${article(`explosive ${noun}`)} ${where}` : `${verb} ${e.n} explosive ${noun} ${where}`
      return p.flight.apex ? `${head}, which at ${e.n === 1 ? 'its' : 'their'} peak ${what}` : `${head} that ${what}`
    }
    case 'pellets':
      return `scatters ${e.n} ${PELLET[e.kind]}`
    case 'flow':
      return FLOW[e.kind] + (e.coat && e.coat !== 'dirt' && e.kind !== 'goo' ? `, leaving ${MAT[e.coat]}` : '')
    case 'build':
      return BUILD[e.shape](MAT[e.mat])
    case 'cut':
      return CUT[e.shape]
    case 'zap':
      return `${e.style === 'zap' ? 'zaps' : 'lasers'} ${onMe ? 'the enemy' : 'the nearest tank'} in range${e.n > 1 ? ` ${times(e.n)}` : ''}`
    case 'beam': {
      const kind = e.style === 'zap' ? 'lightning bolt' : 'laser beam'
      const cut = e.pierce || e.r > 12
      if (e.n > 1) return `fires ${e.n} ${kind.replace('beam', 'beams').replace('bolt', 'bolts')} along your aim, which ${cut ? 'cut through terrain' : 'stop at terrain'}`
      return `fires a ${kind} along your aim, which ${cut ? 'cuts through terrain' : 'stops at terrain'}`
    }
    case 'shove':
      return SHOVE[e.mode]
    case 'pull':
      return `creates a vortex that drags tanks in for ${secs(e.life)}`
    case 'cloud':
      return `leaves a ${e.drift >= 0.5 ? 'drifting' : 'lingering'} ${e.d > 0 ? 'damaging ' : ''}cloud for ${secs(e.life)}`
    case 'turret':
      return `${e.hover > 30 ? 'deploys a hovering turret' : 'deploys a turret'} that fires ${e.n} ${TURRET[e.kind]}${e.kind === 'flame' || e.kind === 'spray' ? '' : ' at tanks in range'}`
    case 'swarm':
      return `unleashes ${e.n} ${e.ghost ? 'phasing ' : ''}homing drones`
    case 'strike': {
      const what = { lightning: ['lightning strike', 'lightning strikes'], laser: ['laser strike', 'laser strikes'], meteor: ['meteor', 'meteors'], missile: ['homing missile', 'homing missiles'] }[e.kind]
      return `calls down ${e.n === 1 ? article(what[0]) : `${e.n} ${what[1]}`} from the sky`
    }
    case 'orbit':
      return `sends ${e.n} orbs spiraling outward before they explode`
    case 'jump':
      return e.hop > 1 ? `makes your tank hop ${e.back ? 'backward' : 'forward'} ${times(e.hop)}` : `launches your tank ${e.back ? 'backward' : 'along your aim'}`
    case 'dash':
      return `drives your tank forward up to ${num(e.f)} and rams the enemy`
    case 'lift':
      return e.who === 'me' ? 'lifts your tank on a metal pillar' : e.who === 'foe' ? 'lifts the enemy on a dirt pillar' : 'lifts both tanks on dirt pillars'
    case 'sink':
      return 'drops a nearby tank into a pit'
    case 'stick':
      return 'smears glue around a nearby tank'
    case 'roar':
      return `shakes the ground with ${e.n} quakes that jolt every tank nearby`
    case 'wait':
      return ''
    case 'field':
      return `${FIELD[e.mode]} for ${secs(e.life)}`
    case 'trace':
      return `fires ${e.n} harmless ${e.line ? 'straight-flying ' : ''}tracers that mark where nearby angles land`
    case 'chaos':
      return e.n > 1 ? `triggers ${e.n} random surprise effects` : 'triggers a random surprise effect'
    case 'onHit':
      return `${describeList(e.fx, onMe, 2)} on a direct hit`
    case 'my':
      const one = e.fx.length === 1 ? e.fx[0] : null
      if (one && (one.op === 'burst' || one.op === 'zap' || one.op === 'lift' || one.op === 'jump')) return describe(one, true)
      if (one?.op === 'safe') return 'sets off a blast around your tank that spares you'
      return `${describeList(e.fx, true, 2)} around your tank`
    case 'foe':
      return e.fx.every((x) => x.op === 'lift') ? describeList(e.fx) : `${describeList(e.fx, false, 2)} on the enemy`
    case 'repeat': {
      const x = e.fx[0]
      if (e.fx.length === 1) {
        if (x.op === 'flow') return describe(x)
        if (x.op === 'burst') return describe({ ...x, n: x.n * e.n }, onMe)
        if (x.op === 'strike') return describe({ ...x, n: x.n * e.n })
        if (x.op === 'zap') return describe({ ...x, n: x.n * e.n }, onMe)
        if (x.op === 'blast' && x.d > 0) return `${x.carve ? 'explodes' : 'bursts'} ${times(e.n)}`
        if (x.op === 'my') {
          const inner = x.fx[0]
          if (x.fx.length === 1 && (inner.op === 'burst' || inner.op === 'zap')) return describe({ ...x, fx: [inner.op === 'burst' ? { ...inner, n: inner.n * e.n } : { ...inner, n: inner.n * e.n }] })
        }
      }
      return `${describeList(e.fx, onMe, 2)} (${times(e.n)})`
    }
    case 'rays':
      return `shoots ${e.n} rays in every direction`
    case 'hammer':
      return `slams the ground ${times(e.n)}`
    case 'exchange':
      return 'swaps the positions of both tanks'
    case 'tether':
      return `tethers a nearby tank and flings it up ${times(e.n)}`
    case 'safe':
      return 'sets off a blast that spares your tank'
    case 'leap':
      return 'flings your tank to that spot'
    case 'rain':
      return `rains down ${e.n} ${{ water: 'drops of water', acid: 'drops of acid', fire: 'drops of fire', snow: 'snowflakes' }[e.kind]}`
    case 'lucky':
      return `has a ${Math.round(e.chance * 100)}% chance of a huge bonus blast`
    default: {
      const never: never = e
      throw new Error(String(never))
    }
  }
}

const BASE: Record<string, string> = { has: 'have', carries: 'carry', pushes: 'push', flashes: 'flash', launches: 'launch', splashes: 'splash', unleashes: 'unleash', tosses: 'toss' }
/** "explodes" becomes "explode" for plural subjects. */
function baseForm(s: string) {
  const [lead, rest] = s.startsWith('later ') ? ['later ', s.slice(6)] : ['', s]
  return lead + rest.replace(/^\w+/, (v) => BASE[v] ?? v.replace(/s$/, ''))
}

function describeList(list: Effect[], onMe = false, max = 4, many = false): string {
  const parts: string[] = []
  let delay = 0
  let blasts = 0
  const flush = () => {
    if (blasts > 1) parts[parts.length - 1] = `explodes ${times(blasts)}`
    blasts = 0
  }
  for (const [k, e] of list.entries()) {
    if (e.op === 'wait') {
      delay += e.t
      continue
    }
    if (e.op === 'blast' && e.d > 0 && e.carve) {
      if (blasts) {
        blasts++
        delay = 0
        continue
      }
      parts.push((delay >= 20 ? 'later ' : '') + describe(e, onMe))
      blasts = 1
      delay = 0
      continue
    }
    flush()
    if (e.op === 'burst' && parts.length && k > 0) {
      const prev = list[k - 1]
      if (prev.op === 'burst' && prev.pat === e.pat && describeList(parsePayload(prev.sub).effects) === describeList(parsePayload(e.sub).effects) && flightAdjs(parsePayload(prev.sub).flight).join() === flightAdjs(parsePayload(e.sub).flight).join()) {
        parts[parts.length - 1] = describe({ ...prev, n: prev.n + e.n }, onMe)
        continue
      }
    }
    const t = describe(e, onMe)
    if (t) parts.push((delay >= 20 && parts.length ? 'later ' : '') + t)
    delay = 0
  }
  flush()
  const shown = [...new Set(parts)].slice(0, max)
  return join(many ? shown.map(baseForm) : shown)
}

function flightHead(f: Flight): string {
  const [one, many] = shellNoun(f)
  const n = f.n
  const line = f.kind === 'line'
  let s: string
  if (f.kind === 'sky') s = `drops ${n === 1 ? article(one) : `${n} ${many}`} from the sky onto the enemy`
  else if (f.kind === 'under') s = 'burrows up from beneath the enemy'
  else if (n === 1) s = line ? `fires ${article(one)} straight ahead` : `lobs ${article(one)}`
  else {
    const how = f.line ? 'in a stacked row' : f.spread >= 1 ? 'in a spread' : f.range ? 'across staggered ranges' : f.jitter >= 3 ? 'in a loose spray' : ''
    const when = f.gap > 0 ? (f.gap <= 3 ? 'rapidly ' : 'steadily ') : ''
    s = `${when}fires ${n} ${many}${how ? ` ${how}` : ''}${line ? ' along straight paths' : ''}`
  }
  const v = (single: string, multi: string) => (n === 1 ? single : multi)
  const moves: string[] = []
  if (!line && f.kind !== 'under' && (f.g <= 0.6 || f.drag)) moves.push(v('floats gently', 'float gently'))
  if (f.speed >= 1.3 && f.kind === 'arc') moves.push(v('flies fast', 'fly fast'))
  if (f.wobble >= 1.5) moves.push(v('wobbles', 'wobble'))
  if (f.home) moves.push(v('homes in on the enemy', 'home in on the enemy'))
  if (f.drop) moves.push(v('drops straight down over a tank', 'drop straight down over a tank'))
  if (f.pierce) moves.push(v('pierces terrain', 'pierce terrain'))
  else if (f.ghost) moves.push(v('phases through terrain', 'phase through terrain'))
  if (f.wrap) moves.push(v('wraps around the map edges', 'wrap around the map edges'))
  else if (f.walls) moves.push(v('ricochets off the map edges', 'ricochet off the map edges'))
  if (f.bounce && !f.ghost && !f.pierce) moves.push(`${v('bounces', 'bounce')} ${f.bounce > 1 ? `up to ${f.bounce} times` : 'once'}`)
  if (f.dig !== 'none' && f.kind !== 'under') {
    const way = { straight: 'straight through the ground', arc: 'downward in a curve', seek: 'underground toward the enemy', down: 'straight down into the ground' }[f.dig]
    moves.push(`${v('burrows', 'burrow')} ${way}`)
  }
  if (f.roll !== 'none') {
    const way = { fwd: 'forward', back: 'backward', down: 'downhill' }[f.roll]
    moves.push(`${f.through ? v('plows', 'plow') : v('rolls', 'roll')} ${way} along the ground`)
  }
  if (!moves.length) return s
  return `${s}${n === 1 && !line && f.kind === 'arc' ? ' that' : ','} ${n === 1 && !line && f.kind === 'arc' ? join(moves) : `and ${n === 1 ? 'it' : 'they'} ${join(moves)}`}`
}

function triggerOf(f: Flight): string {
  const it = f.n === 1 ? 'it' : 'each one'
  if (f.direct) return f.fuse ? `On a direct hit or after ${secs(f.fuse)}, ${it}` : `Only on a direct hit, ${it}`
  if (f.prox) return `On impact or near a tank, ${it}`
  if (f.apex) return `At the top of its arc, ${it}`
  if (f.air) return `Just above the ground, ${it}`
  if (f.kind === 'under' || f.dig !== 'none') return `After digging, ${it}`
  if (f.roll !== 'none') return `On reaching a tank or after ${secs(f.rollTime)}, ${it}`
  if (f.fuse) return `On contact or after ${secs(f.fuse)}, ${it}`
  if (f.ghost && !f.pierce) return `On hitting a tank, ${it}`
  if (f.bounce && !f.pierce) return `On its last landing or a tank hit, ${it}`
  return `On impact, ${it}`
}

function specAbout(spec: Spec): string {
  const f = spec.flight
  const first = spec.effects[0]
  const pre = spec.before.length ? describeList(spec.before, true) : ''
  if (f.kind === 'self' || f.kind === 'target') {
    const body = describeList(spec.effects, false, 5)
    const lead = f.kind === 'self' ? 'Activates right at your tank' : 'Strikes the enemy directly'
    const again = f.kind === 'self' && f.n > 1 ? ` (${times(f.n)})` : ''
    return `${pre ? `${cap(pre)} and ${baseForm(lead)}` : lead}. It ${body}${again}.`
  }
  if (first && (first.op === 'beam' || first.op === 'trace')) {
    const body = describeList(spec.effects, false, 4) + (f.n > 1 ? ` (${times(f.n)})` : '')
    return pre ? `${cap(pre)} and ${body}.` : `${cap(body)}.`
  }
  const launch = pre ? `${cap(pre)} and ${flightHead(f)}` : cap(flightHead(f))
  const impact = describeList(spec.effects) || 'fizzles'
  const extra: string[] = []
  const it = f.n === 1 ? 'it' : 'each one'
  if (f.every && f.trail.length) extra.push(`As it travels, ${it} repeatedly ${describeList(f.trail, false, 2)}`)
  if (f.onBounce.length && f.bounce && !f.ghost && !f.pierce) {
    const b = describeList(f.onBounce, false, 2)
    extra.push(extra.length ? `on each bounce ${b}` : `On each bounce ${it} ${b}`)
  }
  if (extra.length) {
    const lead = extra.join(' and ')
    const again = lead.endsWith(impact) ? `${impact} once more` : impact
    return `${launch}. ${lead}, and finally ${again}.`
  }
  const trigger = triggerOf(f)
  if (trigger.startsWith('On impact') && impact === 'explodes' && !launch.includes(' that') && !launch.includes(',')) {
    return `${launch}${f.n === 1 ? ' that explodes on impact' : ', each exploding on impact'}.`
  }
  return `${launch}. ${trigger} ${impact}.`
}

/* ---------- Output ---------- */

function terrainText(a: Acc) {
  const carve = [...a.carve]
  if (a.crater > 0) carve.unshift(`${num(a.crater)}-radius crater`)
  const c = carve.slice(0, 2).join(', ')
  const b = a.build.slice(0, 2).join(', ')
  if (c && b) return `Carves: ${c}. Builds: ${b}`
  if (c) return `Carves: ${c}`
  if (b) return `Builds: ${b}`
  return 'Leaves terrain intact'
}

function finish(a: Acc, about: string, launch: string, launchN: number): WeaponInfo {
  // "No crater" only matters when the weapon never carves.
  if (a.crater > 0 || a.carve.length || a.build.length) a.tags.delete('No crater')
  if (a.hits > 1 && !a.children.size && launchN === 1 && ![...a.tags].some((t) => t === 'Cloud' || t === 'Pulls')) a.tag('Multi-hit')
  if (a.tags.size === 0) a.tag(a.hi ? 'Explosive' : 'Utility')
  if (launchN > 1 && !a.tags.has('Spread')) a.tag('Volley')
  const kids = [...a.children.entries()]
  const kidText = kids
    .slice(0, 2)
    .map(([k, v]) => plural(v, k))
    .join(' + ')
  const shots = kidText ? (launch ? `${launch} → ${kidText}` : kidText) : a.hits > launchN && a.hits > 1 ? `${launch ? `${launch} → ` : ''}${a.hits} hits` : launch || 'Instant'
  const notes = [...a.open]
  let total = a.sum.toLocaleString('en-US')
  let totalNote = a.sum ? (a.hits > 1 ? 'if all hits land' : 'on a full hit') : 'no damage'
  if (a.random && !a.sum) {
    total = 'Varies'
    totalNote = 'random effect'
  } else if (notes.length) {
    total = a.sum ? `${total}+` : 'Varies'
    totalNote = `plus ${notes[0]}`
  }
  const perHit = a.hi ? (a.lo === a.hi ? num(a.hi) : `${num(a.lo)}–${num(a.hi)}`) : a.random ? 'Varies' : '0'
  const radius = a.blast ? num(a.blast) : a.reach ? num(a.reach) : 'None'
  return {
    about,
    perHit,
    total,
    totalNote,
    radiusLabel: a.blast || radius === 'None' ? 'Blast radius' : 'Effect reach',
    radius,
    terrain: a.random && !a.crater && !a.carve.length && !a.build.length ? 'Varies' : terrainText(a),
    shots,
    tags: [...a.tags].slice(0, 7),
  }
}

function specInfo(spec: Spec): WeaponInfo {
  const a = new Acc()
  const f = spec.flight
  const first = spec.effects[0]
  effects(a, spec.before, 1, 0)
  let launch = ''
  let n = f.n
  if (f.kind === 'self') {
    a.tag('Self-cast')
    effects(a, spec.effects, n, 0)
  } else if (f.kind === 'target') {
    a.tag('Targets foe')
    n = 1
    effects(a, spec.effects, 1, 0)
  } else if (first && (first.op === 'beam' || first.op === 'trace')) {
    effects(a, spec.effects, n, 0)
    launch = first.op === 'beam' ? plural(first.n * n, 'beam') : plural(first.n * n, 'tracer')
  } else {
    if (f.kind === 'under') n = 1
    if (f.kind === 'line') a.tag('Straight shot')
    if (f.kind === 'under') a.tag('Burrowing')
    if (f.kind === 'sky') a.tag('Airstrike')
    const fl = f.kind === 'under' ? { ...f, dig: 'straight' as const, digR: f.digR + 4 } : f
    payload(a, fl, spec.effects, n, 0)
    const [one, many] = shellNoun(f)
    launch = plural(n, one, many)
  }
  return finish(a, specAbout(spec), launch, n)
}

/* ---------- Core weapons (see sim.ts) ---------- */

function classicInfo(d: WeaponDef): WeaponInfo {
  const a = new Acc()
  const r = d.radius
  const dmg = d.damage
  const c = d.count
  const out = (about: string, tags: string[], launch = '1 shell', n = 1) => {
    tags.forEach((t) => a.tag(t))
    return finish(a, about, launch, n)
  }
  switch (d.kind) {
    case 'shell':
      a.boom(dmg, r, 1)
      return out(d.id === 'big-shot' ? 'Lobs a large bomb that explodes on impact. Its wide blast covers a lot of ground with modest damage.' : 'Lobs a single shell that explodes on impact. It deals steady damage and leaves a medium crater.', ['Explosive'])
    case 'spread':
      a.boom(dmg, r, c)
      return out(`Fires ${c} shells at once in a ${c === 3 ? 'tight' : 'wide'} spread. Each one explodes where it lands.`, ['Spread'], `${c} shells`, c)
    case 'jackhammer':
      a.boom(dmg, r, c)
      a.child('slam', c)
      return out(`Lobs a bomb that explodes on impact and hops straight back up. It pounds the same spot ${c} times.`, ['Multi-hit', 'Digs'], '1 bomb')
    case 'heatseeker':
      a.boom(dmg, r, 1)
      return out('Fires a missile that locks on when it flies within 170 of the enemy. It then steers into the target and explodes.', ['Homing'], '1 missile')
    case 'tracer':
      return out(`Fires ${c} harmless tracers spread 3° apart. Where each lands is marked so you can correct your next shot's angle.`, ['Aim aid'], `${c} tracers`, 1)
    case 'piledriver':
      a.boom(dmg, r, c)
      a.child('blast', c)
      return out(`Lobs a bomb that sets off ${c} small explosions straight down. The shaft lets a tank above it drop lower.`, ['Burrowing', 'Digs'], '1 bomb')
    case 'dirtmover':
      a.dig('up to 310 long cone')
      return out('Clears a widening cone of dirt along your aim, reaching 90 to 310 depending on power. It deals no damage and frees a buried tank.', ['Digs', 'Self-cast'], '', 1)
    case 'crazyivan':
      a.boom(dmg, r, c + 1)
      a.child('spark', c)
      return out(`Fires a missile that bursts near a tank or on impact. ${c} wild sparks wander through the air and ground before they explode.`, ['Proximity', 'Splits', 'Phasing'], '1 missile')
    case 'spider':
      a.boom(dmg, r, c)
      a.child('spark', c)
      return out(`Lobs a spider that bursts into a web on impact. The web sprays ${c} sparks at the nearest tank, which may be yours.`, ['Seeks', 'Splits'])
    case 'sniper':
      a.hit(dmg, 1)
      return out('Fires a fast, flat bullet that only scores on a direct hit. A hit deals full damage and throws the tank hard.', ['Direct hit', 'Knockback'], '1 bullet')
    case 'magicwall':
      a.fill('180 high dirt wall')
      return out('Lobs a charge that grows a tall dirt wall where it lands. Use it for cover or to block a shot.', ['Builds'])
    case 'dirtslinger':
      a.fill('a V-shaped splash of dirt')
      return out('Lobs a charge that splashes dirt upward in a V. The dirt can bury a tank or block its path.', ['Builds'])
    case 'zapper':
      a.area(dmg, 110, 1)
      a.lo = 10
      a.crater = r
      return out('Fires a charged shell that zaps a tank it passes within 110 of. If it never zaps, its landing blast deals up to 10 instead.', ['Zap', 'Proximity'])
    case 'napalm':
      a.boom(8, 14, 1)
      a.hit(dmg, c, true)
      a.open.add('burning flames')
      a.child('flame', c)
      return out(`Lobs a canister that bursts into ${c} flames. The flames run downhill and keep burning any tank they touch.`, ['Flows', 'Burning'], '1 bomb')
    case 'hail':
      a.hit(dmg, c)
      a.child('pellet', c)
      return out(`Lobs a canister that opens above the ground. ${c} ice pellets bounce and slide along the terrain, each scoring one hit.`, ['Airburst', 'Pellets', 'Bouncing'], '1 bomb')
    case 'groundhog':
      a.boom(dmg, r, 1)
      a.dig('6 tunnel')
      return out('Lobs a digger that tunnels straight through the ground. It explodes when it breaks out the other side or hits a tank.', ['Burrowing'], '1 worm')
    case 'worm':
      a.boom(dmg, r, 1)
      a.dig('6 tunnel')
      return out('Lobs a worm that burrows into the ground and curls as it digs. It explodes when it resurfaces or hits a tank.', ['Burrowing'], '1 worm')
    case 'homingworm':
      a.boom(dmg, r, 1)
      a.dig('5 tunnel')
      return out('Lobs a worm that digs toward a point beneath the enemy. It then rises straight up and explodes under them.', ['Burrowing', 'Homing'], '1 worm')
    case 'skipper':
      a.boom(dmg, r, 1)
      return out(`Fires a shell that bounces off the ground up to ${c} times. It explodes after its last bounce or on touching a tank.`, ['Bouncing'])
    case 'chain':
      a.boom(dmg + 6, r + 6, 1)
      a.boom(dmg, r, c)
      a.child('blast', c)
      return out(`Lobs a shell that explodes on impact. ${c} more explosions then cascade around that spot.`, ['Chain', 'Multi-hit'])
    case 'pineapple':
      a.boom(dmg, r, c)
      a.child('shard', c)
      return out(`Lobs a bomb that bursts near a tank or on impact. ${c} tiny blasts spray toward the nearest tank.`, ['Proximity', 'Splits', 'Seeks'], '1 bomb')
    case 'firecracker':
      a.boom(dmg, r, c * 2 + 1)
      a.child('blast', c * 2)
      return out(`Lobs a shell that explodes on impact. ${c} more explosions march out along the ground in each direction.`, ['Chain', 'Multi-hit'])
    case 'homingmissile':
      a.boom(dmg, r, 1)
      return out('Fires a missile that drops straight down when it passes over a tank. It will drop on your own tank too, so aim away from it.', ['Overhead drop'], '1 missile')
    case 'dirtball':
      a.fill(`${r}-radius ball of dirt`)
      return out('Lobs a charge that swells into a solid ball of dirt where it lands. It buries tanks or fills craters.', ['Builds'])
    case 'tommygun':
      a.boom(dmg, r, c)
      return out(`Fires ${c} small bullets in rapid succession. Each one makes a tiny blast with little knockback.`, ['Rapid fire'], `${c} bullets`, c)
    case 'mountainmover':
      a.boom(0, r, 1)
      return out('Lobs a heavy bomb that wipes out a huge crater of terrain. It deals no damage.', ['Digs'], '1 bomb')
    case 'scatter':
      a.boom(8, 12, 1)
      a.boom(dmg, r, c)
      a.child('shell', c)
      return out(`Lobs a shell that pops on impact and throws ${c} sub-shells upward. Each sub-shell explodes where it lands.`, ['Splits'])
    case 'cruiser':
      a.boom(dmg, r, 1)
      return out(`Lobs a roller that drives along the ground for up to ${secs(150)}. It explodes on a tank, at an obstacle, or when time runs out.`, ['Rolling'])
    case 'pack':
      return specInfo(d.spec!)
    default: {
      const never: never = d.kind
      throw new Error(never)
    }
  }
}

const cache = new Map<string, WeaponInfo>()
export function weaponInfo(d: WeaponDef): WeaponInfo {
  let info = cache.get(d.id)
  if (!info) {
    info = d.spec ? specInfo(d.spec) : classicInfo(d)
    cache.set(d.id, info)
  }
  return info
}
