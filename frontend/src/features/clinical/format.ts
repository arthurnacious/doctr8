import type { EncounterStatus, Severity } from './types'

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

export const SEVERITY_LABELS: Record<Severity, string> = {
  mild: 'Mild',
  moderate: 'Moderate',
  severe: 'Severe',
}

/** Text colour only, by how much attention the severity deserves. */
export const SEVERITY_CLASS: Record<Severity, string> = {
  mild: 'text-muted',
  moderate: 'text-warning',
  severe: 'text-danger',
}

/** "2020-01-01" -> "Jan 2020" — onset is usually remembered by month/year, not the day. */
export function formatOnset(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('en-ZA', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d)
}
