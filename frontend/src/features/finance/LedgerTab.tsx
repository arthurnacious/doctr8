import { useId, useState } from 'react'

import { Alert, TextField } from '#/components/ui/Field'
import { Button } from '#/components/ui/Button'
import { formatRand } from '#/features/billing/money'
import { td, th, num } from '#/features/billing/tables'
import { formatDate } from '#/features/patients/format'
import { useCan } from '#/lib/auth/session'
import { useRovingRows } from '#/lib/hooks/useRovingRows'
import { errorMessage } from '#/lib/api/errors'
import {
  useCloseLedgerPeriod,
  useLedgerAdjustments,
  useLedgerBalanceCheck,
  useLedgerCloses,
  useLedgerCollections,
  useLedgerJournal,
  useLedgerKindsSummary,
  useLedgerOutstanding,
} from './api'
import type { AdjustmentRow, JournalEntryRow } from './types'

function todayIso(): string {
  return new Date().toLocaleDateString('en-CA')
}

function firstOfMonthIso(): string {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString(
    'en-CA',
  )
}

export function LedgerTab() {
  const canClose = useCan('ledger.manage')
  const [from, setFrom] = useState(firstOfMonthIso())
  const [to, setTo] = useState(todayIso())
  const fromId = useId()
  const toId = useId()
  const range = { from, to }

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label="Report period"
        className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-panel p-4"
      >
        <div>
          <label htmlFor={fromId} className="mb-1.5 block text-sm font-medium text-text">
            From
          </label>
          <input
            id={fromId}
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
            className="block min-h-11 rounded-lg border border-border bg-card px-3 text-base text-text"
          />
        </div>
        <div>
          <label htmlFor={toId} className="mb-1.5 block text-sm font-medium text-text">
            To
          </label>
          <input
            id={toId}
            type="date"
            value={to}
            max={todayIso()}
            onChange={(e) => setTo(e.target.value)}
            className="block min-h-11 rounded-lg border border-border bg-card px-3 text-base text-text"
          />
        </div>
      </section>

      <BalanceCheckPanel />
      <KindsSummaryPanel range={range} />
      <CollectionsPanel range={range} />
      <OutstandingPanel asOf={to} />
      <AdjustmentsPanel range={range} />
      <JournalPanel range={range} />
      <MonthEndClosePanel canClose={canClose} />
    </div>
  )
}

function BalanceCheckPanel() {
  const check = useLedgerBalanceCheck()
  return (
    <section aria-label="Ledger balance check">
      <h2 className="mb-2 text-base font-semibold text-text">Balance check</h2>
      {!check.data ? (
        <p className="py-4 text-sm text-muted">Loading…</p>
      ) : check.data.discrepancies.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-4 py-3 text-sm text-text">
          All balanced — {check.data.accounts_checked} account
          {check.data.accounts_checked === 1 ? '' : 's'} checked, as of{' '}
          {formatDate(check.data.as_of)}.
        </p>
      ) : (
        <div className="rounded-lg border border-red-600 bg-panel px-4 py-3 text-sm text-red-600">
          {check.data.discrepancies.length} account
          {check.data.discrepancies.length === 1 ? '' : 's'} don't tie out —
          this needs investigating before closing a period.
        </div>
      )}
    </section>
  )
}

