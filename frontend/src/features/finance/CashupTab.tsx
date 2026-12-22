import { Fragment, useId, useState } from 'react'

import { Alert, TextField } from '#/components/ui/Field'
import { Button } from '#/components/ui/Button'
import { useLocations } from '#/features/booking/api'
import { formatRand } from '#/features/billing/money'
import { td, th, num } from '#/features/billing/tables'
import { formatDate } from '#/features/patients/format'
import { useCan } from '#/lib/auth/session'
import { useRovingRows } from '#/lib/hooks/useRovingRows'
import { errorMessage } from '#/lib/api/errors'
import {
  useBankLines,
  useCashUp,
  useCloseCashUp,
  useIgnoreBankLine,
  useImportBankStatement,
  useMatchBankLine,
} from './api'
import type { BankLine } from './types'

function todayIso(): string {
  return new Date().toLocaleDateString('en-CA')
}

export function CashupTab() {
  const canManage = useCan('cashup.manage')
  const locations = useLocations()
  const [locationId, setLocationId] = useState('')
  const [date, setDate] = useState(todayIso())
  const locationSelectId = useId()
  const dateInputId = useId()

  const effectiveLocationId =
    locationId || (locations.data?.length === 1 ? locations.data[0].id : '')
  const summary = useCashUp(effectiveLocationId, date)

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Daily cash-up">
        <h2 className="mb-2 text-base font-semibold text-text">Cash-up</h2>
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-panel p-4">
          <div>
            <label
              htmlFor={locationSelectId}
              className="mb-1.5 block text-sm font-medium text-text"
            >
              Location
            </label>
            <select
              id={locationSelectId}
              value={effectiveLocationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="block min-h-11 w-56 rounded-lg border border-border bg-card px-3 text-base text-text"
            >
              <option value="">Choose a location…</option>
              {(locations.data ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor={dateInputId}
              className="mb-1.5 block text-sm font-medium text-text"
            >
              Date
            </label>
            <input
              id={dateInputId}
              type="date"
              value={date}
              max={todayIso()}
              onChange={(e) => setDate(e.target.value)}
              className="block min-h-11 rounded-lg border border-border bg-card px-3 text-base text-text"
            />
          </div>
        </div>

        {effectiveLocationId &&
          (summary.data ? (
            <CashUpPanel
              locationId={effectiveLocationId}
              date={date}
              canManage={canManage}
              expected={summary.data.expected}
              closed={summary.data.closed}
            />
          ) : (
            <p className="mt-3 py-6 text-center text-sm text-muted">
              Loading…
            </p>
          ))}
      </section>

      <BankReconciliation canManage={canManage} />
    </div>
  )
}

function CashUpPanel({
  locationId,
  date,
  canManage,
  expected,
  closed,
}: {
  locationId: string
  date: string
  canManage: boolean
  expected: { cash_cents: number; card_cents: number; eft_cents: number }
  closed: {
    counted_cash_cents: number
    counted_card_cents: number
    counted_eft_cents: number
    variance_cents: number
    notes: string | null
    closed_at: string
  } | null
}) {
  const close = useCloseCashUp()
  const [cash, setCash] = useState((expected.cash_cents / 100).toFixed(2))
  const [card, setCard] = useState((expected.card_cents / 100).toFixed(2))
  const [eft, setEft] = useState((expected.eft_cents / 100).toFixed(2))
  const [notes, setNotes] = useState('')

  return (
    <div className="mt-3 rounded-lg border border-border bg-panel p-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <p className="text-sm text-muted">Expected cash</p>
          <p className="text-lg font-semibold tabular-nums text-text">
            {formatRand(expected.cash_cents)}
          </p>
        </div>
        <div>
          <p className="text-sm text-muted">Expected card</p>
          <p className="text-lg font-semibold tabular-nums text-text">
            {formatRand(expected.card_cents)}
          </p>
        </div>
        <div>
          <p className="text-sm text-muted">Expected EFT</p>
          <p className="text-lg font-semibold tabular-nums text-text">
            {formatRand(expected.eft_cents)}
          </p>
        </div>
      </div>

      {closed ? (
        <div className="mt-4 rounded-lg border border-border-strong bg-card p-3 text-sm">
          <p className="text-text">
            Closed {formatDate(closed.closed_at)} · counted{' '}
            {formatRand(
              closed.counted_cash_cents +
                closed.counted_card_cents +
                closed.counted_eft_cents,
            )}{' '}
            ·{' '}
            <span
              className={
                closed.variance_cents === 0
                  ? 'text-text'
                  : closed.variance_cents > 0
                    ? 'text-amber-600'
                    : 'text-red-600'
              }
            >
              variance {formatRand(closed.variance_cents)}
            </span>
          </p>
          {closed.notes && (
            <p className="mt-1 text-muted">{closed.notes}</p>
          )}
        </div>
      ) : (
        canManage && (
          <div className="mt-4 flex flex-col gap-3">
            <div className="grid gap-4 sm:grid-cols-3">
              <TextField
                label="Counted cash (R)"
                inputMode="decimal"
                value={cash}
                onChange={(e) => setCash(e.target.value)}
              />
              <TextField
                label="Counted card (R)"
                inputMode="decimal"
                value={card}
                onChange={(e) => setCard(e.target.value)}
              />
              <TextField
                label="Counted EFT (R)"
                inputMode="decimal"
                value={eft}
                onChange={(e) => setEft(e.target.value)}
              />
            </div>
            <TextField
              label="Notes (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            {close.error && <Alert>{errorMessage(close.error)}</Alert>}
            <div>
              <Button
                busy={close.isPending}
                onClick={() => {
                  const cents = (v: string) =>
                    Math.max(0, Math.round(Number(v) * 100) || 0)
                  close.mutate({
                    location_id: locationId,
                    business_date: date,
                    counted_cash_cents: cents(cash),
                    counted_card_cents: cents(card),
                    counted_eft_cents: cents(eft),
                    notes: notes || undefined,
                  })
                }}
              >
                Close cash-up
              </Button>
            </div>
          </div>
        )
      )}
    </div>
  )
}

function BankReconciliation({ canManage }: { canManage: boolean }) {
  const [matching, setMatching] = useState<string>()
  const unmatched = useBankLines('unmatched')
  const doImport = useImportBankStatement()
  const ignore = useIgnoreBankLine()

  const rows = useRovingRows<BankLine, HTMLTableRowElement>(
    unmatched.data ?? [],
    (l) => {
      if (canManage) setMatching(l.id)
    },
  )

  return (
    <section aria-label="Bank reconciliation">
      <h2 className="mb-2 text-base font-semibold text-text">
        Bank reconciliation
      </h2>
      {canManage && (
        <div
          role="group"
          aria-label="Import a bank statement"
          className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-panel p-4"
        >
          <Button busy={doImport.isPending} onClick={() => doImport.mutate()}>
            Import bank statement
          </Button>
          {doImport.isSuccess && (
            <p className="text-sm text-muted">
              Imported {doImport.data.lines_imported}, matched{' '}
              {doImport.data.lines_matched}, {doImport.data.lines_unmatched}{' '}
              left for review.
            </p>
          )}
          {doImport.isError && <Alert>{errorMessage(doImport.error)}</Alert>}
        </div>
      )}

      <h3 className="mb-2 text-sm font-semibold text-text">
        Needs review ({unmatched.data?.length ?? 0})
      </h3>
      {!unmatched.data ? (
        <p className="py-6 text-center text-sm text-muted">Loading…</p>
      ) : unmatched.data.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-5 py-6 text-center text-sm text-muted">
          Nothing waiting on a match.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-panel p-2 sm:p-4">
          <table className="w-full min-w-[42rem] text-sm">
            <caption className="sr-only">Unmatched bank statement lines</caption>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={th}>
                  Date
                </th>
                <th scope="col" className={th}>
                  Description
                </th>
                <th scope="col" className={th}>
                  Reference
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Amount
                </th>
                <th scope="col" className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {unmatched.data.map((l, index) => (
                <Fragment key={l.id}>
                  <tr
                    ref={rows.registerRow(index)}
                    tabIndex={index === rows.current ? 0 : -1}
                    onKeyDown={(e) => rows.onKeyDown(e, index)}
                    onFocus={() => rows.setActive(index)}
                    onClick={() => canManage && setMatching(l.id)}
                    aria-label={`Bank line: ${l.description}`}
                    className={`border-b border-border last:border-0 focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none ${canManage ? 'cursor-pointer hover:bg-raised' : ''}`}
                  >
                    <td className={`${td} py-3 text-muted`}>
                      {formatDate(l.txn_date)}
                    </td>
                    <td className={`${td} py-3 text-text`}>
                      {l.description}
                    </td>
                    <td className={`${td} py-3 font-mono text-muted`}>
                      {l.reference ?? '—'}
                    </td>
                    <td className={`${td} ${num} py-3 text-text`}>
                      {formatRand(l.amount_cents)}
                    </td>
                    <td className={td} onClick={(e) => e.stopPropagation()}>
                      {canManage && (
                        <>
                          <Button
                            variant="secondary"
                            onClick={() => setMatching(l.id)}
                          >
                            Match
                          </Button>{' '}
                          <Button
                            variant="ghost"
                            busy={ignore.isPending}
                            onClick={() => ignore.mutate(l.id)}
                          >
                            Ignore
                          </Button>
                        </>
                      )}
                    </td>
                  </tr>
                  {matching === l.id && (
                    <tr>
                      <td colSpan={5} className="p-2">
                        <BankMatchForm
                          line={l}
                          onDone={() => setMatching(undefined)}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function BankMatchForm({
  line,
  onDone,
}: {
  line: BankLine
  onDone: () => void
}) {
  const [transactionId, setTransactionId] = useState('')
  const match = useMatchBankLine()

  return (
    <div
      role="group"
      aria-label={`Match the line for ${line.description}`}
      className="flex flex-col gap-3 rounded-lg border border-border-strong bg-card p-4"
    >
      <p className="text-sm text-muted">
        {formatDate(line.txn_date)} · {formatRand(line.amount_cents)} ·{' '}
        {line.description}
      </p>
      <TextField
        label="Transaction ID"
        hint="The id of the already-posted payment or remittance this deposit belongs to."
        value={transactionId}
        onChange={(e) => setTransactionId(e.target.value)}
      />
      {match.error && <Alert>{errorMessage(match.error)}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button
          busy={match.isPending}
          disabled={!transactionId}
          onClick={() =>
            match.mutate(
              { id: line.id, transactionId },
              { onSuccess: onDone },
            )
          }
        >
          Match
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
