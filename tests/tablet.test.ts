import { describe, expect, it } from 'vitest'
import { Drag, primary } from '../src/client/pointer'
import { tabletLayout, tabletScale } from '../src/client/viewport'

const press = (pointerId: number, pointerType = 'touch', isPrimary = true, button = 0) => ({ pointerId, pointerType, isPrimary, button })

describe('iPad layouts', () => {
  it('gives every full-screen iPad its own layout', () => {
    for (const [short, long] of [[744, 1133], [820, 1180], [834, 1210], [1032, 1376]]) {
      expect(tabletLayout(short, long)).toBe('tall')
      expect(tabletLayout(long, short)).toBe('wide')
    }
  })

  it('fits Split View, Slide Over and Stage Manager windows', () => {
    expect(tabletLayout(678, 1024)).toBe('tall')
    expect(tabletLayout(320, 744)).toBe('compact')
    expect(tabletLayout(375, 1000)).toBe('compact')
    expect(tabletLayout(960, 640)).toBe('wide')
    expect(tabletLayout(800, 500)).toBe('base')
  })

  it('keeps the interface scale within bounds', () => {
    expect(tabletScale('wide', 1376, 1012)).toBe(1.25)
    expect(tabletScale('tall', 560, 600)).toBe(0.88)
    expect(tabletScale('compact', 375, 1000)).toBe(1)
  })
})

describe('Drag', () => {
  it('stays with the first finger', () => {
    const d = new Drag()
    expect(d.start(press(1))).toBe(true)
    expect(d.start(press(2, 'touch', false))).toBe(false)
    d.end(press(2, 'touch', false))
    expect(d.owns(press(1))).toBe(true)
    d.end(press(1))
    expect(d.active).toBe(false)
  })

  it('lets a pencil take over from a palm', () => {
    const d = new Drag()
    d.start(press(1))
    expect(d.start(press(2, 'pen'))).toBe(true)
    expect(d.start(press(3))).toBe(false)
    expect(d.owns(press(2, 'pen'))).toBe(true)
  })

  it('ignores secondary clicks', () => {
    expect(primary(press(1, 'mouse', true, 2))).toBe(false)
    expect(new Drag().start(press(1, 'mouse', true, 2))).toBe(false)
    expect(new Drag().start(press(1, 'mouse'))).toBe(true)
  })
})
