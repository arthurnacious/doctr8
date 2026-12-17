import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type {
  BucketSize,
  CashflowPoint,
  ClaimsFunnel,
  CompareMode,
  DebtorsAgeing,
  KpiSet,
  RegistrationsPoint,
  RejectionReason,
  RevenueItem,
} from './types'

export interface ReportRange {
  from: string
  to: string
  practitionerId?: string
}

function rangeParams(r: ReportRange): URLSearchParams {
  const q = new URLSearchParams({ from: r.from, to: r.to })
  if (r.practitionerId) q.set('practitioner_id', r.practitionerId)
  return q
}

export const reportKeys = {
  all: ['reports'] as const,
  kpis: (r: ReportRange, compare: CompareMode) =>
    ['reports', 'kpis', r, compare] as const,
  cashflow: (r: ReportRange, bucket: BucketSize) =>
    ['reports', 'cashflow', r, bucket] as const,
  registrations: (r: ReportRange, bucket: BucketSize) =>
    ['reports', 'registrations', r, bucket] as const,
  debtorsAgeing: (asOf: string, practitionerId: string | undefined) =>
    ['reports', 'debtors-ageing', asOf, practitionerId] as const,
  claimsFunnel: (r: ReportRange) => ['reports', 'claims-funnel', r] as const,
  rejectionReasons: (r: ReportRange) =>
    ['reports', 'rejection-reasons', r] as const,
  revenuePractitioners: (r: ReportRange) =>
    ['reports', 'revenue', 'practitioners', r] as const,
  revenueMedicalAids: (r: ReportRange) =>
    ['reports', 'revenue', 'medical-aids', r] as const,
  revenueTariffs: (r: ReportRange) =>
    ['reports', 'revenue', 'tariffs', r] as const,
  revenueIcd10: (r: ReportRange) =>
    ['reports', 'revenue', 'icd10-chapters', r] as const,
}

export function useKpis(range: ReportRange, compare: CompareMode) {
  return useQuery({
    queryKey: reportKeys.kpis(range, compare),
    queryFn: () => {
      const q = rangeParams(range)
      q.set('compare', compare)
      return api<KpiSet>(`/reports/kpis?${q}`)
    },
    placeholderData: keepPreviousData,
  })
}

export function useCashflow(range: ReportRange, bucket: BucketSize) {
  return useQuery({
    queryKey: reportKeys.cashflow(range, bucket),
    queryFn: () => {
      const q = rangeParams(range)
      q.set('bucket', bucket)
      return api<Array<CashflowPoint>>(`/reports/cashflow?${q}`)
    },
    placeholderData: keepPreviousData,
  })
}

export function useRegistrations(range: ReportRange, bucket: BucketSize) {
  return useQuery({
    queryKey: reportKeys.registrations(range, bucket),
    queryFn: () => {
      const q = rangeParams({ from: range.from, to: range.to })
      q.set('bucket', bucket)
      return api<Array<RegistrationsPoint>>(`/reports/registrations?${q}`)
    },
    placeholderData: keepPreviousData,
  })
}

export function useDebtorsAgeing(asOf: string, practitionerId?: string) {
  return useQuery({
    queryKey: reportKeys.debtorsAgeing(asOf, practitionerId),
    queryFn: () => {
      const q = new URLSearchParams({ as_of: asOf })
      if (practitionerId) q.set('practitioner_id', practitionerId)
      return api<DebtorsAgeing>(`/reports/debtors-ageing?${q}`)
    },
    placeholderData: keepPreviousData,
  })
}

export function useClaimsFunnel(range: ReportRange) {
  return useQuery({
    queryKey: reportKeys.claimsFunnel(range),
    queryFn: () =>
      api<ClaimsFunnel>(`/reports/claims-funnel?${rangeParams(range)}`),
    placeholderData: keepPreviousData,
  })
}

export function useRejectionReasons(range: ReportRange) {
  return useQuery({
    queryKey: reportKeys.rejectionReasons(range),
    queryFn: () =>
      api<Array<RejectionReason>>(
        `/reports/claims-funnel/rejection-reasons?${rangeParams(range)}`,
      ),
    placeholderData: keepPreviousData,
  })
}

export function useRevenueByPractitioner(range: ReportRange, enabled: boolean) {
  return useQuery({
    queryKey: reportKeys.revenuePractitioners(range),
    queryFn: () =>
      api<Array<RevenueItem>>(
        `/reports/revenue/practitioners?${rangeParams({ from: range.from, to: range.to })}`,
      ),
    placeholderData: keepPreviousData,
    enabled,
  })
}

export function useRevenueByMedicalAid(range: ReportRange) {
  return useQuery({
    queryKey: reportKeys.revenueMedicalAids(range),
    queryFn: () =>
      api<Array<RevenueItem>>(
        `/reports/revenue/medical-aids?${rangeParams(range)}`,
      ),
    placeholderData: keepPreviousData,
  })
}

export function useRevenueByTariff(range: ReportRange) {
  return useQuery({
    queryKey: reportKeys.revenueTariffs(range),
    queryFn: () =>
      api<Array<RevenueItem>>(`/reports/revenue/tariffs?${rangeParams(range)}`),
    placeholderData: keepPreviousData,
  })
}

export function useRevenueByIcd10Chapter(range: ReportRange) {
  return useQuery({
    queryKey: reportKeys.revenueIcd10(range),
    queryFn: () =>
      api<Array<RevenueItem>>(
        `/reports/revenue/icd10-chapters?${rangeParams(range)}`,
      ),
    placeholderData: keepPreviousData,
  })
}
