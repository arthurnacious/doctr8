/**
 * Whether the Ctrl/Cmd K command palette is open. The top bar's search
 * button, the global shortcut and the palette's own close button all share
 * this one bit of state.
 */
import { useSyncExternalStore } from 'react'

let open = false
const listeners = new Set<() => void>()

function notify(): void {
  for (const l of listeners) l()
}

export function openCommandPalette(): void {
  open = true
  notify()
}

export function closeCommandPalette(): void {
  open = false
  notify()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useCommandPaletteOpen(): boolean {
  return useSyncExternalStore(subscribe, () => open, () => false)
}

/** "⌘ K" on Apple platforms, "Ctrl K" elsewhere. */
export function paletteShortcutLabel(
  platform: string = typeof navigator === 'undefined' ? '' : navigator.platform,
): string {
  return /Mac|iPhone|iPad/.test(platform) ? '⌘ K' : 'Ctrl K'
}
