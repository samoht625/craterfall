import { describe, expect, it } from 'vitest'
import { weaponInfo } from '../src/shared/weaponinfo'
import { WEAPONS, weapon } from '../src/shared/weapons'

describe('weapon cards', () => {
  it('describes every weapon in one or two sentences', () => {
    for (const d of WEAPONS) {
      const i = weaponInfo(d)
      const sentences = i.about.split(/(?<=\.)\s+(?=[A-Z0-9])/).length
      expect(sentences, d.id).toBeLessThanOrEqual(2)
      expect(i.about, d.id).toMatch(/\.$/)
      expect(JSON.stringify(i), d.id).not.toMatch(/undefined|NaN|Infinity/)
      expect(i.tags.length, d.id).toBeGreaterThan(0)
    }
  })

  it('reports the real damage parameters', () => {
    expect(weaponInfo(weapon('3-shot'))).toMatchObject({ perHit: '26', total: '78', radius: '24' })
    expect(weaponInfo(weapon('nuke'))).toMatchObject({ perHit: '30–40', total: '140', radius: '50' })
  })
})
