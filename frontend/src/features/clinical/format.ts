import { ageOn } from '#/features/billing/draft/model'
import type {
  BillingState,
  Diagnosis,
  EncounterStatus,
  LetterKind,
  Severity,
} from './types'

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

export const BILLING_STATUS_LABELS: Record<BillingState, string> = {
  not_billed: 'Not billed',
  draft: 'Draft saved',
  invoiced: 'Invoiced',
}

/** Text colour only, matching the encounter status convention above. */
export const BILLING_STATUS_CLASS: Record<BillingState, string> = {
  not_billed: 'text-subtle',
  draft: 'text-warning',
  invoiced: 'text-muted',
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

export const LETTER_KIND_LABELS: Record<LetterKind, string> = {
  referral: 'Referral letter',
  sick_note: 'Sick note',
}

/** "2026-01-05" -> "5 Jan 2026" — a leave date, read exactly, not approximated. */
export function formatLetterDate(iso: string): string {
  return new Intl.DateTimeFormat('en-ZA', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`))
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

/**
 * Things to double-check about a diagnosis — never a reason to reject it.
 * Mirrors the invoice screen's own ICD-10 checks (features/billing/draft/model.ts
 * `lineWarnings`), reusing its date math, against is_primary rather than
 * "first code on the line".
 */
export function diagnosisWarnings(
  d: Pick<
    Diagnosis,
    | 'icd10_code'
    | 'is_primary'
    | 'valid_as_primary'
    | 'sex'
    | 'min_age_years'
    | 'max_age_years'
  >,
  patient: { sex: string | null; date_of_birth: string | null } | undefined,
  today: string,
): Array<string> {
  const out: Array<string> = []
  if (d.is_primary && !d.valid_as_primary) {
    out.push(`${d.icd10_code} isn't usually valid as a primary diagnosis.`)
  }
  if (d.sex) {
    if (!patient?.sex || patient.sex === 'unknown' || patient.sex === 'other') {
      out.push(
        `${d.icd10_code} is for ${d.sex} patients; the patient's sex isn't recorded.`,
      )
    } else if (patient.sex !== d.sex) {
      out.push(`${d.icd10_code} is for ${d.sex} patients only.`)
    }
  }
  if (d.min_age_years !== null || d.max_age_years !== null) {
    if (!patient?.date_of_birth) {
      out.push(
        `${d.icd10_code} has an age range; the patient's date of birth isn't recorded.`,
      )
    } else {
      const age = ageOn(patient.date_of_birth, today)
      if (
        (d.min_age_years !== null && age < d.min_age_years) ||
        (d.max_age_years !== null && age > d.max_age_years)
      ) {
        out.push(
          `${d.icd10_code} is for ages ${d.min_age_years ?? 0}–${d.max_age_years ?? '…'}; the patient is ${age}.`,
        )
      }
    }
  }
  return out
}