function KindsSummaryPanel({ range }: { range: { from: string; to: string } }) {
  const summary = useLedgerKindsSummary(range)
  const rows = useRovingRows(summary.data ?? [], () => undefined)
  return (
    <section aria-label="Totals by transaction kind">
      <h2 className="mb-2 text-base font-semibold text-text">
        Totals by kind
      </h2>
      {!summary.data ? (
        <p className="py-4 text-sm text-muted">Loading…</p>
      ) : summary.data.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-4 py-3 text-sm text-muted">
          Nothing posted in this period.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-panel p-2 sm:p-4">
          <table className="w-full min-w-[28rem] text-sm">
            <caption className="sr-only">Transaction totals by kind</caption>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={th}>
                  Kind
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Count
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {summary.data.map((k, index) => (
                <tr
                  key={k.kind}
                  ref={rows.registerRow(index)}
                  tabIndex={index === rows.current ? 0 : -1}
                  onKeyDown={(e) => rows.onKeyDown(e, index)}
                  onFocus={() => rows.setActive(index)}
                  className="border-b border-border last:border-0 focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none"
                >
                  <td className={`${td} py-3 text-text`}>{k.kind}</td>
                  <td className={`${td} ${num} py-3 text-text`}>
                    {k.txn_count}
                  </td>
                  <td className={`${td} ${num} py-3 text-text`}>
                    {formatRand(k.amount_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function CollectionsPanel({ range }: { range: { from: string; to: string } }) {
  const collections = useLedgerCollections(range)
  const rows = useRovingRows(collections.data ?? [], () => undefined)
  return (
    <section aria-label="Daily collections">
      <h2 className="mb-2 text-base font-semibold text-text">
        Collections by day
      </h2>
      {!collections.data ? (
        <p className="py-4 text-sm text-muted">Loading…</p>
      ) : collections.data.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-4 py-3 text-sm text-muted">
          No patient payments or refunds in this period.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-panel p-2 sm:p-4">
          <table className="w-full min-w-[32rem] text-sm">
            <caption className="sr-only">Collections by day and method</caption>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={th}>
                  Date
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Cash
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Card
                </th>
                <th scope="col" className={`${th} text-right`}>
                  EFT
                </th>
              </tr>
            </thead>
            <tbody>
              {collections.data.map((c, index) => (
                <tr
                  key={c.txn_date}
                  ref={rows.registerRow(index)}
                  tabIndex={index === rows.current ? 0 : -1}
                  onKeyDown={(e) => rows.onKeyDown(e, index)}
                  onFocus={() => rows.setActive(index)}
                  className="border-b border-border last:border-0 focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none"
                >
                  <td className={`${td} py-3 text-muted`}>
                    {formatDate(c.txn_date)}
                  </td>
                  <td className={`${td} ${num} py-3 text-text`}>
                    {formatRand(c.cash_cents)}
                  </td>
                  <td className={`${td} ${num} py-3 text-text`}>
                    {formatRand(c.card_cents)}
                  </td>
                  <td className={`${td} ${num} py-3 text-text`}>
                    {formatRand(c.eft_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function OutstandingPanel({ asOf }: { asOf: string }) {
  const outstanding = useLedgerOutstanding(asOf)
  return (
    <section aria-label="Outstanding, practice-wide">
      <h2 className="mb-2 text-base font-semibold text-text">
        Outstanding as of {formatDate(asOf)}
      </h2>
      {!outstanding.data ? (
        <p className="py-4 text-sm text-muted">Loading…</p>
      ) : (
        <div className="grid gap-4 rounded-lg border border-border bg-panel p-4 sm:grid-cols-2">
          <div>
            <p className="text-sm text-muted">Owed by medical aids</p>
            <p className="text-lg font-semibold tabular-nums text-text">
              {formatRand(outstanding.data.medical_aid_cents)}
            </p>
          </div>
          <div>
            <p className="text-sm text-muted">Owed by patients</p>
            <p className="text-lg font-semibold tabular-nums text-text">
              {formatRand(outstanding.data.patient_cents)}
            </p>
          </div>
        </div>
      )}
    </section>
  )
}

function AdjustmentsPanel({ range }: { range: { from: string; to: string } }) {
  const adjustments = useLedgerAdjustments(range)
  const rows = useRovingRows<AdjustmentRow, HTMLTableRowElement>(
    adjustments.data ?? [],
    () => undefined,
  )
  return (
    <section aria-label="Adjustments: journals, transfers and reversals">
      <h2 className="mb-2 text-base font-semibold text-text">Adjustments</h2>
      {!adjustments.data ? (
        <p className="py-4 text-sm text-muted">Loading…</p>
      ) : adjustments.data.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-4 py-3 text-sm text-muted">
          No journals, transfers or reversals in this period.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-panel p-2 sm:p-4">
          <table className="w-full min-w-[48rem] text-sm">
            <caption className="sr-only">Adjustments in this period</caption>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={th}>
                  Date
                </th>
                <th scope="col" className={th}>
                  Account
                </th>
                <th scope="col" className={th}>
                  Kind
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Amount
                </th>
                <th scope="col" className={th}>
                  Reason
                </th>
                <th scope="col" className={th}>
                  By
                </th>
              </tr>
            </thead>
            <tbody>
              {adjustments.data.map((a, index) => (
                <tr
                  key={a.transaction_id}
                  ref={rows.registerRow(index)}
                  tabIndex={index === rows.current ? 0 : -1}
                  onKeyDown={(e) => rows.onKeyDown(e, index)}
                  onFocus={() => rows.setActive(index)}
                  aria-label={`Adjustment on account ${a.account_no}`}
                  className="border-b border-border last:border-0 focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none"
                >
                  <td className={`${td} py-3 text-muted`}>
                    {formatDate(a.txn_date)}
                  </td>
                  <td className={`${td} py-3 font-mono text-text`}>
                    #{a.account_no}
                  </td>
                  <td className={`${td} py-3 text-text`}>{a.kind}</td>
                  <td className={`${td} ${num} py-3 text-text`}>
                    {formatRand(a.amount_cents)}
                  </td>
                  <td className={`${td} py-3 text-muted`}>
                    {a.reason_name ?? a.notes ?? '—'}
                  </td>
                  <td className={`${td} py-3 text-muted`}>
                    {a.created_by_name ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function JournalPanel({ range }: { range: { from: string; to: string } }) {
  const [page, setPage] = useState(1)
  const journal = useLedgerJournal(range, page)
  const rows = useRovingRows<JournalEntryRow, HTMLTableRowElement>(
    journal.data?.items ?? [],
    () => undefined,
  )
  const totalPages = journal.data
    ? Math.max(1, Math.ceil(journal.data.total / journal.data.page_size))
    : 1

  return (
    <section aria-label="Journal: every posting this period">
      <h2 className="mb-2 text-base font-semibold text-text">
        Journal ({journal.data?.total ?? 0})
      </h2>
      {!journal.data ? (
        <p className="py-4 text-sm text-muted">Loading…</p>
      ) : journal.data.items.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-4 py-3 text-sm text-muted">
          Nothing posted in this period.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-border bg-panel p-2 sm:p-4">
            <table className="w-full min-w-[48rem] text-sm">
              <caption className="sr-only">Every transaction posted in this period</caption>
              <thead className="border-b border-border">
                <tr>
                  <th scope="col" className={th}>
                    Date
                  </th>
                  <th scope="col" className={th}>
                    Account
                  </th>
                  <th scope="col" className={th}>
                    Kind
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Amount
                  </th>
                  <th scope="col" className={th}>
                    Reference
                  </th>
                  <th scope="col" className={th}>
                    By
                  </th>
                </tr>
              </thead>
              <tbody>
                {journal.data.items.map((j, index) => (
                  <tr
                    key={j.transaction_id}
                    ref={rows.registerRow(index)}
                    tabIndex={index === rows.current ? 0 : -1}
                    onKeyDown={(e) => rows.onKeyDown(e, index)}
                    onFocus={() => rows.setActive(index)}
                    aria-label={`Transaction on account ${j.account_no}`}
                    className="border-b border-border last:border-0 focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none"
                  >
                    <td className={`${td} py-3 text-muted`}>
                      {formatDate(j.txn_date)}
                    </td>
                    <td className={`${td} py-3 font-mono text-text`}>
                      #{j.account_no}
                    </td>
                    <td className={`${td} py-3 text-text`}>{j.kind}</td>
                    <td className={`${td} ${num} py-3 text-text`}>
                      {formatRand(j.amount_cents)}
                    </td>
                    <td className={`${td} py-3 font-mono text-muted`}>
                      {j.reference ?? j.reason_name ?? '—'}
                    </td>
                    <td className={`${td} py-3 text-muted`}>
                      {j.created_by_name ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="mt-2 flex items-center gap-3">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <span className="text-sm text-muted">
                Page {page} of {totalPages}
              </span>
              <Button
                variant="secondary"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function MonthEndClosePanel({ canClose }: { canClose: boolean }) {
  const closes = useLedgerCloses()
  const close = useCloseLedgerPeriod()
  const [periodEnd, setPeriodEnd] = useState('')

  return (
    <section aria-label="Month-end close">
      <h2 className="mb-2 text-base font-semibold text-text">
        Month-end close
      </h2>

      {canClose && (
        <div className="mb-3 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-panel p-4">
          <TextField
            label="Close through (last day of month)"
            type="date"
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
          />
          {close.error && <Alert>{errorMessage(close.error)}</Alert>}
          <Button
            busy={close.isPending}
            disabled={!periodEnd}
            onClick={() =>
              close.mutate(periodEnd, { onSuccess: () => setPeriodEnd('') })
            }
          >
            Close period
          </Button>
        </div>
      )}

      {!closes.data ? (
        <p className="py-4 text-sm text-muted">Loading…</p>
      ) : closes.data.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-4 py-3 text-sm text-muted">
          No period has been closed yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {closes.data.map((c) => (
            <li
              key={c.id}
              className="rounded-lg border border-border bg-panel px-4 py-3 text-sm text-text"
            >
              Closed through {formatDate(c.period_end)} — invoiced{' '}
              {formatRand(c.invoiced_cents)}, collected{' '}
              {formatRand(c.collected_cents)}, written off{' '}
              {formatRand(c.written_off_cents)}; outstanding{' '}
              {formatRand(
                c.outstanding_medical_aid_cents + c.outstanding_patient_cents,
              )}
              .
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
