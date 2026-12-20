/**
 * The one shortcut registry. Screens and features register and unregister
 * their shortcuts as they mount and unmount; ShortcutListener (mounted once)
 * matches keydown events against whatever is registered right now.
 */
import { useSyncExternalStore } from 'react'

import { can, getSession } from '../auth/session'
import { parseKeys } from './keys'
import type { ShortcutDef, ShortcutScope, RegisteredShortcut } from './types'

const entries = new Map<string, RegisteredShortcut>()
const listeners = new Set<() => void>()
let version = 0

function notify(): void {
  version++
  for (const l of listeners) l()
}

/** Register a shortcut (replacing any with the same id). Call the return value to remove it. */
export function registerShortcut(def: ShortcutDef): () => void {
  entries.set(def.id, { ...def, steps: parseKeys(def.keys) })
  notify()
  return () => {
    entries.delete(def.id)
    notify()
  }
}

export function subscribeShortcuts(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function snapshot(): ReadonlyArray<RegisteredShortcut> {
  return [...entries.values()]
}

let activeScreen: string | null = null

/** Which screen's shortcuts are currently live. Set by the mounted screen. */
export function setActiveScreen(id: string | null): void {
  if (activeScreen === id) return
  activeScreen = id
  notify()
}

export function getActiveScreen(): string | null {
  return activeScreen
}

export function useActiveScreen(): string | null {
  return useSyncExternalStore(
    subscribeShortcuts,
    getActiveScreen,
    () => null,
  )
}

function inScope(scope: ShortcutScope): boolean {
  return scope === 'global' || scope.screen === activeScreen
}

function permitted(def: Pick<ShortcutDef, 'permission'>): boolean {
  if (!def.permission) return true
  return can(getSession(), def.permission)
}

/**
 * Shortcuts that could fire right now: in scope for the active screen,
 * permitted, and — for the ones that only make sense with power mode —
 * only when it's on. Screen-scoped entries first, so a screen's own
 * binding takes precedence over a same-keyed global one.
 */
export function listActiveShortcuts(
  powerModeOn: boolean,
): ReadonlyArray<RegisteredShortcut> {
  return snapshot()
    .filter(
      (e) =>
        inScope(e.scope) && permitted(e) && (!e.powerModeOnly || powerModeOn),
    )
    .sort((a, b) => Number(a.scope === 'global') - Number(b.scope === 'global'))
}

// useSyncExternalStore needs a stable snapshot reference between calls that
// see no real change, so the filtered list is cached per (version, mode).
let cache: {
  version: number
  powerModeOn: boolean
  result: ReadonlyArray<RegisteredShortcut>
} | null = null

export function useShortcuts(
  powerModeOn: boolean,
): ReadonlyArray<RegisteredShortcut> {
  return useSyncExternalStore(
    subscribeShortcuts,
    () => {
      if (cache?.version === version && cache.powerModeOn === powerModeOn) {
        return cache.result
      }
      const result = listActiveShortcuts(powerModeOn)
      cache = { version, powerModeOn, result }
      return result
    },
    () => [],
  )
}

/** Test hook. */
export function __resetShortcutsForTests(): void {
  entries.clear()
  activeScreen = null
  cache = null
}
