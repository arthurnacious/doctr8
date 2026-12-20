import type { Permission, PermissionRule } from '../auth/permissions'
import type { ShortcutStep } from './keys'

export type ShortcutScope = 'global' | { screen: string }

export interface ShortcutDef {
  /** Unique and stable; re-registering the same id replaces it. */
  id: string
  /** `"mod+k"`, `"g d"`, `"?"` … see keys.ts for the grammar. */
  keys: string
  label: string
  group: string
  scope: ShortcutScope
  /** Hidden (and inert) unless the signed-in user holds this. */
  permission?: Permission | PermissionRule
  /** Fires even while typing in a field, e.g. the save/sign shortcuts. */
  allowInInputs?: boolean
  /** Only live when the user has turned power mode on. */
  powerModeOnly?: boolean
  run: () => void
}

export interface RegisteredShortcut extends ShortcutDef {
  steps: Array<ShortcutStep>
}
