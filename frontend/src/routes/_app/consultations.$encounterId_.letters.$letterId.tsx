import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft, Printer } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { PrintPageSetup } from '#/features/billing/PrintPageSetup'
import { useLetter } from '#/features/clinical/api'
import { LETTER_KIND_LABELS, formatLetterDate } from '#/features/clinical/format'
import { ApiError, errorMessage } from '#/lib/api/errors'
import { requirePermission } from '#/lib/auth/guards'
import type { PrescriptionPractice } from '#/features/clinical/types'

export const Route = createFileRoute(
  '/_app/consultations/$encounterId_/letters/$letterId',
)({
  beforeLoad: () => requirePermission({ anyOf: ['clinical_notes.view'] }),
  head: () => ({ meta: [{ title: 'Letter · doctr8' }] }),
  component: LetterPrintPage,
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

function LetterPrintPage() {
  const { encounterId, letterId } = Route.useParams()
  const letter = useLetter(letterId)

  return (
    <div className="letter-page mx-auto flex max-w-3xl flex-col gap-6">
      <Link
        to="/consultations/$encounterId"
        params={{ encounterId }}
        className="no-print inline-flex min-h-11 items-center gap-2 self-start rounded-lg pr-3 text-sm font-medium text-muted hover:text-text"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to the consultation
      </Link>

      {letter.data && (
        <PrintPageSetup
          practice={letter.data.practice.name}
          label={LETTER_KIND_LABELS[letter.data.kind]}
        />
      )}

      {letter.isError ? (
        <Alert>
          {letter.error instanceof ApiError && letter.error.status === 404
            ? "This letter doesn't exist in this practice."
            : errorMessage(letter.error)}
        </Alert>
      ) : !letter.data ? (
        <p className="py-12 text-center text-sm text-muted">Loading…</p>
      ) : (
        <article className="letter flex flex-col gap-6" aria-label={LETTER_KIND_LABELS[letter.data.kind]}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-text">
              {LETTER_KIND_LABELS[letter.data.kind]}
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

          <header className="letter-block grid gap-5 rounded-lg border border-border bg-panel p-5 md:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-subtle">
                Practice
              </p>
              <p className="mt-1 text-lg font-semibold text-text">
                {letter.data.practice.name}
              </p>
              <p className="text-sm text-muted">
                {letter.data.practice.pcns_number && (
                  <span className="block">
                    Practice no {letter.data.practice.pcns_number}
                  </span>
                )}
                {address(letter.data.practice)}
                {letter.data.practice.phone && (
                  <span className="block">Tel {letter.data.practice.phone}</span>
                )}
                {letter.data.practice.email && (
                  <span className="block">{letter.data.practice.email}</span>
                )}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-subtle">
                Patient
              </p>
              <p className="mt-1 text-text">
                {letter.data.patient.first_name} {letter.data.patient.last_name}
              </p>
              <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-subtle">
                Date
              </p>
              <p className="mt-1 text-text">{formatDate(letter.data.created_at)}</p>
              {letter.data.kind === 'sick_note' &&
                letter.data.sick_from &&
                letter.data.sick_to && (
                  <>
                    <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-subtle">
                      Booked off
                    </p>
                    <p className="mt-1 text-text">
                      {formatLetterDate(letter.data.sick_from)} –{' '}
                      {formatLetterDate(letter.data.sick_to)}
                    </p>
                  </>
                )}
            </div>
          </header>

          <div className="letter-block whitespace-pre-wrap rounded-lg border border-border bg-panel p-5 text-text">
            {letter.data.body}
          </div>

          <footer className="letter-block mt-6 flex items-end justify-between gap-6 rounded-lg border border-border bg-panel p-5">
            <div>
              <p className="text-text">{letter.data.practitioner.name}</p>
              {letter.data.practitioner.hpcsa_number && (
                <p className="text-sm text-muted">
                  HPCSA {letter.data.practitioner.hpcsa_number}
                </p>
              )}
              {letter.data.practitioner.practice_number && (
                <p className="text-sm text-muted">
                  Practice no {letter.data.practitioner.practice_number}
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
