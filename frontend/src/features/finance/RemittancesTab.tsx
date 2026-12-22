import { Fragment, useId, useState } from 'react'

import { Alert } from '#/components/ui/Field'
import { Button } from '#/components/ui/Button'
import { formatRand } from '#/features/billing/money'
import { num, td, th } from '#/features/billing/tables'
import { formatDate } from '#/features/patients/format'
import { useSchemes } from '#/features/patients/api'
import { useCan } from '#/lib/auth/session'
import { useRovingRows } from '#/lib/hooks/useRovingRows'
import { errorMessage } from '#/lib/api/errors'
import {
  useEraLines,
  useIgnoreEraLine,
  useImportEra,
  useRemittance,
  useRemittances,
} from './api'
import { ManualMatchForm } from './ManualMatchForm'
import type { EraLine, RemittanceSummary } from './types'

export function RemittancesTab() {
  const canManage = useCan('payments.manage')
  const schemes = useSchemes()
  const [schemeId, setSchemeId] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [matching, setMatching] = useState<string>()
  const remittances = useRemittances(false)
  const unmatched = useEraLines('unmatched')
  const ignore = useIgnoreEraLine()
  const doImport = useImportEra()
  const schemeSelectId = useId()

  const rem = useRovingRows<RemittanceSummary, HTMLTableRowElement>(
    remittances.data ?? [],
    (r) =>
      setExpanded((prev) => {
        const next = new Set(prev)
        if (next.has(r.id)) next.delete(r.id)
        else next.add(r.id)
        return next
      }),
  )
  const unm = useRovingRows<EraLine, HTMLTableRowElement>(
    unmatched.data ?? [],
    (l) => {
      if (canManage) setMatching(l.id)
    },
  )

  return (
    <div className="flex flex-col gap-6">
      {canManage && (
        <div
          role="group"
          aria-label="Import a remittance"
          className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-panel p-4"
        >
          <div>
            <label
              htmlFor={schemeSelectId}
              className="mb-1.5 block text-sm font-medium text-text"
            >
              Scheme
            </label>
            <select
              id={schemeSelectId}
              value={schemeId}
              onChange={(e) => setSchemeId(e.target.value)}
              className="block min-h-11 w-56 rounded-lg border border-border bg-card px-3 text-base text-text"
            >
              <option value="">Choose a scheme…</option>
              {(schemes.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <Button
            busy={doImport.isPending}
            disabled={!schemeId}
            onClick={() => doImport.mutate(schemeId)}
          >
            Import ERA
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

      <section aria-label="Needs review">
        <h2 className="mb-2 text-base font-semibold text-text">
          Needs review ({unmatched.data?.length ?? 0})
        </h2>
        {!unmatched.data ? (
          <p className="py-6 text-center text-sm text-muted">Loading…</p>
        ) : unmatched.data.length === 0 ? (
          <p className="rounded-lg border border-border bg-panel px-5 py-6 text-center text-sm text-muted">
            Nothing waiting on a match.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-panel p-2 sm:p-4">
            <table className="w-full min-w-[46rem] text-sm">
              <caption className="sr-only">Unmatched remittance lines</caption>
              <thead className="border-b border-border">
                <tr>
                  <th scope="col" className={th}>
                    Scheme
                  </th>
                  <th scope="col" className={th}>
                    Member
                  </th>
                  <th scope="col" className={th}>
                    Code
                  </th>
                  <th scope="col" className={`${th} hidden sm:table-cell`}>
                    Date
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Paid
                  </th>
                  <th scope="col" className={`${th} hidden md:table-cell`}>
                    Reason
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
                      ref={unm.registerRow(index)}
                      tabIndex={index === unm.current ? 0 : -1}
                      onKeyDown={(e) => unm.onKeyDown(e, index)}
                      onFocus={() => unm.setActive(index)}
                      onClick={() => canManage && setMatching(l.id)}
                      aria-label={
                        canManage
                          ? `Match the line for ${l.member_number ?? 'an unknown member'}`
                          : `Line for ${l.member_number ?? 'an unknown member'}`
                      }
                      className={`border-b border-border last:border-0 focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none ${canManage ? 'cursor-pointer hover:bg-raised' : ''}`}
                    >
                      <td className={`${td} py-3 text-text`}>
                        {l.scheme_name}
                      </td>
                      <td className={`${td} py-3 text-text`}>
                        {l.member_number ?? '—'}
                      </td>
                      <td className={`${td} py-3 font-mono text-muted`}>
                        {l.tariff_code}
                      </td>
                      <td
                        className={`${td} hidden py-3 tabular-nums text-muted sm:table-cell`}
                      >
                        {formatDate(l.service_date)}
                      </td>
                      <td className={`${td} ${num} py-3 text-text`}>
                        {formatRand(l.paid_cents)}
                      </td>
                      <td
                        className={`${td} hidden py-3 text-muted md:table-cell`}
                      >
                        {l.reason_text ?? '—'}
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
                        <td colSpan={7} className="p-2">
                          <ManualMatchForm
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

      <section aria-label="All remittances">
        <h2 className="mb-2 text-base font-semibold text-text">
          Remittances
        </h2>
        {!remittances.data ? (
          <p className="py-6 text-center text-sm text-muted">Loading…</p>
        ) : remittances.data.length === 0 ? (
          <p className="rounded-lg border border-border bg-panel px-5 py-6 text-center text-sm text-muted">
            No remittances captured yet.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-panel p-2 sm:p-4">
            <table className="w-full min-w-[42rem] text-sm">
              <caption className="sr-only">Remittances</caption>
              <thead className="border-b border-border">
                <tr>
                  <th scope="col" className={th}>
                    Scheme
                  </th>
                  <th scope="col" className={th}>
                    Reference
                  </th>
                  <th scope="col" className={`${th} hidden sm:table-cell`}>
                    Received
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Total
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Unallocated
                  </th>
                </tr>
              </thead>
              <tbody>
                {remittances.data.map((r, index) => (
                  <Fragment key={r.id}>
                    <tr
                      ref={rem.registerRow(index)}
                      tabIndex={index === rem.current ? 0 : -1}
                      onKeyDown={(e) => rem.onKeyDown(e, index)}
                      onFocus={() => rem.setActive(index)}
                      onClick={() =>
                        setExpanded((prev) => {
                          const next = new Set(prev)
                          if (next.has(r.id)) next.delete(r.id)
                          else next.add(r.id)
                          return next
                        })
                      }
                      aria-expanded={expanded.has(r.id)}
                      aria-label={`Remittance ${r.reference}`}
                      className="cursor-pointer border-b border-border last:border-0 hover:bg-raised focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none"
                    >
                      <td className={`${td} py-3 text-text`}>
                        {r.scheme_name}
                      </td>
                      <td className={`${td} py-3 font-mono text-text`}>
                        {r.reference}
                      </td>
                      <td
                        className={`${td} hidden py-3 tabular-nums text-muted sm:table-cell`}
                      >
                        {formatDate(r.received_date)}
                      </td>
                      <td className={`${td} ${num} py-3 text-text`}>
                        {formatRand(r.total_cents)}
                      </td>
                      <td className={`${td} ${num} py-3 text-text`}>
                        {formatRand(r.unallocated_cents)}
                      </td>
                    </tr>
                    {expanded.has(r.id) && (
                      <tr>
                        <td colSpan={5} className="p-2">
                          <RemittanceAllocations remittanceId={r.id} />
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
    </div>
  )
}

function RemittanceAllocations({ remittanceId }: { remittanceId: string }) {
  const remittance = useRemittance(remittanceId)
  if (!remittance.data) {
    return <p className="p-3 text-sm text-muted">Loading…</p>
  }
  if (remittance.data.allocations.length === 0) {
    return (
      <p className="rounded-lg border border-border bg-card p-3 text-sm text-muted">
        Nothing allocated from this remittance yet.
      </p>
    )
  }
  return (
    <ul
      aria-label="Allocations"
      className="flex flex-col gap-1 rounded-lg border border-border bg-card p-3 text-sm"
    >
      {remittance.data.allocations.map((a) => (
        <li
          key={a.transaction_id}
          className="flex justify-between gap-4 text-text"
        >
          <span>
            Account {a.account_no} · {formatDate(a.txn_date)}
          </span>
          <span className="tabular-nums">
            {formatRand(Math.abs(a.amount_cents))}
          </span>
        </li>
      ))}
    </ul>
  )
}
