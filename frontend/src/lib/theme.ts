/**
 * Theme follows the OS setting by default ("system"); the user can pin it
 * to light or dark instead. The *preference* ('light' | 'dark' | 'system')
 * is what's saved; the *applied* theme ('light' | 'dark') is always one of
 * the two concrete values and is what `data-theme` on <html> holds.
 *
 * A copy of the preference lives in localStorage so it can be read and
 * applied before first paint (and before sign-in, on the sign-in screen
 * itself) with no network round trip. Once signed in, the backend's copy
 * (next to power_mode, so it follows the user across devices) is the
 * source of truth: see `lib/auth/theme-preference.ts`, which reconciles
 * the two and persists further changes.
 */
import { useEffect, useSyncExternalStore } from 'react'

export type Theme = 'dark' | 'light'
export type ThemePreference = Theme | 'system'

export const THEME_STORAGE_KEY = 'doctr8.theme'

function isPreference(value: string | null): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system'
}

function systemTheme(): Theme {
  if (typeof matchMedia === 'undefined') return 'dark'
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function resolve(preference: ThemePreference): Theme {
  return preference === 'system' ? systemTheme() : preference
}

/**
 * Runs in <head> before first paint so nobody ever sees a flash of the
 * wrong theme. Kept tiny and dependency-free (no access to the modules
 * above: it's serialised to a string and injected as a raw script).
 */
export const themeBootScript = `(function(){try{var k='${THEME_STORAGE_KEY}';var p=localStorage.getItem(k);if(p!=='light'&&p!=='dark'&&p!=='system')p='system';var t=p==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):p;document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme='dark'}})()`

const listeners = new Set<() => void>()

function notify(): void {
  for (const l of listeners) l()
}

export function getThemePreference(): ThemePreference {
  if (typeof localStorage === 'undefined') return 'system'
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    return isPreference(saved) ? saved : 'system'
  } catch {
    return 'system'
  }
}

export function getTheme(): Theme {
  if (typeof document === 'undefined') return 'dark'
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

/**
 * Applies a preference to this browser only: sets `data-theme` and saves
 * to localStorage. Instant, no transition. Doesn't reach the backend —
 * `useSetThemePreference` (lib/auth/theme-preference.ts) wraps this for
 * the signed-in, cross-device path.
 */
export function applyThemePreference(preference: ThemePreference): void {
  document.documentElement.dataset.theme = resolve(preference)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference)
  } catch {
    // Private mode or blocked storage: the theme still applies for this page.
  }
  notify()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getTheme, () => 'dark')
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getThemePreference, () => 'system')
}

/**
 * Re-resolves the applied theme when the OS setting changes, for anyone
 * whose preference is "system". Mount once, near the app's root.
 */
export function useSystemThemeListener(): void {
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      if (getThemePreference() === 'system') applyThemePreference('system')
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
}

/** Whether the user's OS asks for reduced motion. Re-evaluates live. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (listener) => {
      if (typeof matchMedia === 'undefined') return () => {}
      const mq = matchMedia('(prefers-reduced-motion: reduce)')
      mq.addEventListener('change', listener)
      return () => mq.removeEventListener('change', listener)
    },
    () =>
      typeof matchMedia !== 'undefined' &&
      matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => false,
  )
}
