import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type {
  BulkStatementResult,
  BulkWriteOffResult,
  CreditBalance,
  DebtorsFilter,
  DebtorsPage,
  EraLine,
  EraLineStatus,
  FollowUp,
  ImportResult,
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
