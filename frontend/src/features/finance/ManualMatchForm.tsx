/** Match one unmatched ERA line to an account and invoice by hand: search
 * for the account (by patient name or membership number), pick one of its
 * open invoices, confirm the amount. */
import { useId, useState } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { useAccountInvoices } from '#/features/billing/api'
import { formatRand } from '#/features/billing/money'
import { useAccountSearch } from '#/features/patients/api'
import { errorMessage } from '#/lib/api/errors'
import { useMatchEraLine } from './api'
import type { EraLine } from './types'

export function ManualMatchForm({
  line,
  onDone,
}: {
  line: EraLine
  onDone: () => void
}) {
  const [query, setQuery] = useState('')
  const [accountId, setAccountId] = useState<string>()
  const [accountLabel, setAccountLabel] = useState<string>()
  const [invoiceId, setInvoiceId] = useState<string>()
  const [amount, setAmount] = useState((line.paid_cents / 100).toFixed(2))
  const search = useAccountSearch(query)
  const invoices = useAccountInvoices(accountId ?? '')
  const match = useMatchEraLine()
  const queryId = useId()
  const invoiceSelectId = useId()

  const selectedInvoice = invoices.data?.find((i) => i.id === invoiceId)

  return (
    <div
      role="group"
      aria-label={`Match line ${line.member_number ?? 'unknown member'}`}
      className="flex flex-col gap-3 rounded-lg border border-border-strong bg-card p-4"
    >
      {!accountId ? (
        <div>
          <label
            htmlFor={queryId}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Find the account (name or membership number)
          </label>
          <input
            id={queryId}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            className="block min-h-11 w-full rounded-lg border border-border bg-page px-3 text-base text-text"
          />
          {search.data && search.data.items.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1">
              {search.data.items.map((p) => (
                <li key={p.account_id}>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountId(p.account_id)
                      setAccountLabel(
                        `${p.first_name} ${p.last_name} (account ${p.account_no})`,
                      )
                    }}
                    className="min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm text-text hover:bg-raised"
                  >
                    {p.first_name} {p.last_name} · account {p.account_no}
                    {p.membership_number
                      ? ` · member ${p.membership_number}`
                      : ''}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <>
          <p className="text-sm text-text">
            Account: <span className="font-semibold">{accountLabel}</span>{' '}
            <button
              type="button"
              onClick={() => {
                setAccountId(undefined)
                setInvoiceId(undefined)
              }}
              className="text-xs font-medium text-accent-text underline underline-offset-4"
            >
              Change
            </button>
          </p>
          <div>
            <label
              htmlFor={invoiceSelectId}
              className="mb-1.5 block text-sm font-medium text-text"
            >
              Invoice
            </label>
            <select
              id={invoiceSelectId}
              value={invoiceId ?? ''}
              onChange={(e) => setInvoiceId(e.target.value || undefined)}
              className="block min-h-11 w-full rounded-lg border border-border bg-page px-3 text-base text-text"
            >
              <option value="">
                {invoices.data ? 'Choose an invoice…' : 'Loading…'}
              </option>
              {(invoices.data ?? [])
                .filter((i) => i.medical_aid_due_cents > 0)
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    Invoice {i.invoice_no} · owes{' '}
                    {formatRand(i.medical_aid_due_cents)}
                  </option>
                ))}
            </select>
          </div>
          <TextField
            label="Amount (R)"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {match.error && <Alert>{errorMessage(match.error)}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button
              busy={match.isPending}
              disabled={!invoiceId || !accountId}
              onClick={() => {
                if (!accountId || !invoiceId) return
                const cents = Math.round(Number(amount) * 100)
                match.mutate(
                  {
                    id: line.id,
                    account_id: accountId,
                    invoice_id: invoiceId,
                    amount_cents: Number.isFinite(cents) ? cents : undefined,
                  },
                  { onSuccess: onDone },
                )
              }}
            >
              Match
            </Button>
            <Button variant="secondary" onClick={onDone}>
              Cancel
            </Button>
          </div>
          {selectedInvoice && (
            <p className="text-sm text-muted">
              The medical aid owes {formatRand(selectedInvoice.medical_aid_due_cents)}{' '}
              on this invoice.
            </p>
          )}
        </>
      )}
    </div>
  )
}
