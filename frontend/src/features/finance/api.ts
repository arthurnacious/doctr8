import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type {
  AdjustmentRow,
  BalanceCheckResult,
  BankImportResult,
  BankLine,
  BankLineStatus,
  BulkStatementResult,
  BulkWriteOffResult,
  CashUpSummary,
  CollectionsRow,
  CreditBalance,
  DateRange,
  DebtorsFilter,
  DebtorsPage,
  EraLine,
  EraLineStatus,
  FollowUp,
  ImportResult,
  JournalPage,
  KindTotal,
  LedgerClose,
  OutstandingSummary,
  PaymentListItem,
  PaymentsQuery,
  PracticeBillingSettings,
  RemittanceDetail,
  RemittanceSummary,
} from './types'

export const financeKeys = {
  all: ['finance'] as const,
  remittances: (unallocatedOnly: boolean) =>
    ['finance', 'remittances', unallocatedOnly] as const,
  remittance: (id: string) => ['finance', 'remittance', id] as const,
  eraLines: (status: EraLineStatus | undefined) =>
    ['finance', 'era-lines', status] as const,
  payments: (q: PaymentsQuery) => ['finance', 'payments', q] as const,
  creditBalances: () => ['finance', 'credit-balances'] as const,
  debtors: (f: DebtorsFilter) => ['finance', 'debtors', f] as const,
  followUpsToday: () => ['finance', 'followups', 'today'] as const,
  billingSettings: () => ['finance', 'billing-settings'] as const,
  cashup: (locationId: string, date: string | undefined) =>
    ['finance', 'cashup', locationId, date] as const,
  bankLines: (status: BankLineStatus | undefined) =>
    ['finance', 'bank-lines', status] as const,
  ledgerBalanceCheck: () => ['finance', 'ledger', 'balance-check'] as const,
  ledgerKindsSummary: (range: DateRange) =>
    ['finance', 'ledger', 'kinds-summary', range] as const,
  ledgerJournal: (range: DateRange, page: number) =>
    ['finance', 'ledger', 'journal', range, page] as const,
  ledgerCollections: (range: DateRange) =>
    ['finance', 'ledger', 'collections', range] as const,
  ledgerOutstanding: (asOf: string | undefined) =>
    ['finance', 'ledger', 'outstanding', asOf] as const,
  ledgerAdjustments: (range: DateRange) =>
    ['finance', 'ledger', 'adjustments', range] as const,
  ledgerCloses: () => ['finance', 'ledger', 'closes'] as const,
}

/** After any match/ignore/import: remittances, the queue and statements
 * are out of date. */
function useRefresh() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: financeKeys.all })
    void qc.invalidateQueries({ queryKey: ['billing'] })
    void qc.invalidateQueries({ queryKey: ['claims'] })
  }
}

export function useRemittances(unallocatedOnly: boolean) {
  return useQuery({
    queryKey: financeKeys.remittances(unallocatedOnly),
    queryFn: () =>
      api<Array<RemittanceSummary>>(
        `/remittances?unallocated_only=${unallocatedOnly}`,
      ),
  })
}

export function useRemittance(id: string | undefined) {
  return useQuery({
    queryKey: financeKeys.remittance(id ?? ''),
    queryFn: () => api<RemittanceDetail>(`/remittances/${id}`),
    enabled: !!id,
  })
}

export function useEraLines(status?: EraLineStatus) {
  return useQuery({
    queryKey: financeKeys.eraLines(status),
    queryFn: () =>
      api<Array<EraLine>>(`/era-lines${status ? `?status=${status}` : ''}`),
  })
}

export function useImportEra() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (schemeId: string) =>
      api<ImportResult>(`/medical-schemes/${schemeId}/era-import`, {
        method: 'POST',
      }),
    onSuccess: refresh,
  })
}

export function useMatchEraLine() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string
      account_id: string
      invoice_id: string
      amount_cents?: number
    }) =>
      api<EraLine>(`/era-lines/${id}/match`, { method: 'POST', json: body }),
    onSuccess: refresh,
  })
}

