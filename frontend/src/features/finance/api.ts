import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type {
  CreditBalance,
  EraLine,
  EraLineStatus,
  ImportResult,
  PaymentListItem,
  PaymentsQuery,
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
