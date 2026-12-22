import { describe, expect, it } from 'vitest'

import { nextRowIndex } from './rowNav'

describe('row keyboard navigation', () => {
  it('moves within bounds', () => {
    expect(nextRowIndex('ArrowDown', 0, 3)).toBe(1)
    expect(nextRowIndex('ArrowDown', 2, 3)).toBe(2)
    expect(nextRowIndex('ArrowUp', 0, 3)).toBe(0)
    expect(nextRowIndex('Home', 2, 3)).toBe(0)
    expect(nextRowIndex('End', 0, 3)).toBe(2)
    expect(nextRowIndex('a', 0, 3)).toBeNull()
    expect(nextRowIndex('ArrowDown', 0, 0)).toBeNull()
  })

  it('j/k only move when power mode is on', () => {
    expect(nextRowIndex('j', 0, 3)).toBeNull()
    expect(nextRowIndex('k', 1, 3)).toBeNull()
    expect(nextRowIndex('j', 0, 3, true)).toBe(1)
    expect(nextRowIndex('k', 1, 3, true)).toBe(0)
  })
})
