import { describe, expect, it } from 'vitest'
import { aiShot, solveAim } from '../src/shared/ai'
import { BIOME_THEMES, DEFAULT_OPTIONS, MAX_MOVES, VOLLEYS, createDraft, createGame, draftDone, draftPick, draftRandom, freshSeed, isBuried, moveTank, restore, sanitizeOptions, snapshot, stateHash, tankCenter, teamPairFor, themeFor, validateShot, winner, type GameState } from '../src/shared/game'
import { Rng } from '../src/shared/math'
import { ShotSim, playShot } from '../src/shared/sim'
import { EMPTY, H, TERRAIN_PRESETS, TERRAIN_PROFILES, W, generateTerrain, terrainProfile } from '../src/shared/terrain'
import { ORIGINAL_WEAPONS, PACKS, WEAPONS, packWeapons, weapon } from '../src/shared/weapons'

const flats = { ...DEFAULT_OPTIONS, terrain: 'flats' as const, randomWind: false, variety: false }

function game(seed = 42, opts = flats): GameState {
  const d = createDraft(seed)
  draftRandom(d)
  return createGame(seed, opts, ['A', 'B'], d.picks)
}

function practice(seed = 7): GameState {
  return createGame(seed, flats, ['A', 'B'], [[], []], true)
}

describe('terrain and physics', () => {
  it('generates every preset deterministically', () => {
    for (const p of TERRAIN_PRESETS) {
      const a = generateTerrain(p, new Rng(5))
      const b = generateTerrain(p, new Rng(5))
      expect(a.data).toEqual(b.data)
      expect(a.count()).toBeGreaterThan(W * 50)
    }
  })

  it('keeps overhangs above carved tunnels', () => {
    const t = generateTerrain('flats', new Rng(1))
    const top = t.surface(400)
    t.carve(400, top + 40, 15)
    expect(t.solid(400, top + 40)).toBe(false)
    expect(t.solid(400, top + 5)).toBe(true)
    expect(t.data[(top + 40) * W + 400]).toBe(EMPTY)
  })

  it('replays identical shots to identical states', () => {
    const a = game(99, { ...flats, wind: true })
    const b = restore(snapshot(a))
    for (let i = 0; i < 6; i++) {
      const t = a.tanks[a.turn]
      const shot = { weapon: t.weapons[0], angle: a.turn === 0 ? 50 : 130, power: 65 }
      playShot(a, shot)
      playShot(b, shot)
    }
    expect(stateHash(a)).toBe(stateHash(b))
  })

  it('drops undermined tanks straight down', () => {
    const s = practice()
    const t = s.tanks[1]
    const x = t.x
    const y = t.y
    s.terrain.carve(x, y + 20, 30)
    playShot(s, { weapon: 'tracer', angle: 90, power: 10 })
    expect(t.x).toBe(x)
    expect(t.y).toBeGreaterThan(y + 30)
  })

  it('ends projectiles at screen edges and allows arcs above the top', () => {
    const s = practice()
    const sim = new ShotSim(s, { weapon: 'single-shot', angle: 180, power: 100 })
    sim.run()
    expect(sim.explosions).toBe(0)
    const high = new ShotSim(s, { weapon: 'single-shot', angle: 88, power: 100 })
    let minY = H
    while (!high.done) {
      high.step()
      for (const e of high.entities) minY = Math.min(minY, e.y)
    }
    expect(minY).toBeLessThan(0)
    expect(high.explosions).toBe(1)
  })
})

