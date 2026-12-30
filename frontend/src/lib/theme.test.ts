import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  THEME_STORAGE_KEY,
  applyThemePreference,
  getTheme,
  getThemePreference,
  themeBootScript,
} from './theme'
import { paletteShortcutLabel } from './command-palette'

function mockMatchMedia(prefersDark: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('dark') && prefersDark,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  )
}

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.theme
    mockMatchMedia(false)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to the preference "system"', () => {
    expect(getThemePreference()).toBe('system')
  })

  it('system preference resolves to the OS setting', () => {
    mockMatchMedia(true)
    applyThemePreference('system')
    expect(getTheme()).toBe('dark')

    mockMatchMedia(false)
    applyThemePreference('system')
    expect(getTheme()).toBe('light')
  })

  it('an explicit preference overrides the OS setting', () => {
    mockMatchMedia(true)
    applyThemePreference('light')
    expect(getTheme()).toBe('light')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
  })

  it('an invalid saved value falls back to system', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'neon')
    expect(getThemePreference()).toBe('system')
  })

  it('boot script applies a saved preference before paint', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    new Function(themeBootScript)()
    expect(getTheme()).toBe('light')
  })

  it('boot script resolves "system" before paint too', () => {
    mockMatchMedia(true)
    localStorage.setItem(THEME_STORAGE_KEY, 'system')
    new Function(themeBootScript)()
    expect(getTheme()).toBe('dark')
  })
})

describe('command palette shortcut label', () => {
  it('matches the platform', () => {
    expect(paletteShortcutLabel('MacIntel')).toBe('⌘ K')
    expect(paletteShortcutLabel('Win32')).toBe('Ctrl K')
    expect(paletteShortcutLabel('Linux x86_64')).toBe('Ctrl K')
  })
})
