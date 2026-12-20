/**
 * Shortcuts that work from anywhere in the app, not tied to one screen.
 * Mounted once in the app layout.
 */
import { openCommandPalette } from '#/lib/command-palette'
import { useShortcut } from '#/lib/shortcuts/useShortcut'

export function GlobalShortcuts() {
  useShortcut(
    {
      id: 'global.open-palette',
      keys: 'mod+k',
      label: 'Search patients, actions and pages',
      group: 'General',
      scope: 'global',
    },
    openCommandPalette,
  )

  return null
}
