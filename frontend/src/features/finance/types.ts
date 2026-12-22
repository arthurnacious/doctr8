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

/** Daily cash-up per location, and bank statement import/reconciliation
 * (backend/src/modules/billing/cashup). */
export interface MethodTotals {
  cash_cents: number
  card_cents: number
  eft_cents: number
}

export interface CashUp {
  id: string
  location_id: string
  business_date: string
  counted_cash_cents: number
  counted_card_cents: number
  counted_eft_cents: number
  expected_cash_cents: number
  expected_card_cents: number
  expected_eft_cents: number
  variance_cents: number
  notes: string | null
  closed_at: string
}

export interface CashUpSummary {
  location_id: string
  business_date: string
  expected: MethodTotals
  closed: CashUp | null
}

export type BankLineStatus = 'matched' | 'unmatched' | 'ignored'

export interface BankLine {
  id: string
  bank_statement_id: string
  statement_reference: string
  txn_date: string
  amount_cents: number
  reference: string | null
  description: string
  status: BankLineStatus
  matched_transaction_id: string | null
  created_at: string
}

export interface BankImportResult {
  bank_statement_id: string
  lines_imported: number
  lines_matched: number
  lines_unmatched: number
}

/** Ledger integrity check, finance reports and month-end close
 * (backend/src/modules/billing/ledger). */
export interface AccountDiscrepancy {
  account_id: string
  account_no: number
  ledger_medical_aid_cents: number
  ledger_patient_cents: number
  balance_medical_aid_cents: number
  balance_patient_cents: number
}

export interface BalanceCheckResult {
  as_of: string
  accounts_checked: number
  discrepancies: Array<AccountDiscrepancy>
}

export interface KindTotal {
  kind: string
  txn_count: number
  amount_cents: number
}

export interface JournalEntryRow {
  transaction_id: string
  txn_date: string
  posted_at: string
  kind: string
  account_id: string
  account_no: number
  amount_cents: number
  payment_method: string | null
  reference: string | null
  reason_name: string | null
  created_by_name: string | null
}

export interface JournalPage {
  items: Array<JournalEntryRow>
  total: number
  page: number
  page_size: number
}

export interface CollectionsRow {
  txn_date: string
  cash_cents: number
  card_cents: number
  eft_cents: number
}

export interface OutstandingSummary {
  as_of: string
  medical_aid_cents: number
  patient_cents: number
}

export interface AdjustmentRow {
  transaction_id: string
  txn_date: string
  kind: string
  account_id: string
  account_no: number
  amount_cents: number
  reason_name: string | null
  notes: string | null
  created_by_name: string | null
}

export interface LedgerClose {
  id: string
  period_end: string
  invoiced_cents: number
  collected_cents: number
  written_off_cents: number
  outstanding_medical_aid_cents: number
  outstanding_patient_cents: number
  closed_at: string
}

export interface DateRange {
  from: string
  to: string
}