describe('rules and scoring', () => {
  it('drafts 10 weapons each from 20', () => {
    const d = createDraft(3)
    expect(new Set(d.pool).size).toBe(20)
    draftPick(d, d.pool[0])
    expect(d.turn).toBe(1)
    draftRandom(d)
    expect(draftDone(d)).toBe(true)
    expect(d.picks[0]).toHaveLength(VOLLEYS)
    expect(d.picks[1]).toHaveLength(VOLLEYS)
  })

  it('awards points for hits and deducts for self-hits', () => {
    const s = practice()
    const sim = new ShotSim(s, { weapon: 'tracer', angle: 90, power: 5 })
    const c1 = tankCenter(s.tanks[1])
    sim.explode(c1.x, c1.y, 30, 50, { kick: 0 })
    expect(s.tanks[0].score).toBe(50)
    sim.explode(c1.x + 20, c1.y, 30, 50, { kick: 0 })
    const after = s.tanks[0].score
    expect(after).toBeGreaterThan(50)
    expect(after).toBeLessThan(100)
    const c0 = tankCenter(s.tanks[0])
    sim.explode(c0.x, c0.y, 30, 40, { kick: 0 })
    expect(s.tanks[0].score).toBe(after - 40)
    expect(s.tanks[1].score).toBe(0)
  })

  it('penalizes a buried tank that blasts itself out', () => {
    const s = practice()
    const c = tankCenter(s.tanks[0])
    s.terrain.fill(c.x, c.y, 40)
    expect(isBuried(s, 0)).toBe(true)
    playShot(s, { weapon: 'single-shot', angle: 60, power: 60 })
    expect(s.tanks[0].score).toBeLessThan(0)
  })

  it('limits moves and keeps the turn', () => {
    const s = game()
    for (let i = 0; i < MAX_MOVES; i++) expect(moveTank(s, 1)).toBe(true)
    expect(moveTank(s, 1)).toBe(false)
    expect(s.turn).toBe(0)
    expect(s.shots).toBe(0)
  })

  it('ends after 20 shots', () => {
    const s = game(11)
    for (let i = 0; i < VOLLEYS * 2; i++) {
      const t = s.tanks[s.turn]
      playShot(s, { weapon: t.weapons[0], angle: s.turn === 0 ? 60 : 120, power: 50 })
    }
    expect(s.over).toBe(true)
    expect(validateShot(s, { weapon: 'single-shot', angle: 45, power: 50 })).toBeTruthy()
    const w = winner(s)
    if (w !== null) expect(s.tanks[w].score).toBeGreaterThan(s.tanks[1 - w].score)
  })

  it('lets a strong CPU hit the target', () => {
    const s = practice()
    const aim = solveAim(s, 0)
    expect(aim.error).toBeLessThan(15)
    s.tanks[0].weapons = ['single-shot']
    const sim = playShot(s, aiShot(s, 10, new Rng(1)))
    expect(sim.total).toBeGreaterThan(0)
  })
})

