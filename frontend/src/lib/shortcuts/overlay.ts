/** Open state for the "?" shortcuts overlay. Power mode only. */
import { useSyncExternalStore } from 'react'

let open = false
const listeners = new Set<() => void>()

function notify(): void {
  for (const l of listeners) l()
}

export function openShortcutsOverlay(): void {
  open = true
  notify()
}

export function closeShortcutsOverlay(): void {
  open = false
  notify()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useShortcutsOverlayOpen(): boolean {
  return useSyncExternalStore(subscribe, () => open, () => false)
}
