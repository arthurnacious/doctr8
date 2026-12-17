import type { EncounterStatus } from './types'

export const ENCOUNTER_STATUS_LABELS: Record<EncounterStatus, string> = {
  open: 'Open',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

/** Text colour only — no badge box, matching the rest of the patient file. */
export const ENCOUNTER_STATUS_CLASS: Record<EncounterStatus, string> = {
  open: 'font-medium text-accent',
  completed: 'text-muted',
  cancelled: 'text-subtle',
}
