import { describe, expect, it } from 'vitest'

import { CHORD_TIMEOUT_MS, chordMatches } from './ShortcutListener'

function press(key: string, time: number) {
  return { key, time }
}

describe('chordMatches', () => {
  const steps = [{ key: 'g' }, { key: 'd' }]

  it('matches the buffer tail against the steps, in order', () => {
    const buffer = [press('g', 0), press('d', 100)]
    expect(chordMatches(buffer, steps, 100)).toBe(true)
  })

  it('matches off the tail, ignoring an earlier unrelated press', () => {
    const buffer = [press('x', -500), press('g', 0), press('d', 100)]
    expect(chordMatches(buffer, steps, 100)).toBe(true)
  })

  it('rejects the wrong keys or the wrong order', () => {
    expect(chordMatches([press('d', 0), press('g', 100)], steps, 100)).toBe(
      false,
    )
    expect(chordMatches([press('g', 0), press('x', 100)], steps, 100)).toBe(
      false,
    )
  })

  it('rejects a buffer shorter than the chord', () => {
    expect(chordMatches([press('g', 0)], steps, 0)).toBe(false)
    expect(chordMatches([], steps, 0)).toBe(false)
  })

  it('rejects presses spread further apart than the timeout', () => {
    const tooSlow = [press('g', 0), press('d', CHORD_TIMEOUT_MS + 1)]
    expect(chordMatches(tooSlow, steps, CHORD_TIMEOUT_MS + 1)).toBe(false)

    const justInTime = [press('g', 0), press('d', CHORD_TIMEOUT_MS)]
    expect(chordMatches(justInTime, steps, CHORD_TIMEOUT_MS)).toBe(true)
  })

  it('rejects when too much time has passed since the last press', () => {
    const buffer = [press('g', 0), press('d', 100)]
    expect(chordMatches(buffer, steps, 100 + CHORD_TIMEOUT_MS + 1)).toBe(false)
  })

  it('honors a custom timeout', () => {
    const buffer = [press('g', 0), press('d', 50)]
    expect(chordMatches(buffer, steps, 50, 40)).toBe(false)
    expect(chordMatches(buffer, steps, 50, 60)).toBe(true)
  })
})
