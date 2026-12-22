/** Remittances, ERA import, payments and credit balances
 * (backend/src/modules/billing/{transactions,era}). */

export interface RemittanceSummary {
  id: string
  scheme_id: string
  scheme_name: string
  reference: string
  received_date: string
  total_cents: number
  allocated_cents: number
  unallocated_cents: number
  notes: string | null
  created_at: string
}

export interface RemittanceAllocation {
  transaction_id: string
  kind: string
  account_id: string
  account_no: number
  txn_date: string
  amount_cents: number
}

export interface RemittanceDetail extends RemittanceSummary {
  allocations: Array<RemittanceAllocation>
}

export type EraLineStatus = 'matched' | 'unmatched' | 'ignored'

export interface EraLine {
  id: string
  remittance_id: string
  remittance_reference: string
  scheme_id: string
  scheme_name: string
  switch_reference: string | null
  member_number: string | null
  service_date: string
  tariff_code: string
  claimed_cents: number
  paid_cents: number
  reason_code: string | null
  reason_text: string | null
  status: EraLineStatus
  matched_invoice_id: string | null
  created_at: string
}

export interface ImportResult {
  remittance_id: string
  lines_imported: number
  lines_matched: number
  lines_unmatched: number
}

export interface PaymentListItem {
  id: string
  kind: 'remittance' | 'patient_payment'
  account_id: string
  account_no: number
  guarantor_name: string
  scheme_name: string | null
  txn_date: string
  amount_cents: number
  allocated_cents: number
  payment_method: string | null
  reference: string | null
  captured_by_name: string | null
}

export interface PaymentsQuery {
  from?: string
  to?: string
  method?: string
  accountId?: string
}

export interface CreditBalance {
  account_id: string
  account_no: number
  guarantor_name: string
  /** Always negative. */
  unallocated_cents: number
}

/** Practice-wide ageing list, bulk write-off/statements and follow-ups
 * (backend/src/modules/billing/debtors). */
export interface DebtorRow {
  account_id: string
  account_no: number
  guarantor_name: string
  scheme_id: string | null
  scheme_name: string | null
  medical_aid_cents: number
  patient_cents: number
  total_cents: number
  /** Ageing band labels, "current" .. "180+", index-aligned with the two
   * band arrays below. */
  bands: Array<string>
  medical_aid_bands: Array<number>
  patient_bands: Array<number>
  oldest_due_date: string
  last_payment_date: string | null
  last_statement_at: string | null
}

export interface DebtorsPage {
  items: Array<DebtorRow>
  total: number
  page: number
  page_size: number
  as_of: string
}

export interface DebtorsFilter {
  ageingBucket?: number
  schemeId?: string
  patientPortionOnly?: boolean
  page?: number
}

export interface WriteOffSkip {
  account_id: string
  reason: string
}

export interface BulkWriteOffResult {
  written_off: Array<string>
  skipped: Array<WriteOffSkip>
}

export interface StatementSendFailure {
  account_id: string
  reason: string
}

export interface BulkStatementResult {
  sent: Array<string>
  failed: Array<StatementSendFailure>
}

export interface FollowUp {
  id: string
  account_id: string
  account_no: number
  guarantor_name: string
  note: string
  next_action_date: string
  assigned_to: string | null
  assigned_to_name: string | null
  status: 'open' | 'done'
  created_by_name: string | null
  created_at: string
  done_at: string | null
}

export interface PracticeBillingSettings {
  small_balance_write_off_threshold_cents: number
}