export function useIgnoreEraLine() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (id: string) =>
      api<EraLine>(`/era-lines/${id}/ignore`, { method: 'POST' }),
    onSuccess: refresh,
  })
}

function paymentsQueryParams(q: PaymentsQuery): URLSearchParams {
  const p = new URLSearchParams()
  if (q.from) p.set('from', q.from)
  if (q.to) p.set('to', q.to)
  if (q.method) p.set('method', q.method)
  if (q.accountId) p.set('account_id', q.accountId)
  p.set('limit', '200')
  return p
}

export function usePayments(q: PaymentsQuery) {
  return useQuery({
    queryKey: financeKeys.payments(q),
    queryFn: () =>
      api<Array<PaymentListItem>>(`/payments?${paymentsQueryParams(q)}`),
    placeholderData: keepPreviousData,
  })
}

export function useCreditBalances() {
  return useQuery({
    queryKey: financeKeys.creditBalances(),
    queryFn: () => api<Array<CreditBalance>>('/credit-balances'),
  })
}

export function useRefund() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (body: {
      account_id: string
      method: string
      amount_cents: number
      reference?: string
      location_id?: string
    }) => api('/refunds', { method: 'POST', json: body }),
    onSuccess: refresh,
  })
}

function debtorsQueryParams(f: DebtorsFilter): URLSearchParams {
  const p = new URLSearchParams()
  if (f.ageingBucket !== undefined) p.set('ageing_bucket', String(f.ageingBucket))
  if (f.schemeId) p.set('scheme_id', f.schemeId)
  if (f.patientPortionOnly) p.set('patient_portion_only', 'true')
  if (f.page) p.set('page', String(f.page))
  return p
}

export function useDebtors(f: DebtorsFilter) {
  return useQuery({
    queryKey: financeKeys.debtors(f),
    queryFn: () => api<DebtorsPage>(`/debtors?${debtorsQueryParams(f)}`),
    placeholderData: keepPreviousData,
  })
}

export function useBulkWriteOff() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (body: { account_ids: Array<string>; notes: string }) =>
      api<BulkWriteOffResult>('/debtors/write-off', {
        method: 'POST',
        json: body,
      }),
    onSuccess: refresh,
  })
}

export function useBulkSendStatements() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (accountIds: Array<string>) =>
      api<BulkStatementResult>('/debtors/send-statements', {
        method: 'POST',
        json: { account_ids: accountIds },
      }),
    onSuccess: refresh,
  })
}

export function useCreateFollowUp() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({
      accountId,
      ...body
    }: {
      accountId: string
      note: string
      next_action_date: string
      assigned_to?: string
    }) =>
      api<FollowUp>(`/accounts/${accountId}/followups`, {
        method: 'POST',
        json: body,
      }),
    onSuccess: refresh,
  })
}

export function useBulkCreateFollowUps() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (body: {
      account_ids: Array<string>
      note: string
      next_action_date: string
      assigned_to?: string
    }) =>
      api<Array<FollowUp>>('/debtors/followups', {
        method: 'POST',
        json: body,
      }),
    onSuccess: refresh,
  })
}

export function useFollowUpsToday() {
  return useQuery({
    queryKey: financeKeys.followUpsToday(),
    queryFn: () => api<Array<FollowUp>>('/followups/today'),
  })
}

export function useMarkFollowUpDone() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (id: string) =>
      api<FollowUp>(`/followups/${id}/done`, { method: 'POST' }),
    onSuccess: refresh,
  })
}

export function useBillingSettings() {
  return useQuery({
    queryKey: financeKeys.billingSettings(),
    queryFn: () => api<PracticeBillingSettings>('/tenants/current'),
  })
}

export function useUpdateWriteOffThreshold() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (cents: number) =>
      api<PracticeBillingSettings>('/tenants/current', {
        method: 'PATCH',
        json: { small_balance_write_off_threshold_cents: cents },
      }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: financeKeys.billingSettings() }),
  })
}

