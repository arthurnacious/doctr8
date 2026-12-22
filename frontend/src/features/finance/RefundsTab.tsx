import { Fragment, useId, useState } from 'react'

import { Alert, TextField } from '#/components/ui/Field'
import { Button } from '#/components/ui/Button'
import { useLocations } from '#/features/booking/api'
import { formatRand } from '#/features/billing/money'
import { td, th } from '#/features/billing/tables'
import { useCan } from '#/lib/auth/session'
import { useRovingRows } from '#/lib/hooks/useRovingRows'
import { errorMessage } from '#/lib/api/errors'
import { useCreditBalances, useRefund } from './api'
import type { CreditBalance } from './types'

export function RefundsTab() {
  const canManage = useCan('payments.manage')
  const balances = useCreditBalances()
  const [refunding, setRefunding] = useState<string>()
  const { current, registerRow, onKeyDown, setActive } = useRovingRows<
    CreditBalance,
    HTMLTableRowElement
  >(balances.data ?? [], (b) => {
    if (canManage) setRefunding(b.account_id)
  })

  return (
    <div className="flex flex-col gap-4">
      {!balances.data ? (
        <p className="py-12 text-center text-sm text-muted">Loading…</p>
      ) : balances.data.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-5 py-10 text-center text-sm text-muted">
          No accounts carry unallocated credit right now.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-panel p-2 sm:p-4">
          <table className="w-full min-w-[34rem] text-sm">
            <caption className="sr-only">Accounts with credit</caption>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={th}>
                  Account
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Credit
                </th>
                <th scope="col" className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {balances.data.map((b, index) => (
                <Fragment key={b.account_id}>
                  <tr
                    ref={registerRow(index)}
                    tabIndex={index === current ? 0 : -1}
                    onKeyDown={(e) => onKeyDown(e, index)}
                    onFocus={() => setActive(index)}
                    onClick={() => canManage && setRefunding(b.account_id)}
                    aria-label={
                      canManage
                        ? `Refund ${b.guarantor_name}`
                        : `Credit for ${b.guarantor_name}`
                    }
                    className={`border-b border-border last:border-0 focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none ${canManage ? 'cursor-pointer hover:bg-raised' : ''}`}
                  >
                    <td className={`${td} py-3 text-text`}>
                      {b.guarantor_name}{' '}
                      <span className="tabular-nums text-muted">
                        (#{b.account_no})
                      </span>
                    </td>
                    <td className={`${td} py-3 text-right tabular-nums text-text`}>
                      {formatRand(-b.unallocated_cents)}
                    </td>
                    <td className={td} onClick={(e) => e.stopPropagation()}>
                      {canManage && (
                        <Button
                          variant="secondary"
                          onClick={() => setRefunding(b.account_id)}
                        >
                          Refund
                        </Button>
                      )}
                    </td>
                  </tr>
                  {refunding === b.account_id && (
                    <tr>
                      <td colSpan={3} className="p-2">
                        <RefundForm
                          balance={b}
                          onDone={() => setRefunding(undefined)}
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
    </div>
  )
}

function RefundForm({
  balance,
  onDone,
}: {
  balance: CreditBalance
  onDone: () => void
}) {
  const [method, setMethod] = useState('eft')
  const [amount, setAmount] = useState(
    (-balance.unallocated_cents / 100).toFixed(2),
  )
  const [reference, setReference] = useState('')
  const locations = useLocations()
  const multipleLocations = (locations.data?.length ?? 0) > 1
  const singleLocationId =
    locations.data?.length === 1 ? locations.data[0].id : undefined
  const [locationId, setLocationId] = useState('')
  const locationSelectId = useId()
  const refund = useRefund()

  return (
    <div
      role="group"
      aria-label={`Refund ${balance.guarantor_name}`}
      className="flex flex-col gap-3 rounded-lg border border-border-strong bg-card p-4"
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-text">
            Method
          </label>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="block min-h-11 w-full rounded-lg border border-border bg-page px-3 text-base text-text"
          >
            <option value="cash">Cash</option>
            <option value="card">Card</option>
            <option value="eft">EFT</option>
          </select>
        </div>
        <TextField
          label="Amount (R)"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <TextField
          label="Reference (optional)"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
        {multipleLocations && (
          <div>
            <label
              htmlFor={locationSelectId}
              className="mb-1.5 block text-sm font-medium text-text"
            >
              Location (for cash-up)
            </label>
            <select
              id={locationSelectId}
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="block min-h-11 w-full rounded-lg border border-border bg-page px-3 text-base text-text"
            >
              <option value="">Choose a location…</option>
              {locations.data?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {refund.error && <Alert>{errorMessage(refund.error)}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button
          busy={refund.isPending}
          onClick={() => {
            const cents = Math.round(Number(amount) * 100)
            if (!Number.isFinite(cents) || cents <= 0) return
            refund.mutate(
              {
                account_id: balance.account_id,
                method,
                amount_cents: cents,
                reference: reference || undefined,
                location_id: singleLocationId ?? (locationId || undefined),
              },
              { onSuccess: onDone },
            )
          }}
        >
          Refund
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
