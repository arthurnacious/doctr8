import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import {
  useCancelEncounter,
  useCompleteEncounter,
  useEncounter,
} from '#/features/clinical/api'
import {
  ENCOUNTER_STATUS_CLASS,
  ENCOUNTER_STATUS_LABELS,
} from '#/features/clinical/format'
import { BillVisitSection } from '#/features/clinical/BillVisitSection'
import { DiagnosesSection } from '#/features/clinical/DiagnosesSection'
import { LettersSection } from '#/features/clinical/LettersSection'
import { NotesSection } from '#/features/clinical/NotesSection'
import { PatientBanner } from '#/features/clinical/PatientBanner'
import { PrescriptionsSection } from '#/features/clinical/PrescriptionsSection'
import { VisitDocumentsSection } from '#/features/clinical/VisitDocumentsSection'
import { VitalsSection } from '#/features/clinical/VitalsSection'
import { formatDateTime } from '#/features/patients/format'
import { ApiError, errorMessage } from '#/lib/api/errors'
import { requirePermission } from '#/lib/auth/guards'
import { useCan } from '#/lib/auth/session'
import { useShortcut, useShortcutScreen } from '#/lib/shortcuts/useShortcut'
import { useFollowAccount } from '#/lib/ws/useRealtime'

const SECTION_IDS = [
  { id: 'section-notes', key: '1', label: 'Jump to notes' },
  { id: 'section-vitals', key: '2', label: 'Jump to vitals' },
  { id: 'section-diagnoses', key: '3', label: 'Jump to diagnoses' },
  { id: 'section-prescriptions', key: '4', label: 'Jump to prescriptions' },
  { id: 'section-letters', key: '5', label: 'Jump to letters' },
  { id: 'section-documents', key: '6', label: 'Jump to documents' },
  { id: 'section-bill', key: '7', label: 'Jump to billing' },
] as const

function jumpTo(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function useSectionShortcuts(): void {
  useShortcutScreen('consultation')
  for (const section of SECTION_IDS) {
    // Each of the seven is a fixed, known id — not a dynamic list — so a
    // fixed-size loop of hook calls is safe here (same calls every render).
    useShortcut(
      {
        id: `consultation.${section.id}`,
        keys: section.key,
        label: section.label,
        group: 'Consultation',
        scope: { screen: 'consultation' },
        powerModeOnly: true,
      },
      () => jumpTo(section.id),
    )
  }
}

export const Route = createFileRoute('/_app/consultations/$encounterId')({
  beforeLoad: () => requirePermission({ anyOf: ['patients.view'] }),
  head: () => ({ meta: [{ title: 'Consultation · doctr8' }] }),
  component: ConsultationPage,
})

function ConsultationPage() {
  const { encounterId } = Route.useParams()
  const canManage = useCan('encounters.manage')
  const encounter = useEncounter(encounterId)
  const complete = useCompleteEncounter(encounterId)
  const cancel = useCancelEncounter(encounterId)
  useFollowAccount(encounter.data?.patient.account_id)
  useSectionShortcuts()

  if (encounter.isError) {
    const notFound =
      encounter.error instanceof ApiError && encounter.error.status === 404
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-start gap-4">
        <BackLink />
        <Alert>
          {notFound
            ? "This consultation doesn't exist in this practice."
            : errorMessage(encounter.error)}
        </Alert>
      </div>
    )
  }
  if (!encounter.data) {
    return (
      <p className="py-12 text-center text-sm text-muted">
        Loading consultation…
      </p>
    )
  }

  const e = encounter.data
  const isOpen = e.status === 'open'

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <BackLink
        accountId={e.patient.account_id}
        patientId={e.patient.patient_id}
      />

      <PatientBanner
        personId={e.patient.person_id}
        accountId={e.patient.account_id}
        dependantCode={e.patient.dependant_code}
      />

      <header className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-muted">
          {e.practitioner} · {e.location}
        </p>
        <span className={`text-sm ${ENCOUNTER_STATUS_CLASS[e.status]}`}>
          {ENCOUNTER_STATUS_LABELS[e.status]}
        </span>
      </header>

      <section className="grid gap-4 rounded-lg border border-border bg-panel p-5 sm:grid-cols-2">
        <div>
          <p className="text-sm text-muted">Started</p>
          <p className="text-text">{formatDateTime(e.start_time)}</p>
        </div>
        <div>
          <p className="text-sm text-muted">Ended</p>
          <p className="text-text">
            {e.end_time ? formatDateTime(e.end_time) : '—'}
          </p>
        </div>
      </section>

      <div id="section-notes">
        <NotesSection encounterId={e.id} />
      </div>
      <div id="section-vitals">
        <VitalsSection encounterId={e.id} personId={e.patient.person_id} />
      </div>
      <div id="section-diagnoses">
        <DiagnosesSection encounterId={e.id} personId={e.patient.person_id} />
      </div>
      <div id="section-prescriptions">
        <PrescriptionsSection encounterId={e.id} />
      </div>
      <div id="section-letters">
        <LettersSection encounterId={e.id} personId={e.patient.person_id} />
      </div>
      <div id="section-documents">
        <VisitDocumentsSection encounterId={e.id} personId={e.patient.person_id} />
      </div>
      <div id="section-bill">
        <BillVisitSection encounter={e} />
      </div>

      {(complete.isError || cancel.isError) && (
        <Alert>{errorMessage(complete.error ?? cancel.error)}</Alert>
      )}

      {canManage && isOpen && (
        <div className="flex gap-2">
          <Button busy={complete.isPending} onClick={() => complete.mutate()}>
            Complete consultation
          </Button>
          <Button
            variant="danger"
            busy={cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  )
}

function BackLink({
  accountId,
  patientId,
}: {
  accountId?: string
  patientId?: string
}) {
  if (!accountId) {
    return (
      <Link
        to="/patients"
        className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to patients
      </Link>
    )
  }
  return (
    <Link
      to="/patients/file/$accountId"
      params={{ accountId }}
      search={{ patient: patientId, tab: 'visits' }}
      className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Back to file
    </Link>
  )
}
