import { describe, expect, it } from 'vitest'
import { DamageFeel } from '../src/client/haptics'

function setup() {
  const out: { kind: string; strength: number; at: number }[] = []
  let now = 0
  const feel = new DamageFeel((kind, strength) => out.push({ kind, strength, at: now }))
  const hit = (at: number, points: number, hurting = false) => {
    now = at
    feel.add(points, hurting)
    feel.flush(at)
  }
  return { out, feel, hit }
}

describe('DamageFeel', () => {
  it('plays one pulse per hit, scaled by damage', () => {
    const { out, feel, hit } = setup()
    hit(0, 10)
    feel.reset()
    hit(5000, 40)
    feel.reset()
    hit(10000, 25, true)
    expect(out.map((o) => o.kind)).toEqual(['hit', 'hit', 'hurt'])
    expect(out[1].strength).toBeGreaterThan(out[0].strength)
  })

  it('spaces out and caps the pulses of a multi-hit weapon', () => {
    const { out, hit } = setup()
    for (let t = 0; t < 5000; t += 50) hit(t, 3, true)
    expect(out).toHaveLength(3)
    for (let i = 1; i < out.length; i++) expect(out[i].at - out[i - 1].at).toBeGreaterThanOrEqual(700)
  })

  it('accents a big hit once', () => {
    const { out, feel, hit } = setup()
    hit(0, 80)
    expect(out.map((o) => o.kind)).toEqual(['crit'])
    feel.reset()
    for (let t = 5000; t < 7000; t += 50) hit(t, 15)
    expect(out.slice(1).map((o) => o.kind).slice(0, 2)).toEqual(['hit', 'crit'])
    expect(out.slice(1).filter((o) => o.kind === 'crit')).toHaveLength(1)
    expect(out.slice(1).length).toBeLessThanOrEqual(3)
  })
})