describe('weapons', () => {
  it('has the 30 original weapons and the expansion packs', () => {
    expect(ORIGINAL_WEAPONS).toHaveLength(30)
    expect(new Set(WEAPONS.map((w) => w.id)).size).toBe(WEAPONS.length)
    expect(new Set(WEAPONS.map((w) => w.name)).size).toBe(WEAPONS.length)
    expect(new Set(PACKS.map((p) => p.name)).size).toBe(PACKS.length)
    const classic = WEAPONS.filter((w) => PACKS.find((p) => p.id === w.pack)?.era === 'classic')
    expect(classic).toHaveLength(320)
    for (const p of PACKS) expect(packWeapons(p.id)).toHaveLength(p.size)
  })

  it('drafts from the selected packs', () => {
    const d = createDraft(5, ['original'])
    expect(d.pool.every((id) => weapon(id).pack === 'original')).toBe(true)
    const few = createDraft(5, ['nuke'])
    expect(new Set(few.pool).size).toBe(20)
    expect(few.pool.filter((id) => weapon(id).pack === 'nuke')).toHaveLength(5)
  })

  const base = snapshot(practice())
  const aim = solveAim(practice(), 0)
  const aimed = (id: string) => {
    const s = restore(base)
    const before = s.terrain.count()
    const sim = playShot(s, { weapon: id, angle: aim.angle, power: aim.power })
    return { s, sim, delta: s.terrain.count() - before }
  }

  it('fires and resolves every original weapon', () => {
    for (const w of ORIGINAL_WEAPONS) {
      const { sim } = aimed(w.id)
      expect(sim.done, w.id).toBe(true)
      expect(sim.tick, w.id).toBeLessThan(1500)
    }
  })

  it('fires and resolves every expansion weapon', () => {
    const poor: string[] = []
    for (const w of WEAPONS) {
      if (w.kind !== 'pack') continue
      const s = restore(base)
      const sim = playShot(s, { weapon: w.id, angle: aim.angle, power: aim.power })
      if (!sim.done || sim.tick >= 1500) poor.push(w.id)
      for (const t of s.tanks) if (!Number.isFinite(t.x) || !Number.isFinite(t.y) || !Number.isFinite(t.score)) poor.push(w.id)
    }
    expect(poor).toEqual([])
  }, 30000)

  it('behaves distinctly', () => {
    expect(aimed('single-shot').sim.total).toBeGreaterThan(0)
    expect(aimed('big-shot').sim.total).toBeLessThanOrEqual(30)
    expect(aimed('3-shot').sim.explosions).toBe(3)
    const five = new ShotSim(practice(), { weapon: '5-shot', angle: 70, power: 40 })
    expect(five.entities).toHaveLength(5)
    five.run()
    expect(five.explosions).toBe(5)
    expect(aimed('jackhammer').sim.explosions).toBe(5)
    expect(aimed('pile-driver').sim.explosions).toBe(7)
    expect(aimed('tommy-gun').sim.explosions).toBe(16)
    expect(playShot(practice(), { weapon: 'scatter-shot', angle: 60, power: 55 }).explosions).toBe(6)
    expect(aimed('chain-reaction').sim.explosions).toBe(10)
    expect(aimed('firecracker').sim.explosions).toBeGreaterThan(10)
    expect(aimed('spider').sim.explosions).toBe(8)
    expect(aimed('pineapple').sim.explosions).toBe(14)
    expect(aimed('crazy-ivan').sim.explosions).toBe(7)
    for (const id of ['heatseeker', 'zapper', 'homing-missile', 'homing-worm', 'napalm', 'hail-storm', 'cruiser'])
      expect(aimed(id).sim.total, id).toBeGreaterThan(0)
    for (const id of ['dirtball', 'magic-wall', 'dirt-slinger']) {
      const r = aimed(id)
      expect(r.delta, id).toBeGreaterThan(0)
      expect(r.sim.total).toBe(0)
    }
    const mm = aimed('mountain-mover')
    expect(mm.delta).toBeLessThan(-5000)
    expect(mm.sim.total).toBe(0)
    const tr = aimed('tracer')
    expect(tr.s.tanks[0].hints).toHaveLength(5)
    expect(tr.delta).toBe(0)
  })

  it('sniper rifle needs a direct hit', () => {
    const s = practice()
    const miss = playShot(s, { weapon: 'sniper-rifle', angle: 270, power: 50 })
    expect(miss.total).toBe(0)
    s.tanks[0].weapons = ['sniper-rifle']
    const shot = aiShot(s, 10, new Rng(2))
    expect(playShot(s, shot).total).toBe(100)
  })

  it('dirt mover unburies without damage', () => {
    const s = practice()
    const c = tankCenter(s.tanks[0])
    s.terrain.fill(c.x, c.y, 30)
    const sim = playShot(s, { weapon: 'dirt-mover', angle: 90, power: 100 })
    expect(sim.total).toBe(0)
    expect(isBuried(s, 0)).toBe(false)
  })
})

