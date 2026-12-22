import { useId, useState } from 'react'

import { TextField } from '#/components/ui/Field'
import { formatRand } from '#/features/billing/money'
import { num, td, th } from '#/features/billing/tables'
import { formatDate } from '#/features/patients/format'
import { useRovingRows } from '#/lib/hooks/useRovingRows'
import { usePayments } from './api'
import type { PaymentListItem } from './types'

function kindLabel(kind: PaymentListItem['kind']): string {
  return kind === 'remittance' ? 'Scheme' : 'Patient'
}

function allocationLabel(p: PaymentListItem): string {
  if (p.allocated_cents >= p.amount_cents) return 'Fully allocated'
  if (p.allocated_cents > 0) return 'Partly allocated'
  return 'Unallocated'
}

export function PaymentsTab() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [method, setMethod] = useState('')
  const payments = usePayments({
    from: from || undefined,
    to: to || undefined,
    method: method || undefined,
  })
  const methodId = useId()
  const { current, registerRow, onKeyDown, setActive } = useRovingRows<
    PaymentListItem,
    HTMLTableRowElement
  >(payments.data ?? [], () => undefined)

  return (
    <div className="flex flex-col gap-4">
      <div
        role="group"
        aria-label="Filter payments"
        className="grid gap-4 rounded-lg border border-border bg-panel p-4 sm:grid-cols-3"
      >
        <TextField
          label="From"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          label="To"
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
        <div>
          <label
            htmlFor={methodId}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Method
          </label>
          <select
            id={methodId}
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text"
          >
            <option value="">Any</option>
            <option value="cash">Cash</option>
            <option value="card">Card</option>
            <option value="eft">EFT</option>
          </select>
        </div>
      </div>

      {!payments.data ? (
        <p className="py-12 text-center text-sm text-muted">Loading…</p>
      ) : payments.data.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-5 py-10 text-center text-sm text-muted">
          No payments match this view.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-panel p-2 sm:p-4">
          <table className="w-full min-w-[50rem] text-sm">
            <caption className="sr-only">Payments</caption>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={th}>
                  Date
                </th>
                <th scope="col" className={th}>
                  Kind
                </th>
                <th scope="col" className={th}>
                  Account
                </th>
                <th scope="col" className={`${th} hidden md:table-cell`}>
                  Scheme
                </th>
                <th scope="col" className={`${th} hidden sm:table-cell`}>
                  Method / reference
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Amount
                </th>
                <th scope="col" className={th}>
                  Allocation
                </th>
                <th scope="col" className={`${th} hidden lg:table-cell`}>
                  Captured by
                </th>
              </tr>
            </thead>
            <tbody>
              {payments.data.map((p, index) => (
                <tr
                  key={p.id}
                  ref={registerRow(index)}
                  tabIndex={index === current ? 0 : -1}
                  onKeyDown={(e) => onKeyDown(e, index)}
                  onFocus={() => setActive(index)}
                  aria-label={`Payment on account ${p.account_no}`}
                  className="border-b border-border last:border-0 focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none"
                >
                  <td
                    className={`${td} whitespace-nowrap py-3 tabular-nums text-muted`}
                  >
                    {formatDate(p.txn_date)}
                  </td>
                  <td className={`${td} py-3 text-text`}>
                    {kindLabel(p.kind)}
                  </td>
                  <td className={`${td} py-3 text-text`}>
                    {p.guarantor_name}{' '}
                    <span className="tabular-nums text-muted">
                      (#{p.account_no})
                    </span>
                  </td>
                  <td className={`${td} hidden py-3 text-muted md:table-cell`}>
                    {p.scheme_name ?? '—'}
                  </td>
                  <td
                    className={`${td} hidden py-3 text-muted sm:table-cell`}
                  >
                    {(p.payment_method ?? '—').toUpperCase()}
                    {p.reference ? ` · ${p.reference}` : ''}
                  </td>
                  <td className={`${td} ${num} py-3 text-text`}>
                    {formatRand(p.amount_cents)}
                  </td>
                  <td className={`${td} py-3 text-muted`}>
                    {allocationLabel(p)}
                  </td>
                  <td
                    className={`${td} hidden py-3 text-muted lg:table-cell`}
                  >
                    {p.captured_by_name ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
