import { useEffect, useRef } from 'react'

import { registerShortcut, setActiveScreen } from './registry'
import type { ShortcutDef } from './types'

/**
 * Register a shortcut for as long as the component is mounted. `run` can be
 * a fresh closure every render — only `def.id` need stay stable, since the
 * registration itself is kept across renders and just points at the latest
 * closure through a ref.
 */
export function useShortcut(
  def: Omit<ShortcutDef, 'run'>,
  run: () => void,
): void {
  const runRef = useRef(run)
  runRef.current = run

  const { id, keys, label, group, scope, permission, allowInInputs, powerModeOnly } = def
  useEffect(() => {
    return registerShortcut({
      id,
      keys,
      label,
      group,
      scope,
      permission,
      allowInInputs,
      powerModeOnly,
      run: () => runRef.current(),
    })
    // Deliberately not `def` as a whole: callers often pass an inline
    // object literal, which would re-register on every render.
  }, [id, keys, label, group, permission, allowInInputs, powerModeOnly, JSON.stringify(scope)])
}

/** Marks a screen as active for as long as it's mounted (and only then). */
export function useShortcutScreen(screenId: string): void {
  useEffect(() => {
    setActiveScreen(screenId)
    return () => setActiveScreen(null)
  }, [screenId])
}
