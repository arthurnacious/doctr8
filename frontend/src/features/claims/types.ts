/** GET /claims and GET /claims/{id} (backend/src/modules/billing/claims). */
import type { ClaimStatus } from '../billing/types'

export interface ClaimListPatient {
  patient_id: string
  dependant_code: string
  first_name: string
  last_name: string
  date_of_birth: string | null
}

/** One row of GET /claims: enough to fill the practice-wide table. */
export interface ClaimListItem {
  id: string
  invoice_id: string
  invoice_no: number
  invoice_date: string
  account_id: string
  account_no: number
  status: ClaimStatus
  claimed_cents: number
  submitted_date: string | null
  status_reason: string | null
  patient: ClaimListPatient
  treating_provider: string
  scheme_name: string | null
}

export interface ClaimLine {
  id: string
  invoice_line_id: string
  status: string
  reason_code: string | null
  reason_text: string | null
  paid_cents: number | null
}

export interface ClaimStatusEvent {
  status: ClaimStatus
  reason: string | null
  changed_at: string
}

/** GET /claims/{id}. */
export interface ClaimDetail {
  id: string
  invoice_id: string
  invoice_no: number
  account_id: string
  status: ClaimStatus
  claimed_cents: number
  submitted_date: string | null
  status_reason: string | null
  switch_reference: string | null
  validated_at: string | null
  resubmission_of: string | null
  created_at: string
  updated_at: string
  lines: Array<ClaimLine>
  history: Array<ClaimStatusEvent>
}

export interface ValidationIssue {
  code: string
  message: string
  line_no: number | null
}

export interface ValidationResult {
  ok: boolean
  issues: Array<ValidationIssue>
}

export type ClaimFilter = ClaimStatus

export interface ClaimsQuery {
  status?: ClaimFilter
  schemeId?: string
  practitionerId?: string
  from?: string
  to?: string
  minAge?: number
  maxAge?: number
  limit?: number
}
