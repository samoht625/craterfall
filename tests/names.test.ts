import { describe, expect, it } from 'vitest'
import { DEFAULT_OPTIONS, createDraft, createGame, draftRandom, restore, snapshot } from '../src/shared/game'
import { localNames } from '../src/shared/protocol'

describe('localNames', () => {
  it('uses both custom names in Pass & Play', () => {
    expect(localNames('local', ' Ada ', 'Grace', 5)).toEqual(['Ada', 'Grace'])
  })

  it('falls back to the default Pass & Play names', () => {
    expect(localNames('local', '', '  ', 5)).toEqual(['Player 1', 'Player 2'])
  })

  it('keeps the fixed opponent names in other modes', () => {
    expect(localNames('cpu', 'Ada', 'Grace', 7)).toEqual(['Ada', 'CPU 7'])
    expect(localNames('practice', 'Ada', 'Grace', 7)).toEqual(['Ada', 'Target'])
  })

  it('carries both names into the match state', () => {
    const d = createDraft(42)
    draftRandom(d)
    const s = createGame(42, DEFAULT_OPTIONS, localNames('local', 'Ada', 'Grace', 5), d.picks)
    expect(s.tanks.map((t) => t.name)).toEqual(['Ada', 'Grace'])
    expect(restore(snapshot(s)).tanks.map((t) => t.name)).toEqual(['Ada', 'Grace'])
  })
})