describe('random match defaults', () => {
  it('rolls fresh terrain, background, wind, sides and weapons', () => {
    expect(DEFAULT_OPTIONS.terrain).toBe('random')
    const profiles = new Set<string>()
    const themes = new Set<string>()
    const winds = new Set<boolean>()
    const sides = new Set<boolean>()
    const packs = new Set<string>()
    let seed = 1
    let n = 1
    for (let k = 0; k < 80; k++) {
      const prev = seed
      seed = freshSeed(DEFAULT_OPTIONS, () => (n += 7919), prev)
      expect(terrainProfile('random', seed)).not.toBe(terrainProfile('random', prev))
      expect(themeFor(seed)).not.toBe(themeFor(prev))
      profiles.add(terrainProfile('random', seed))
      themes.add(themeFor(seed))
      const d = createDraft(seed, DEFAULT_OPTIONS.packs)
      for (const id of d.pool) packs.add(weapon(id).pack)
      draftRandom(d)
      const s = createGame(seed, DEFAULT_OPTIONS, ['A', 'B'], d.picks)
      winds.add(s.options.wind)
      sides.add(s.tanks[0].x > s.tanks[1].x)
      for (const t of s.tanks) expect(t.angle < 90).toBe(t.x < W / 2)
      expect(stateHash(restore(snapshot(s)))).toBe(stateHash(s))
    }
    expect(profiles.size).toBe(TERRAIN_PROFILES.length)
    expect(themes.size).toBe(BIOME_THEMES.length)
    expect(winds.size).toBe(2)
    expect(sides.size).toBe(2)
    expect(packs.size).toBe(PACKS.length)
  })

  it('gives each rematch new weapons, wind, colors and positions', () => {
    let n = 11
    const roll = () => (n = (n * 48271) % 2147483647)
    let d = createDraft(roll(), DEFAULT_OPTIONS.packs)
    draftRandom(d)
    let s = createGame(d.seed, DEFAULT_OPTIONS, ['A', 'B'], d.picks)
    for (let k = 0; k < 40; k++) {
      const used = [...d.picks[0], ...d.picks[1]]
      const next = createDraft(freshSeed(DEFAULT_OPTIONS, roll, s.seed), DEFAULT_OPTIONS.packs, used)
      expect(next.pool.some((id) => used.includes(id))).toBe(false)
      draftRandom(next)
      const t = createGame(next.seed, DEFAULT_OPTIONS, ['A', 'B'], next.picks)
      expect(t.wind).not.toBe(s.wind)
      expect(Math.abs(t.wind)).toBeLessThanOrEqual(8)
      expect(teamPairFor(t.seed, DEFAULT_OPTIONS)).not.toBe(teamPairFor(s.seed, DEFAULT_OPTIONS))
      expect(t.tanks[0].x > t.tanks[1].x).not.toBe(s.tanks[0].x > s.tanks[1].x)
      const gap = Math.abs(t.tanks[0].x - t.tanks[1].x)
      expect(gap).toBeGreaterThan(380)
      expect(gap).not.toBe(Math.abs(s.tanks[0].x - s.tanks[1].x))
      d = next
      s = t
    }
    // A short pack list still fills the shop from that pack.
    const first = createDraft(1, ['original']).pool
    const again = createDraft(2, ['original'], first).pool
    expect(new Set(again).size).toBe(20)
    expect(again.every((id) => weapon(id).pack === 'original')).toBe(true)
    expect(again.filter((id) => !first.includes(id))).toHaveLength(10)
  })

  it('keeps explicit choices', () => {
    const o = sanitizeOptions({ ...DEFAULT_OPTIONS, terrain: 'valley', randomWind: false, wind: false, variety: false, packs: ['original'] })
    expect(o).toMatchObject({ terrain: 'valley', wind: false, packs: ['original'] })
    const s = createGame(3, o, ['A', 'B'], [[], []])
    expect(s.tanks[0].x).toBeLessThan(s.tanks[1].x)
    expect(s.wind).toBe(0)
    expect(s.terrain.data).toEqual(generateTerrain('valley', new Rng(3)).data)
  })

  it('rolls the biome from the seed and never takes it from the options', () => {
    expect(BIOME_THEMES).toHaveLength(14)
    for (const id of ['antarctica', 'hawaii', 'redwoods', 'sanfrancisco']) expect(BIOME_THEMES).toContain(id)
    for (const theme of BIOME_THEMES) expect(sanitizeOptions({ ...DEFAULT_OPTIONS, theme })).not.toHaveProperty('theme')
    const seen = new Set<string>()
    for (let seed = 1; seed <= 400; seed++) seen.add(themeFor(seed))
    expect(seen.size).toBe(BIOME_THEMES.length)
  })
})
