/** Wire types for backend/src/modules/reporting (dto.rs). */

export interface CentsPair {
  current: number
  comparison: number
}

export interface RatePair {
  current: number
  comparison: number
}

export interface PeriodInfo {
  from: string
  to: string
  comparison_from: string
  comparison_to: string
}

export interface KpiSet {
  collected_cents: CentsPair
  billed_cents: CentsPair
  collection_rate_pct: RatePair
  debtors_over_90_cents: CentsPair
  claim_rejection_rate_pct: RatePair
  period: PeriodInfo
}

export interface CashflowPoint {
  bucket_start: string
  collected_scheme_cents: number
  collected_patient_cents: number
  billed_cents: number
}

export interface RegistrationsPoint {
  bucket_start: string
  new_patient_files: number
  new_dependants: number
}

/** `bands`/`medical_aid`/`patient`/`total` are parallel 7-element arrays, current band first. */
export interface DebtorsAgeing {
  as_of: string
  bands: Array<string>
  medical_aid: Array<number>
  patient: Array<number>
  total: Array<number>
}

export interface FunnelStage {
  count: number
  cents: number
}

export interface ClaimsFunnel {
  submitted: FunnelStage
  accepted: FunnelStage
  rejected: FunnelStage
  paid: FunnelStage
}

export interface RejectionReason {
  reason: string
  count: number
  cents: number
}

/** Reused for every revenue breakdown (practitioner, medical aid, tariff, ICD-10 chapter). */
export interface RevenueItem {
  id: string | null
  code: string | null
  label: string
  billed_cents: number
}

export type BucketSize = 'day' | 'week' | 'month'
export type CompareMode = 'previous_period' | 'same_period_last_year'
