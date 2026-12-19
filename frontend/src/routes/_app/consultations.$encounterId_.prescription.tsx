import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft, Printer } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { PrintPageSetup } from '#/features/billing/PrintPageSetup'
import { usePrescription } from '#/features/clinical/api'
import { ApiError, errorMessage } from '#/lib/api/errors'
import { requirePermission } from '#/lib/auth/guards'
import type { PrescriptionPractice } from '#/features/clinical/types'

export const Route = createFileRoute(
  '/_app/consultations/$encounterId_/prescription',
)({
  beforeLoad: () => requirePermission({ anyOf: ['clinical_notes.view'] }),
  head: () => ({ meta: [{ title: 'Prescription · doctr8' }] }),
  component: PrescriptionPrintPage,
})

function address(p: PrescriptionPractice) {
  return [
    p.address_line1,
    p.address_line2,
    p.suburb,
    [p.city, p.postal_code].filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .map((l) => (
      <span key={l} className="block">
        {l}
      </span>
    ))
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-ZA', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Johannesburg',
  }).format(new Date(iso))
}

function PrescriptionPrintPage() {
  const { encounterId } = Route.useParams()
  const prescription = usePrescription(encounterId)

  return (
    <div className="prescription-page mx-auto flex max-w-3xl flex-col gap-6">
      <Link
        to="/consultations/$encounterId"
        params={{ encounterId }}
        className="no-print inline-flex min-h-11 items-center gap-2 self-start rounded-lg pr-3 text-sm font-medium text-muted hover:text-text"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to the consultation
      </Link>

      {prescription.data && (
        <PrintPageSetup
          practice={prescription.data.practice.name}
          label="Prescription"
        />
      )}

      {prescription.isError ? (
        <Alert>
          {prescription.error instanceof ApiError &&
          prescription.error.status === 404
            ? "This prescription doesn't exist in this practice."
            : errorMessage(prescription.error)}
        </Alert>
      ) : !prescription.data ? (
        <p className="py-12 text-center text-sm text-muted">
          {prescription.isLoading ? 'Loading…' : 'Nothing has been prescribed yet.'}
        </p>
      ) : (
        <article className="prescription flex flex-col gap-6" aria-label="Prescription">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-text">
              Prescription
            </h1>
            <Button
              variant="secondary"
              className="no-print"
              onClick={() => window.print()}
            >
              <Printer className="size-4" aria-hidden="true" />
              Print or save as PDF
            </Button>
          </div>

          <header className="prescription-block grid gap-5 rounded-lg border border-border bg-panel p-5 md:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-subtle">
                Practice
              </p>
              <p className="mt-1 text-lg font-semibold text-text">
                {prescription.data.practice.name}
              </p>
              <p className="text-sm text-muted">
                {prescription.data.practice.pcns_number && (
                  <span className="block">
                    Practice no {prescription.data.practice.pcns_number}
                  </span>
                )}
                {address(prescription.data.practice)}
                {prescription.data.practice.phone && (
                  <span className="block">Tel {prescription.data.practice.phone}</span>
                )}
                {prescription.data.practice.email && (
                  <span className="block">{prescription.data.practice.email}</span>
                )}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-subtle">
                Patient
              </p>
              <p className="mt-1 text-text">
                {prescription.data.patient.first_name}{' '}
                {prescription.data.patient.last_name}{' '}
                <span className="text-muted">
                  ({prescription.data.patient.dependant_code})
                </span>
              </p>
              <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-subtle">
                Date
              </p>
              <p className="mt-1 text-text">
                {formatDate(prescription.data.created_at)}
              </p>
            </div>
          </header>

          <div className="prescription-block rounded-lg border border-border bg-panel p-5">
            <ol className="flex flex-col gap-4">
              {prescription.data.items.map((it, i) => (
                <li key={it.id} className="flex gap-3">
                  <span className="tabular-nums text-muted">{i + 1}.</span>
                  <div>
                    <p className="font-medium text-text">{it.description}</p>
                    <p className="text-sm text-muted">
                      {it.dose} · {it.frequency} · {it.duration} · qty{' '}
                      {it.quantity}
                      {it.repeats > 0 ? ` · ${it.repeats} repeats` : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <footer className="prescription-block mt-6 flex items-end justify-between gap-6 rounded-lg border border-border bg-panel p-5">
            <div>
              <p className="text-text">{prescription.data.prescriber.name}</p>
              {prescription.data.prescriber.hpcsa_number && (
                <p className="text-sm text-muted">
                  HPCSA {prescription.data.prescriber.hpcsa_number}
                </p>
              )}
              {prescription.data.prescriber.practice_number && (
                <p className="text-sm text-muted">
                  Practice no {prescription.data.prescriber.practice_number}
                </p>
              )}
            </div>
            <div className="w-56 border-t border-text pt-1 text-center text-sm text-muted">
              Signature
            </div>
          </footer>
        </article>
      )}
    </div>
  )
}