export function useCashUp(locationId: string, date: string | undefined) {
  return useQuery({
    queryKey: financeKeys.cashup(locationId, date),
    queryFn: () =>
      api<CashUpSummary>(
        `/cashup?location_id=${locationId}${date ? `&date=${date}` : ''}`,
      ),
    enabled: !!locationId,
  })
}

export function useCloseCashUp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      location_id: string
      business_date?: string
      counted_cash_cents: number
      counted_card_cents: number
      counted_eft_cents: number
      notes?: string
    }) => api('/cashup/close', { method: 'POST', json: body }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ['finance', 'cashup'] }),
  })
}

export function useBankLines(status?: BankLineStatus) {
  return useQuery({
    queryKey: financeKeys.bankLines(status),
    queryFn: () =>
      api<Array<BankLine>>(
        `/bank-statement-lines${status ? `?status=${status}` : ''}`,
      ),
  })
}

export function useImportBankStatement() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<BankImportResult>('/bank-statements/import', { method: 'POST' }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ['finance', 'bank-lines'] }),
  })
}

export function useMatchBankLine() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, transactionId }: { id: string; transactionId: string }) =>
      api<BankLine>(`/bank-statement-lines/${id}/match`, {
        method: 'POST',
        json: { transaction_id: transactionId },
      }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ['finance', 'bank-lines'] }),
  })
}

export function useIgnoreBankLine() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api<BankLine>(`/bank-statement-lines/${id}/ignore`, { method: 'POST' }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ['finance', 'bank-lines'] }),
  })
}

export function useLedgerBalanceCheck() {
  return useQuery({
    queryKey: financeKeys.ledgerBalanceCheck(),
    queryFn: () => api<BalanceCheckResult>('/ledger/balance-check'),
  })
}

export function useLedgerKindsSummary(range: DateRange) {
  return useQuery({
    queryKey: financeKeys.ledgerKindsSummary(range),
    queryFn: () =>
      api<Array<KindTotal>>(
        `/ledger/reports/kinds-summary?from=${range.from}&to=${range.to}`,
      ),
  })
}

export function useLedgerJournal(range: DateRange, page: number) {
  return useQuery({
    queryKey: financeKeys.ledgerJournal(range, page),
    queryFn: () =>
      api<JournalPage>(
        `/ledger/reports/journal?from=${range.from}&to=${range.to}&page=${page}`,
      ),
    placeholderData: keepPreviousData,
  })
}

export function useLedgerCollections(range: DateRange) {
  return useQuery({
    queryKey: financeKeys.ledgerCollections(range),
    queryFn: () =>
      api<Array<CollectionsRow>>(
        `/ledger/reports/collections?from=${range.from}&to=${range.to}`,
      ),
  })
}

export function useLedgerOutstanding(asOf: string | undefined) {
  return useQuery({
    queryKey: financeKeys.ledgerOutstanding(asOf),
    queryFn: () =>
      api<OutstandingSummary>(
        `/ledger/reports/outstanding${asOf ? `?as_of=${asOf}` : ''}`,
      ),
  })
}

export function useLedgerAdjustments(range: DateRange) {
  return useQuery({
    queryKey: financeKeys.ledgerAdjustments(range),
    queryFn: () =>
      api<Array<AdjustmentRow>>(
        `/ledger/reports/adjustments?from=${range.from}&to=${range.to}`,
      ),
  })
}

export function useLedgerCloses() {
  return useQuery({
    queryKey: financeKeys.ledgerCloses(),
    queryFn: () => api<Array<LedgerClose>>('/ledger/closes'),
  })
}

export function useCloseLedgerPeriod() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (periodEnd: string) =>
      api<LedgerClose>('/ledger/closes', {
        method: 'POST',
        json: { period_end: periodEnd },
      }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ['finance', 'ledger'] }),
  })
}
