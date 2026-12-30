import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type {
  ClaimDetail,
  ClaimsQuery,
  ClaimListItem,
  ValidationResult,
} from './types'

function queryParams(q: ClaimsQuery): URLSearchParams {
  const p = new URLSearchParams()
  if (q.status) p.set('status', q.status)
  if (q.schemeId) p.set('scheme_id', q.schemeId)
  if (q.practitionerId) p.set('practitioner_id', q.practitionerId)
  if (q.from) p.set('from', q.from)
  if (q.to) p.set('to', q.to)
  if (q.minAge !== undefined) p.set('min_age', String(q.minAge))
  if (q.maxAge !== undefined) p.set('max_age', String(q.maxAge))
  p.set('limit', String(q.limit ?? 200))
  return p
}

export const claimKeys = {
  all: ['claims'] as const,
  list: (q: ClaimsQuery) => ['claims', 'list', q] as const,
  detail: (id: string) => ['claims', 'detail', id] as const,
}

export function useClaimsSearch(q: ClaimsQuery) {
  return useQuery({
    queryKey: claimKeys.list(q),
    queryFn: () => api<Array<ClaimListItem>>(`/claims?${queryParams(q)}`),
    placeholderData: keepPreviousData,
  })
}

/**
 * A cheap "needs attention" count for the sidebar's Claims badge. Capped
 * at the page size — a badge reads "99+" long before an exact count past
 * that would matter.
 */
export function useRejectedClaimsCount(enabled: boolean) {
  return useQuery({
    queryKey: claimKeys.list({ status: 'rejected', limit: 100 }),
    queryFn: () =>
      api<Array<ClaimListItem>>(
        `/claims?${queryParams({ status: 'rejected', limit: 100 })}`,
      ),
    select: (rows) => rows.length,
    enabled,
  })
}

export function useClaim(id: string | undefined) {
  return useQuery({
    queryKey: claimKeys.detail(id ?? ''),
    queryFn: () => api<ClaimDetail>(`/claims/${id}`),
    enabled: !!id,
  })
}

/** After any claim action: the list, the claim itself and the invoice (and
 * anything it feeds, like the dashboard and billing lists) are out of date. */
function useRefresh() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: claimKeys.all })
    void qc.invalidateQueries({ queryKey: ['billing'] })
  }
}

export function useValidateClaim() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (id: string) =>
      api<ValidationResult>(`/claims/${id}/validate`, { method: 'POST' }),
    onSuccess: refresh,
  })
}

export function useSubmitClaim() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (id: string) =>
      api<ClaimDetail>(`/claims/${id}/submit`, { method: 'POST' }),
    onSuccess: refresh,
  })
}

export function useResubmitClaim() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (id: string) =>
      api<ClaimDetail>(`/claims/${id}/resubmit`, { method: 'POST' }),
    onSuccess: refresh,
  })
}

export function useReverseClaim() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api<ClaimDetail>(`/claims/${id}/reverse`, {
        method: 'POST',
        json: { reason },
      }),
    onSuccess: refresh,
  })
}
