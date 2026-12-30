import { useEffect, useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'

import { EmptyState } from '#/components/layout/EmptyState'
import { formatRand } from '#/features/billing/money'
import { useProviders } from '#/features/billing/api'
import { useCan, useSession } from '#/lib/auth/session'
import { AppointmentsTimeline } from '#/features/dashboard/AppointmentsTimeline'
import { BookCard } from '#/features/dashboard/BookCard'
import { NextAppointmentCard } from '#/features/dashboard/NextAppointmentCard'
import { PastConsultations } from '#/features/dashboard/PastConsultations'
import { StatTiles } from '#/features/dashboard/StatTiles'
import {
  useDayAppointments,
  useMonthAppointments,
  useNowIso,
  useToday,
} from '#/features/dashboard/hooks'
import { nextAppointment, seenCount } from '#/features/dashboard/logic'
import { addDays } from '#/features/booking/diary/grid'
import { BarChart } from '#/features/reports/charts/BarChart'
import { BarList } from '#/features/reports/charts/BarList'
import { ChartCard } from '#/features/reports/charts/ChartCard'
import { ClaimsFunnelChart } from '#/features/reports/charts/ClaimsFunnelChart'
import { DataTable } from '#/features/reports/charts/DataTable'
import { StatTile } from '#/features/reports/charts/StatTile'
import { Filters } from '#/features/reports/Filters'
import {
  useCashflow,
  useClaimsFunnel,
  useDebtorsAgeing,
  useKpis,
  useRegistrations,
  useRejectionReasons,
  useRevenueByIcd10Chapter,
  useRevenueByMedicalAid,
  useRevenueByPractitioner,
  useRevenueByTariff,
} from '#/features/reports/api'
import {
  compactNumber,
  compactRand,
  deltaPct,
  formatMonth,
  formatShortDate,
} from '#/features/reports/format'
import { loadFilters, saveFilters } from '#/features/reports/filters'
import type { RevenueItem } from '#/features/reports/types'
import type { DashboardFilters } from '#/features/reports/filters'
import type { ReportRange } from '#/features/reports/api'

export const Route = createFileRoute('/_app/')({
  head: () => ({ meta: [{ title: 'Dashboard · doctr8' }] }),
  component: Dashboard,
})

function Dashboard() {
  const session = useSession()
  const canViewReports = useCan('reports.view')
  const firstName =
    session.status === 'signed_in'
      ? session.user.full_name.split(/\s+/)[0]
      : undefined
  const practice = session.status === 'signed_in' ? session.practice : undefined

  if (!canViewReports || !practice) {
    return (
      <EmptyState title={firstName ? `Welcome, ${firstName}` : 'Welcome'}>
        <p>
          {practice ? `You're signed in to ${practice.name}. ` : ''}
          Your day's work will appear here as doctr8 grows.
        </p>
      </EmptyState>
    )
  }

  return <DashboardContent tenantId={practice.id} />
}

function bucketLabel(iso: string, bucket: DashboardFilters['bucket']): string {
  return bucket === 'month' ? formatMonth(iso) : formatShortDate(iso)
}

function revenueTable(items: ReadonlyArray<RevenueItem>, codeLabel: string) {
  const codeColumn = codeLabel
    ? [
        {
          key: 'code',
          label: codeLabel,
          render: (r: RevenueItem) => r.code ?? '—',
        },
      ]
    : []
  return (
    <DataTable
      caption="Revenue breakdown"
      rowKey={(r, i) => r.id ?? r.code ?? String(i)}
      columns={[
        ...codeColumn,
        { key: 'label', label: 'Name', render: (r: RevenueItem) => r.label },
        {
          key: 'billed',
          label: 'Billed',
          align: 'end' as const,
          render: (r: RevenueItem) => formatRand(r.billed_cents),
        },
      ]}
      rows={items}
    />
  )
}

function DashboardContent({ tenantId }: { tenantId: string }) {
  const canViewFinancial = useCan('reports.financial')
  const canViewDiary = useCan('diary.view')
  const canViewPatients = useCan('patients.view')
  const providers = useProviders()

  const today = useToday()
  const nowIso = useNowIso()
  const [viewDate, setViewDate] = useState(today)
  const isViewingToday = viewDate === today
  const viewAppointments = useDayAppointments(viewDate, canViewDiary)
  const todayAppointments = useDayAppointments(today, canViewDiary)
  const yesterdayAppointments = useDayAppointments(
    addDays(today, -1),
    canViewDiary,
  )
  const monthAppointments = useMonthAppointments(today, canViewDiary)
  const monthRange: ReportRange = useMemo(() => {
    const d = new Date(`${today}T00:00:00`)
    return {
      from: new Date(d.getFullYear(), d.getMonth(), 1).toISOString(),
      to: new Date(d.getFullYear(), d.getMonth() + 1, 1).toISOString(),
    }
  }, [today])
  const monthKpis = useKpis(monthRange, 'previous_period')
  const todayList = todayAppointments.data ?? []
  const next = canViewDiary ? nextAppointment(todayList) : null
  const [filters, setFilters] = useState<DashboardFilters>(() =>
    loadFilters(tenantId),
  )

  useEffect(() => {
    setFilters(loadFilters(tenantId))
  }, [tenantId])

  useEffect(() => {
    saveFilters(tenantId, filters)
  }, [tenantId, filters])

  const range: ReportRange = useMemo(
    () => ({
      from: filters.from,
      to: filters.to,
      practitionerId: filters.practitionerId,
    }),
    [filters.from, filters.to, filters.practitionerId],
  )
  const rangeNoPractitioner: ReportRange = useMemo(
    () => ({ from: filters.from, to: filters.to }),
    [filters.from, filters.to],
  )

  const kpis = useKpis(range, filters.compare)
  const cashflow = useCashflow(range, filters.bucket)
  const registrations = useRegistrations(rangeNoPractitioner, filters.bucket)
  const debtorsAgeing = useDebtorsAgeing(filters.to, filters.practitionerId)
  const claimsFunnel = useClaimsFunnel(range)
  const rejectionReasons = useRejectionReasons(range)
  const revenueByPractitioner = useRevenueByPractitioner(
    rangeNoPractitioner,
    canViewFinancial,
  )
  const revenueByMedicalAid = useRevenueByMedicalAid(range)
  const revenueByTariff = useRevenueByTariff(range)
  const revenueByIcd10 = useRevenueByIcd10Chapter(range)

  const cashflowRows = cashflow.data ?? []
  const registrationsRows = registrations.data ?? []

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight text-text">
        Dashboard
      </h1>

      {canViewDiary && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_0.9fr_0.85fr_0.85fr_0.85fr]">
            <BookCard />
            {next ? (
              <NextAppointmentCard appointment={next} nowIso={nowIso} />
            ) : (
              <div className="flex items-center justify-center rounded-[28px] bg-card p-6 text-center text-sm text-muted">
                Nobody else is waiting to be seen today.
              </div>
            )}

            <StatTiles
              todaySeen={seenCount(todayList)}
              todayTotal={todayList.length}
              yesterdaySeen={seenCount(yesterdayAppointments.data ?? [])}
              monthVisits={seenCount(monthAppointments.data ?? [])}
              monthCollectedCents={monthKpis.data?.collected_cents.current}
            />
          </div>

          <AppointmentsTimeline
            dateKey={viewDate}
            onDateChange={setViewDate}
            appointments={viewAppointments.data ?? []}
            nowIso={nowIso}
            isToday={isViewingToday}
          />
        </>
      )}

      {canViewPatients && <PastConsultations />}

      <Filters
        filters={filters}
        onChange={setFilters}
        providers={providers.data ?? []}
        canFilterByPractitioner={(providers.data ?? []).some(
          (p) => p.kind === 'practice',
        )}
      />

      <div
        role="group"
        aria-label="Key metrics"
        className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5"
      >
        <StatTile
          label="Billed"
          value={kpis.data?.billed_cents.current}
          format={compactRand}
          isLoading={kpis.isLoading}
          deltaPct={
            kpis.data &&
            deltaPct(
              kpis.data.billed_cents.current,
              kpis.data.billed_cents.comparison,
            )
          }
          goodDirection="up"
          sparklinePoints={cashflowRows.map((p) => p.billed_cents)}
        />
        <StatTile
          label="Collected"
          value={kpis.data?.collected_cents.current}
          format={compactRand}
          isLoading={kpis.isLoading}
          deltaPct={
            kpis.data &&
            deltaPct(
              kpis.data.collected_cents.current,
              kpis.data.collected_cents.comparison,
            )
          }
          goodDirection="up"
          sparklinePoints={cashflowRows.map(
            (p) => p.collected_scheme_cents + p.collected_patient_cents,
          )}
        />
        <StatTile
          label="Collection rate"
          value={kpis.data?.collection_rate_pct.current}
          format={(n) => `${n.toFixed(1)}%`}
          isLoading={kpis.isLoading}
          deltaPct={
            kpis.data &&
            deltaPct(
              kpis.data.collection_rate_pct.current,
              kpis.data.collection_rate_pct.comparison,
            )
          }
          goodDirection="up"
        />
        <StatTile
          label="Debtors over 90 days"
          value={kpis.data?.debtors_over_90_cents.current}
          format={compactRand}
          isLoading={kpis.isLoading}
          deltaPct={
            kpis.data &&
            deltaPct(
              kpis.data.debtors_over_90_cents.current,
              kpis.data.debtors_over_90_cents.comparison,
            )
          }
          goodDirection="down"
        />
        <StatTile
          label="Claim rejection rate"
          value={kpis.data?.claim_rejection_rate_pct.current}
          format={(n) => `${n.toFixed(1)}%`}
          isLoading={kpis.isLoading}
          deltaPct={
            kpis.data &&
            deltaPct(
              kpis.data.claim_rejection_rate_pct.current,
              kpis.data.claim_rejection_rate_pct.comparison,
            )
          }
          goodDirection="down"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Cashflow"
          description="Billed vs. collected, by bucket"
          isLoading={cashflow.isLoading}
          isFetching={cashflow.isFetching}
          error={cashflow.isError ? cashflow.error : undefined}
          onRetry={() => void cashflow.refetch()}
          isEmpty={cashflowRows.length === 0}
          table={
            <DataTable
              caption="Cashflow by bucket"
              rowKey={(r) => r.bucket_start}
              columns={[
                {
                  key: 'bucket',
                  label: 'Bucket',
                  render: (r) => bucketLabel(r.bucket_start, filters.bucket),
                },
                {
                  key: 'billed',
                  label: 'Billed',
                  align: 'end',
                  render: (r) => formatRand(r.billed_cents),
                },
                {
                  key: 'collected',
                  label: 'Collected',
                  align: 'end',
                  render: (r) =>
                    formatRand(
                      r.collected_scheme_cents + r.collected_patient_cents,
                    ),
                },
              ]}
              rows={cashflowRows}
            />
          }
        >
          <BarChart
            categories={cashflowRows.map((p) =>
              bucketLabel(p.bucket_start, filters.bucket),
            )}
            series={[
              {
                key: 'billed',
                label: 'Billed',
                color: 'var(--color-accent)',
                values: cashflowRows.map((p) => p.billed_cents),
              },
              {
                key: 'collected',
                label: 'Collected',
                color: 'var(--color-secondary)',
                values: cashflowRows.map(
                  (p) => p.collected_scheme_cents + p.collected_patient_cents,
                ),
              },
            ]}
            format={compactRand}
          />
        </ChartCard>

        <ChartCard
          title="Patient registrations"
          description="New files and new dependants, by bucket"
          isLoading={registrations.isLoading}
          isFetching={registrations.isFetching}
          error={registrations.isError ? registrations.error : undefined}
          onRetry={() => void registrations.refetch()}
          isEmpty={registrationsRows.length === 0}
          table={
            <DataTable
              caption="Registrations by bucket"
              rowKey={(r) => r.bucket_start}
              columns={[
                {
                  key: 'bucket',
                  label: 'Bucket',
                  render: (r) => bucketLabel(r.bucket_start, filters.bucket),
                },
                {
                  key: 'files',
                  label: 'New files',
                  align: 'end',
                  render: (r) => String(r.new_patient_files),
                },
                {
                  key: 'dependants',
                  label: 'New dependants',
                  align: 'end',
                  render: (r) => String(r.new_dependants),
                },
              ]}
              rows={registrationsRows}
            />
          }
        >
          <BarChart
            categories={registrationsRows.map((p) =>
              bucketLabel(p.bucket_start, filters.bucket),
            )}
            series={[
              {
                key: 'files',
                label: 'New patient files',
                color: 'var(--color-accent)',
                values: registrationsRows.map((p) => p.new_patient_files),
              },
              {
                key: 'dependants',
                label: 'New dependants',
                color: 'var(--color-secondary)',
                values: registrationsRows.map((p) => p.new_dependants),
              },
            ]}
            format={compactNumber}
          />
        </ChartCard>

        <ChartCard
          title="Debtors ageing"
          description={
            debtorsAgeing.data
              ? `As of ${formatShortDate(debtorsAgeing.data.as_of)}`
              : undefined
          }
          isLoading={debtorsAgeing.isLoading}
          isFetching={debtorsAgeing.isFetching}
          error={debtorsAgeing.isError ? debtorsAgeing.error : undefined}
          onRetry={() => void debtorsAgeing.refetch()}
          isEmpty={
            !debtorsAgeing.data ||
            debtorsAgeing.data.total.every((v) => v === 0)
          }
          table={
            debtorsAgeing.data && (
              <DataTable
                caption="Debtors ageing"
                rowKey={(r) => debtorsAgeing.data.bands[r]}
                columns={[
                  {
                    key: 'band',
                    label: 'Band',
                    render: (r: number) => debtorsAgeing.data.bands[r],
                  },
                  {
                    key: 'medical_aid',
                    label: 'Medical aid',
                    align: 'end',
                    render: (r: number) =>
                      formatRand(debtorsAgeing.data.medical_aid[r]),
                  },
                  {
                    key: 'patient',
                    label: 'Patient',
                    align: 'end',
                    render: (r: number) =>
                      formatRand(debtorsAgeing.data.patient[r]),
                  },
                  {
                    key: 'total',
                    label: 'Total',
                    align: 'end',
                    render: (r: number) =>
                      formatRand(debtorsAgeing.data.total[r]),
                  },
                ]}
                rows={debtorsAgeing.data.bands.map((_b, i) => i)}
              />
            )
          }
        >
          {debtorsAgeing.data && (
            <BarChart
              categories={debtorsAgeing.data.bands}
              stacked
              series={[
                {
                  key: 'medical_aid',
                  label: 'Medical aid',
                  color: 'var(--color-accent)',
                  values: debtorsAgeing.data.medical_aid,
                },
                {
                  key: 'patient',
                  label: 'Patient',
                  color: 'var(--color-secondary)',
                  values: debtorsAgeing.data.patient,
                },
              ]}
              format={compactRand}
            />
          )}
        </ChartCard>

        <ChartCard
          title="Claims funnel"
          description="Claims submitted in this range, by current status"
          isLoading={claimsFunnel.isLoading}
          isFetching={claimsFunnel.isFetching}
          error={claimsFunnel.isError ? claimsFunnel.error : undefined}
          onRetry={() => void claimsFunnel.refetch()}
          isEmpty={
            !claimsFunnel.data || claimsFunnel.data.submitted.count === 0
          }
          table={
            claimsFunnel.data && (
              <DataTable
                caption="Claims funnel"
                rowKey={(r) => r.key}
                columns={[
                  { key: 'stage', label: 'Stage', render: (r) => r.label },
                  {
                    key: 'count',
                    label: 'Claims',
                    align: 'end',
                    render: (r) => String(r.count),
                  },
                  {
                    key: 'cents',
                    label: 'Value',
                    align: 'end',
                    render: (r) => formatRand(r.cents),
                  },
                ]}
                rows={(
                  ['submitted', 'accepted', 'rejected', 'paid'] as const
                ).map((k) => ({
                  key: k,
                  label: k[0].toUpperCase() + k.slice(1),
                  ...claimsFunnel.data[k],
                }))}
              />
            )
          }
        >
          {claimsFunnel.data && (
            <ClaimsFunnelChart
              funnel={claimsFunnel.data}
              formatCents={formatRand}
            />
          )}
        </ChartCard>

        <ChartCard
          title="Top rejection reasons"
          isLoading={rejectionReasons.isLoading}
          isFetching={rejectionReasons.isFetching}
          error={rejectionReasons.isError ? rejectionReasons.error : undefined}
          onRetry={() => void rejectionReasons.refetch()}
          isEmpty={(rejectionReasons.data ?? []).length === 0}
          emptyMessage="No rejected claims in this range."
          minHeightClassName="min-h-32"
          headerAction={
            <Link
              to="/claims"
              search={{ status: 'rejected' }}
              className="text-xs font-medium text-accent-text underline underline-offset-4"
            >
              View rejected claims
            </Link>
          }
          table={
            <DataTable
              caption="Top rejection reasons"
              rowKey={(r) => r.reason}
              columns={[
                { key: 'reason', label: 'Reason', render: (r) => r.reason },
                {
                  key: 'count',
                  label: 'Claims',
                  align: 'end',
                  render: (r) => String(r.count),
                },
                {
                  key: 'cents',
                  label: 'Value',
                  align: 'end',
                  render: (r) => formatRand(r.cents),
                },
              ]}
              rows={rejectionReasons.data ?? []}
            />
          }
        >
          <BarList
            items={(rejectionReasons.data ?? []).map((r) => ({
              key: r.reason,
              label: r.reason,
              value: r.count,
            }))}
            format={compactNumber}
          />
        </ChartCard>

        {canViewFinancial && (
          <ChartCard
            title="Revenue by practitioner"
            isLoading={revenueByPractitioner.isLoading}
            isFetching={revenueByPractitioner.isFetching}
            error={
              revenueByPractitioner.isError
                ? revenueByPractitioner.error
                : undefined
            }
            onRetry={() => void revenueByPractitioner.refetch()}
            isEmpty={(revenueByPractitioner.data ?? []).length === 0}
            table={revenueTable(revenueByPractitioner.data ?? [], '')}
          >
            <BarList
              items={(revenueByPractitioner.data ?? []).map((r) => ({
                key: r.id ?? r.label,
                label: r.label,
                value: r.billed_cents,
              }))}
              format={formatRand}
            />
          </ChartCard>
        )}

        <ChartCard
          title="Revenue by medical aid"
          isLoading={revenueByMedicalAid.isLoading}
          isFetching={revenueByMedicalAid.isFetching}
          error={
            revenueByMedicalAid.isError ? revenueByMedicalAid.error : undefined
          }
          onRetry={() => void revenueByMedicalAid.refetch()}
          isEmpty={(revenueByMedicalAid.data ?? []).length === 0}
          table={revenueTable(revenueByMedicalAid.data ?? [], 'Code')}
        >
          <BarList
            items={(revenueByMedicalAid.data ?? []).map((r) => ({
              key: r.id ?? r.label,
              label: r.label,
              value: r.billed_cents,
            }))}
            format={formatRand}
          />
        </ChartCard>

        <ChartCard
          title="Top tariff codes"
          isLoading={revenueByTariff.isLoading}
          isFetching={revenueByTariff.isFetching}
          error={revenueByTariff.isError ? revenueByTariff.error : undefined}
          onRetry={() => void revenueByTariff.refetch()}
          isEmpty={(revenueByTariff.data ?? []).length === 0}
          table={revenueTable(revenueByTariff.data ?? [], 'Code')}
        >
          <BarList
            items={(revenueByTariff.data ?? []).map((r) => ({
              key: r.id ?? r.code ?? r.label,
              label: `${r.code} ${r.label}`,
              value: r.billed_cents,
            }))}
            format={formatRand}
          />
        </ChartCard>

        <ChartCard
          title="Revenue by ICD-10 chapter"
          description="Approximate WHO chapters, derived from the leading code"
          isLoading={revenueByIcd10.isLoading}
          isFetching={revenueByIcd10.isFetching}
          error={revenueByIcd10.isError ? revenueByIcd10.error : undefined}
          onRetry={() => void revenueByIcd10.refetch()}
          isEmpty={(revenueByIcd10.data ?? []).length === 0}
          table={revenueTable(revenueByIcd10.data ?? [], 'Chapter')}
        >
          <BarList
            items={(revenueByIcd10.data ?? []).map((r) => ({
              key: r.code ?? r.label,
              label: r.label,
              value: r.billed_cents,
            }))}
            format={formatRand}
          />
        </ChartCard>
      </div>
    </div>
  )
}
