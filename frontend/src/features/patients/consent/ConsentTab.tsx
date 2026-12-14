import { useId, useState } from 'react'
import { Plus } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { useCan } from '#/lib/auth/session'
import { errorMessage } from '#/lib/api/errors'
import { CONSENT_TYPE_LABELS, formatDateTime } from '../format'
import { friendlyError } from '../errors'
import { useConsent, useRecordConsent } from './api'
import type { FormEvent } from 'react'
import type { ConsentRecord, ConsentStatus, ConsentType } from '../types'

const CONSENT_TYPES = Object.keys(CONSENT_TYPE_LABELS) as Array<ConsentType>

const selectClass =
  'block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong'

export function ConsentTab({ personId }: { personId: string }) {
  const canView = useCan('consent.view')
  const canManage = useCan('consent.manage')
  const consent = useConsent(personId)
  const [recording, setRecording] = useState(false)

  if (!canView) {
    return (
      <p className="py-6 text-sm text-muted">
        You don't have access to POPIA consent records in this practice.
      </p>
    )
  }
  if (consent.isError) return <Alert>{errorMessage(consent.error)}</Alert>
  if (!consent.data)
    return <p className="py-6 text-sm text-muted">Loading consent history…</p>

  const current = CONSENT_TYPES.map((t) =>
    consent.data.find((r) => r.consent_type === t),
  ).filter((r): r is ConsentRecord => r !== undefined)

  return (
    <div className="flex flex-col gap-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          POPIA consent: what this person has given or withdrawn, and when.
        </p>
        {canManage && !recording && (
          <Button variant="secondary" onClick={() => setRecording(true)}>
            <Plus className="size-4" aria-hidden="true" />
            Record consent
          </Button>
        )}
      </div>
      {recording && (
        <RecordForm personId={personId} onDone={() => setRecording(false)} />
      )}
      {current.length === 0 ? (
        <p className="text-sm text-muted">No consent recorded yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {current.map((r) => (
            <li
              key={r.consent_type}
              className="rounded-lg border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-text">
                  {CONSENT_TYPE_LABELS[r.consent_type]}
                </p>
                <StatusBadge status={r.status} />
              </div>
              <p className="mt-1 text-sm text-muted">
                {formatDateTime(r.recorded_at)}
              </p>
              {r.note && <p className="mt-1 text-sm text-text">{r.note}</p>}
            </li>
          ))}
        </ul>
      )}
      {consent.data.length > current.length && (
        <History records={consent.data} />
      )}
    </div>
  )
}

function StatusBadge({ status }: { status: ConsentStatus }) {
  return (
    <span
      className={
        status === 'given'
          ? 'rounded-full bg-accent/10 px-2.5 py-0.5 text-sm font-medium text-accent'
          : 'rounded-full bg-danger/10 px-2.5 py-0.5 text-sm font-medium text-danger'
      }
    >
      {status === 'given' ? 'Given' : 'Withdrawn'}
    </span>
  )
}

/** The full, append-only trail, newest first, for an audit or a dispute. */
function History({ records }: { records: Array<ConsentRecord> }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <Button variant="ghost" onClick={() => setOpen((o) => !o)}>
        {open ? 'Hide full history' : 'Show full history'}
      </Button>
      {open && (
        <ul className="mt-2 flex flex-col gap-2">
          {records.map((r) => (
            <li key={r.id} className="text-sm text-muted">
              {formatDateTime(r.recorded_at)} ·{' '}
              {CONSENT_TYPE_LABELS[r.consent_type]} ·{' '}
              {r.status === 'given' ? 'Given' : 'Withdrawn'}
              {r.note ? ` — ${r.note}` : ''}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function RecordForm({
  personId,
  onDone,
}: {
  personId: string
  onDone: () => void
}) {
  const record = useRecordConsent(personId)
  const [consentType, setConsentType] = useState<ConsentType>('processing')
  const [status, setStatus] = useState<ConsentStatus>('given')
  const [note, setNote] = useState('')
  const id = useId()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    record.mutate(
      { consent_type: consentType, status, note },
      { onSuccess: () => onDone() },
    )
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
    >
      <div>
        <label
          htmlFor={`${id}-type`}
          className="mb-1.5 block text-sm font-medium text-text"
        >
          Consent type
        </label>
        <select
          id={`${id}-type`}
          value={consentType}
          onChange={(e) => setConsentType(e.target.value as ConsentType)}
          className={selectClass}
        >
          {CONSENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {CONSENT_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      <fieldset>
        <legend className="mb-1.5 block text-sm font-medium text-text">
          Status
        </legend>
        <div className="flex gap-4">
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="radio"
              name={`${id}-status`}
              checked={status === 'given'}
              onChange={() => setStatus('given')}
            />
            Given
          </label>
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="radio"
              name={`${id}-status`}
              checked={status === 'withdrawn'}
              onChange={() => setStatus('withdrawn')}
            />
            Withdrawn
          </label>
        </div>
      </fieldset>
      <TextField
        label="Note (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {record.isError && <Alert>{friendlyError(record.error)}</Alert>}
      <div className="flex gap-3">
        <Button type="submit" busy={record.isPending}>
          Record
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
