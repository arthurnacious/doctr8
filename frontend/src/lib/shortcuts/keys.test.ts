import { describe, expect, it } from 'vitest'

import {
  formatKeys,
  formatKeySteps,
  isAllowedWhileTyping,
  isTypingTarget,
  matchesStep,
  parseKeys,
} from './keys'

function keydown(
  over: Partial<
    Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>
  >,
) {
  return {
    key: '',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...over,
  }
}

describe('parseKeys', () => {
  it('parses a single key', () => {
    expect(parseKeys('k')).toEqual([{ key: 'k' }])
  })

  it('parses a modifier combo', () => {
    expect(parseKeys('mod+k')).toEqual([{ key: 'k', mod: true }])
    expect(parseKeys('mod+enter')).toEqual([{ key: 'enter', mod: true }])
  })

  it('parses a chord as one step per press', () => {
    expect(parseKeys('g d')).toEqual([{ key: 'g' }, { key: 'd' }])
    expect(parseKeys('n i')).toEqual([{ key: 'n' }, { key: 'i' }])
  })

  it('normalizes named keys', () => {
    expect(parseKeys('arrowup')).toEqual([{ key: 'arrowup' }])
    expect(parseKeys('Enter')).toEqual([{ key: 'enter' }])
  })
})

describe('matchesStep', () => {
  it('matches a plain letter, and rejects the wrong one', () => {
    const step = { key: 'j' }
    expect(matchesStep(step, keydown({ key: 'j' }), false)).toBe(true)
    expect(matchesStep(step, keydown({ key: 'k' }), false)).toBe(false)
  })

  it('requires the mod key, Cmd on Mac and Ctrl elsewhere', () => {
    const step = { key: 'k', mod: true }
    expect(matchesStep(step, keydown({ key: 'k', ctrlKey: true }), false)).toBe(
      true,
    )
    expect(matchesStep(step, keydown({ key: 'k', metaKey: true }), false)).toBe(
      false,
    )
    expect(matchesStep(step, keydown({ key: 'k', ctrlKey: true }), true)).toBe(
      false,
    )
    expect(matchesStep(step, keydown({ key: 'k', metaKey: true }), true)).toBe(
      true,
    )
  })

  it('rejects a plain key when a modifier is held', () => {
    const step = { key: 'j' }
    expect(matchesStep(step, keydown({ key: 'j', ctrlKey: true }), false)).toBe(
      false,
    )
  })

  it("doesn't let the other platform's modifier substitute for mod", () => {
    const step = { key: 'k', mod: true }
    // On a Mac, Ctrl+K is a different browser shortcut, not this one.
    expect(matchesStep(step, keydown({ key: 'k', ctrlKey: true }), true)).toBe(
      false,
    )
  })

  it('a symbol that needs Shift on most layouts matches regardless of shiftKey', () => {
    const step = { key: '?' }
    expect(matchesStep(step, keydown({ key: '?', shiftKey: true }))).toBe(true)
    expect(matchesStep(step, keydown({ key: '?', shiftKey: false }))).toBe(
      true,
    )
  })

  it('still requires Shift for a letter marked shift: true', () => {
    const step = { key: 'g', shift: true }
    expect(matchesStep(step, keydown({ key: 'G', shiftKey: true }))).toBe(true)
    expect(matchesStep(step, keydown({ key: 'g', shiftKey: false }))).toBe(
      false,
    )
  })
})

describe('formatKeys / formatKeySteps', () => {
  it('formats a mod combo per platform', () => {
    expect(formatKeys('mod+k', true)).toBe('⌘K')
    expect(formatKeys('mod+k', false)).toBe('Ctrl+K')
  })

  it('formats a chord as "then"', () => {
    expect(formatKeys('g d', false)).toBe('G then D')
    expect(formatKeySteps('g d', false)).toEqual(['G', 'D'])
  })
})

describe('isAllowedWhileTyping', () => {
  it('allows the palette, save and sign/submit combos', () => {
    expect(isAllowedWhileTyping({ key: 'k', mod: true })).toBe(true)
    expect(isAllowedWhileTyping({ key: 's', mod: true })).toBe(true)
    expect(isAllowedWhileTyping({ key: 'enter', mod: true })).toBe(true)
  })

  it('allows plain Escape', () => {
    expect(isAllowedWhileTyping({ key: 'escape' })).toBe(true)
  })

  it('rejects other modifier combos, even common editing shortcuts', () => {
    expect(isAllowedWhileTyping({ key: 'a', mod: true })).toBe(false)
    expect(isAllowedWhileTyping({ key: 'z', mod: true })).toBe(false)
    expect(isAllowedWhileTyping({ key: 'b', mod: true })).toBe(false)
  })

  it('rejects a bare letter or digit', () => {
    expect(isAllowedWhileTyping({ key: 'g' })).toBe(false)
    expect(isAllowedWhileTyping({ key: '4' })).toBe(false)
  })

  it('rejects the allow-listed key with an extra modifier', () => {
    expect(isAllowedWhileTyping({ key: 'k', mod: true, shift: true })).toBe(
      false,
    )
    expect(isAllowedWhileTyping({ key: 'k', mod: true, alt: true })).toBe(
      false,
    )
    expect(isAllowedWhileTyping({ key: 'escape', shift: true })).toBe(false)
  })
})

describe('isTypingTarget', () => {
  it('is true for form fields and content-editable, false otherwise', () => {
    const input = document.createElement('input')
    const textarea = document.createElement('textarea')
    const select = document.createElement('select')
    const div = document.createElement('div')
    Object.defineProperty(div, 'isContentEditable', { value: false })
    const editableDiv = document.createElement('div')
    Object.defineProperty(editableDiv, 'isContentEditable', { value: true })

    expect(isTypingTarget(input)).toBe(true)
    expect(isTypingTarget(textarea)).toBe(true)
    expect(isTypingTarget(select)).toBe(true)
    expect(isTypingTarget(div)).toBe(false)
    expect(isTypingTarget(editableDiv)).toBe(true)
    expect(isTypingTarget(null)).toBe(false)
  })
})
