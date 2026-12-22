/**
 * One claim: the invoice it's for, the scheme's response per line, the
 * status timeline, and the actions available at its current status.
 */
import { Link } from '@tanstack/react-router'

import { InvoiceLinesTable } from '../billing/InvoiceView'
import { claimLabel } from '../billing/invoice'
import { formatRand } from '../billing/money'
import { num, td, th } from '../billing/tables'
import { formatDate } from '../patients/format'
import { ClaimActions } from './ClaimActions'
import type { ClaimDetail } from './types'
import type { Invoice } from '../billing/types'

export function ClaimDetailView({
  claim,
  invoice,
}: {
  claim: ClaimDetail
  invoice: Invoice
}) {
  return (
    <div className="flex flex-col gap-6">
      <header className="grid gap-5 rounded-lg border border-border bg-panel p-5 md:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-subtle">
            Invoice
          </p>
          <p className="mt-1 text-lg font-semibold text-text">
            <Link
              to="/billing/invoices/$invoiceId"
              params={{ invoiceId: invoice.id }}
              className="underline underline-offset-4"
            >
              Invoice {invoice.invoice_no}
            </Link>
          </p>
          <p className="text-sm text-muted">
            {invoice.patient.first_name} {invoice.patient.last_name} (
            {invoice.patient.dependant_code}) · {invoice.treating_provider.name}
          </p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Status</dt>
          <dd className="font-semibold text-text">
            {claimLabel(claim.status)}
          </dd>
          <dt className="text-muted">Claimed</dt>
          <dd className="tabular-nums text-text">
            {formatRand(claim.claimed_cents)}
          </dd>
          {claim.submitted_date && (
            <>
              <dt className="text-muted">Submitted</dt>
              <dd className="text-text">{formatDate(claim.submitted_date)}</dd>
            </>
          )}
          {claim.switch_reference && (
            <>
              <dt className="text-muted">Switch reference</dt>
              <dd className="font-mono text-text">{claim.switch_reference}</dd>
            </>
          )}
          {claim.status_reason && (
            <>
              <dt className="text-muted">Reason</dt>
              <dd className="text-text">{claim.status_reason}</dd>
            </>
          )}
          {claim.resubmission_of && (
            <>
              <dt className="text-muted">Resubmission of</dt>
              <dd className="text-text">
                <Link
                  to="/claims/$claimId"
                  params={{ claimId: claim.resubmission_of }}
                  className="underline underline-offset-4"
                >
                  an earlier claim
                </Link>
              </dd>
            </>
          )}
        </dl>
      </header>

      <ClaimActions claim={claim} invoice={invoice} />

      <section
        aria-labelledby="claim-lines-heading"
        className="rounded-lg border border-border bg-panel p-5"
      >
        <h2
          id="claim-lines-heading"
          className="mb-3 text-base font-semibold text-text"
        >
          Invoice lines
        </h2>
        <InvoiceLinesTable lines={invoice.lines} />
      </section>

      {claim.lines.some((l) => l.status !== 'pending') && (
        <section
          aria-labelledby="scheme-response-heading"
          className="rounded-lg border border-border bg-panel p-5"
        >
          <h2
            id="scheme-response-heading"
            className="mb-3 text-base font-semibold text-text"
          >
            Scheme response per line
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Scheme response per line</caption>
              <thead className="border-b border-border">
                <tr>
                  <th scope="col" className={th}>
                    Line
                  </th>
                  <th scope="col" className={th}>
                    Response
                  </th>
                  <th scope="col" className={th}>
                    Reason
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Paid
                  </th>
                </tr>
              </thead>
              <tbody>
                {claim.lines.map((l) => {
                  const line = invoice.lines.find(
                    (il) => il.id === l.invoice_line_id,
                  )
                  return (
                    <tr
                      key={l.id}
                      className="border-b border-border last:border-0"
                    >
                      <td className={`${td} text-text`}>
                        {line ? `Line ${line.line_no}` : '—'}
                      </td>
                      <td className={`${td} text-text`}>{l.status}</td>
                      <td className={`${td} text-muted`}>
                        {[l.reason_code, l.reason_text]
                          .filter(Boolean)
                          .join(' — ') || '—'}
                      </td>
                      <td className={`${td} ${num} text-text`}>
                        {l.paid_cents !== null ? formatRand(l.paid_cents) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section
        aria-labelledby="timeline-heading"
        className="rounded-lg border border-border bg-panel p-5"
      >
        <h2
          id="timeline-heading"
          className="mb-3 text-base font-semibold text-text"
        >
          Status timeline
        </h2>
        <ol className="flex flex-col gap-2 text-sm">
          {claim.history.map((h, idx) => (
            <li key={idx} className="flex flex-wrap justify-between gap-2">
              <span className="font-medium text-text">
                {claimLabel(h.status)}
                {h.reason ? ` — ${h.reason}` : ''}
              </span>
              <span className="tabular-nums text-muted">
                {new Intl.DateTimeFormat('en-ZA', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: 'Africa/Johannesburg',
                }).format(new Date(h.changed_at))}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
