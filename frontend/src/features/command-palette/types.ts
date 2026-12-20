import type { LucideIcon } from 'lucide-react'

export type PaletteSection =
  | 'recent'
  | 'patients'
  | 'actions'
  | 'navigation'
  | 'settings'

export const SECTION_ORDER: ReadonlyArray<PaletteSection> = [
  'recent',
  'patients',
  'actions',
  'navigation',
  'settings',
]

export const SECTION_LABELS: Record<PaletteSection, string> = {
  recent: 'Recent',
  patients: 'Patients',
  actions: 'Actions',
  navigation: 'Navigation',
  settings: 'Settings',
}

export interface PaletteItem {
  id: string
  section: PaletteSection
  label: string
  description?: string
  icon: LucideIcon
  /** A shortcut spec (keys.ts grammar) shown as a hint, if this action has one. */
  shortcut?: string
  run: () => void
}
