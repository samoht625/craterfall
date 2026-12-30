import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { MatchController, type OnlineLink } from '../src/client/controller'
import { clampCam, coverScale, shakeCam } from '../src/client/camera'
import type { Cam } from '../src/client/gfx/sky'
import { aiShot, solveAim } from '../src/shared/ai'
import { DEFAULT_OPTIONS, createGame, restore, snapshot, stateHash } from '../src/shared/game'
import { Rng } from '../src/shared/math'
import { ShotSim, playShot } from '../src/shared/sim'
import { H, W, decodeTerrain, generateTerrain, worldRect } from '../src/shared/terrain'

vi.mock('../src/client/audio', () => ({ audio: { play: () => {}, sound: () => {}, explode: () => {} }, panAt: () => 0 }))

const flats = { ...DEFAULT_OPTIONS, terrain: 'flats' as const }
const views: [number, number][] = [[430, 592], [466, 480], [951, 549], [1280, 626], [844, 314], [560, 702]]

function expectInBounds(c: Cam) {
  expect(Number.isFinite(c.scale + c.ox + c.oy)).toBe(true)
  expect(c.scale).toBeGreaterThanOrEqual(coverScale(c.cw))
  expect(c.ox).toBeLessThanOrEqual(0)
  expect(c.ox + W * c.scale).toBeGreaterThanOrEqual(c.cw - 1e-6)
  expect(c.oy + H * c.scale).toBeGreaterThanOrEqual(c.ch - 1e-6)
}

describe('camera bounds', () => {
  it('keeps every view inside the battlefield', () => {
    const rng = new Rng(9)
    for (const [cw, ch] of views) {
      for (let i = 0; i < 200; i++) {
        const c = clampCam({ scale: rng.range(-1, 3), ox: rng.range(-3000, 3000), oy: rng.range(-3000, 3000), cw, ch })
        expectInBounds(c)
        expectInBounds(shakeCam(c, rng.range(-8, 8), rng.range(-8, 8), 6))
      }
    }
  })

  it('recovers from invalid values', () => {
    for (const bad of [NaN, Infinity, -Infinity, 0, -2]) expectInBounds(clampCam({ scale: bad, ox: NaN, oy: Infinity, cw: 430, ch: 592 }))
  })
})

describe('terrain bounds', () => {
  it('ignores invalid craters and dirty rectangles', () => {
    const t = generateTerrain('flats', new Rng(1))
    t.dirty = null
    const before = t.count()
    t.carve(NaN, 400, 20)
    t.fill(100, 100, NaN)
    t.coat(Infinity, 400, 10, 4)
    t.clearRect(NaN, 0, 10, 10)
    t.fillRect(50, 400, 10, 420)
    t.mark(0, 0, NaN, 10)
    expect(t.dirty).toBeNull()
    expect(t.count()).toBe(before)
    expect(t.carve(0, H - 10, 30)).toBeGreaterThan(0)
    expect(worldRect(10, 0, 5, 10)).toBeNull()
    expect(t.dirty!.x0).toBe(0)
    expect(t.dirty!.y1).toBe(H - 1)
  })

  it('stops on truncated terrain data', () => {
    expect(decodeTerrain(btoa(String.fromCharCode(1, 200))).length).toBe(W * H)
  })
})

describe('runaway shots', () => {
  const ids = ['repeater', 'sky-strike', 'bombardment', 'dive-bomb', 'railgun', 'laser-tracer', 'x-ray-cannon', 'sniper-rifle', 'bumper-bowling', 'fireball']
  const base = snapshot(createGame(4, flats, ['A', 'B'], [[], []], true))
  it('end well before the tick limit', () => {
    for (const id of ids) {
      const s = restore(base)
      const aim = solveAim(s, 0)
      for (const shot of [{ weapon: id, angle: aim.angle, power: aim.power }, { weapon: id, angle: 88, power: 100 }]) {
        const sim = playShot(restore(base), shot)
        expect(sim.done, id).toBe(true)
        expect(sim.tick, id).toBeLessThan(900)
      }
    }
  })
})

describe('turn handoff', () => {
  beforeAll(() => {
    const g = globalThis as Record<string, unknown>
    g.window = globalThis
    g.document = { hidden: false }
  })
  afterEach(() => vi.useRealTimers())

  const make = (ids: string[]) => createGame(6, flats, ['A', 'B'], [[...ids], [...ids]])
  const play = (c: MatchController) => {
    let n = 0
    while (c.sim && n++ < 2000) c.tick()?.events.splice(0)
    expect(c.sim).toBeNull()
  }

  it('passes the turn after direct, multi and carving hits', () => {
    const c = new MatchController(make(['single-shot', '5-shot', 'mountain-mover', 'big-shot', 'repeater', '3-shot']))
    for (let i = 0; i < 6; i++) {
      const seat = c.state.turn
      const shot = aiShot(c.state, 10, new Rng(i))
      c.selectWeapon(shot.weapon)
      c.setAim(shot.angle, shot.power)
      c.fire()
      const sim = c.sim!
      play(c)
      if (i === 0) expect(sim.total).toBeGreaterThan(0)
      expect(c.state.turn).toBe(1 - seat)
      expect(c.canAct).toBe(true)
    }
    c.dispose()
  })

  it('moves on when a shot fails mid-flight', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const c = new MatchController(make(['single-shot', '5-shot']))
    c.fire()
    c.sim!.entities[0].update = () => {
      throw new Error('boom')
    }
    play(c)
    expect(c.state.turn).toBe(1)
    err.mockRestore()
  })

  it('lets the CPU answer and returns to Player 1', () => {
    vi.useFakeTimers()
    const c = new MatchController(make(['single-shot', '5-shot']), 5)
    c.fire()
    play(c)
    expect(c.state.turn).toBe(1)
    vi.advanceTimersByTime(3000)
    expect(c.sim).not.toBeNull()
    play(c)
    expect(c.state.turn).toBe(0)
    c.dispose()
  })

  it('keeps online seats in step', () => {
    vi.useFakeTimers()
    const server = make(['single-shot', '5-shot', 'pile-driver'])
    const link = (seat: 0 | 1): OnlineLink => ({ seat, fire: () => {}, move: () => {}, aim: () => {} })
    const a = new MatchController(restore(snapshot(server)), null, link(0))
    const b = new MatchController(restore(snapshot(server)), null, link(1))
    for (let i = 0; i < 4; i++) {
      const me = i % 2 ? b : a
      const shot = aiShot(server, 10, new Rng(i))
      me.selectWeapon(shot.weapon)
      me.setAim(shot.angle, shot.power)
      me.fire()
      expect(me.pending).toBe(true)
      const before = stateHash(server)
      new ShotSim(server, shot, false).run()
      const after = stateHash(server)
      const snap = snapshot(server)
      a.remoteShot(shot, before, after, snap)
      b.remoteShot(shot, before, after, snap)
      play(a)
      b.skip()
      for (const c of [a, b]) {
        expect(stateHash(c.state)).toBe(after)
        expect(c.pending).toBe(false)
      }
      expect((i % 2 ? a : b).canAct).toBe(true)
    }
    a.fire()
    expect(a.pending).toBe(true)
    vi.advanceTimersByTime(9000)
    expect(a.canAct).toBe(true)
    a.dispose()
    b.dispose()
  })
})
