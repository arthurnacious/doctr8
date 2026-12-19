import { Link } from '@tanstack/react-router'
import { Printer } from 'lucide-react'

import { Alert } from '#/components/ui/Field'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import { usePersonLetters } from './api'
import { LETTER_KIND_LABELS, formatLetterDate } from './format'
import { formatDateTime } from '#/features/patients/format'

export function LettersTab({ personId }: { personId: string }) {
  const canView = useCan('clinical_notes.view')
  const letters = usePersonLetters(personId)

  if (!canView) {
    return (
      <p className="py-6 text-sm text-muted">
        You don't have access to letters in this practice.
      </p>
    )
  }
  if (letters.isError) return <Alert>{errorMessage(letters.error)}</Alert>
  if (!letters.data)
    return <p className="py-6 text-sm text-muted">Loading letters…</p>

  if (letters.data.length === 0) {
    return <p className="py-6 text-sm text-muted">No letters generated yet.</p>
  }

  return (
    <ul className="flex flex-col gap-3 py-2">
      {letters.data.map((l) => (
        <li
          key={l.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4"
        >
          <div>
            <p className="font-medium text-text">{LETTER_KIND_LABELS[l.kind]}</p>
            <p className="text-sm text-muted">
              {formatDateTime(l.created_at)}
              {l.kind === 'sick_note' && l.sick_from && l.sick_to && (
                <> · {formatLetterDate(l.sick_from)} – {formatLetterDate(l.sick_to)}</>
              )}
            </p>
          </div>
          <Link
            to="/consultations/$encounterId/letters/$letterId"
            params={{ encounterId: l.encounter_id, letterId: l.id }}
            className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text"
          >
            <Printer className="size-4" aria-hidden="true" />
            Print
          </Link>
        </li>
      ))}
    </ul>
  )
}
