/** Patients wanting an earlier slot with a practitioner. */
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { FormEvent } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import {
  normalizePatientQuery,
  usePalettePatientSearch,
} from '#/features/command-palette/patients'
import { useProviders } from '#/features/billing/api'
import { providerName } from '#/features/billing/invoice'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import {
  useAddToWaitingList,
  useAppointmentTypes,
  useRemoveFromWaitingList,
  useWaitingList,
} from '../api'

const selectClass =
  'block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong'

export function WaitingListPanel() {
  const canBook = useCan('appointments.book')
  const list = useWaitingList()
  const remove = useRemoveFromWaitingList()
  const [adding, setAdding] = useState(false)

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-text">Waiting list</h2>
        {canBook && !adding && (
          <Button variant="ghost" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden="true" />
            Add
          </Button>
        )}
      </div>
      {adding && <AddForm onDone={() => setAdding(false)} />}
      {list.isError && <Alert>{errorMessage(list.error)}</Alert>}
      {list.data && list.data.length === 0 && !adding && (
        <p className="text-sm text-muted">Nobody's waiting for an earlier slot.</p>
      )}
      {list.data && list.data.length > 0 && (
        <ul className="flex flex-col gap-2">
          {list.data.map((e) => (
            <li
              key={e.id}
              className="flex items-start justify-between gap-2 rounded-lg border border-border bg-panel px-3 py-2"
            >
              <div>
                <p className="text-sm font-medium text-text">
                  {e.patient_last_name}, {e.patient_first_name}
                </p>
                <p className="text-xs text-muted">
                  {[e.practitioner_first_name, e.practitioner_last_name]
                    .filter(Boolean)
                    .join(' ')}
                  {e.appointment_type_name ? ` · ${e.appointment_type_name}` : ''}
                </p>
                {e.notes && <p className="mt-1 text-xs text-muted">{e.notes}</p>}
              </div>
              {canBook && (
                <Button
                  variant="ghost"
                  busy={remove.isPending}
                  onClick={() => remove.mutate(e.id)}
                  aria-label={`Remove ${e.patient_first_name} ${e.patient_last_name} from the waiting list`}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function AddForm({ onDone }: { onDone: () => void }) {
  const providers = useProviders()
  const appointmentTypes = useAppointmentTypes()
  const add = useAddToWaitingList()

  const [patientId, setPatientId] = useState('')
  const [patientLabel, setPatientLabel] = useState('')
  const [query, setQuery] = useState('')
  const [practitionerId, setPractitionerId] = useState('')
  const [appointmentTypeId, setAppointmentTypeId] = useState('')
  const [notes, setNotes] = useState('')

  const search = usePalettePatientSearch(patientId ? '' : query)
  const activePractitioners = (providers.data ?? []).filter(
    (p) => p.kind === 'practice' && p.is_active,
  )
  const activeTypes = (appointmentTypes.data ?? []).filter((t) => t.is_active)
  const valid = Boolean(patientId) && Boolean(practitionerId)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    add.mutate(
      {
        patient_id: patientId,
        practitioner_id: practitionerId,
        appointment_type_id: appointmentTypeId || undefined,
        notes: notes.trim() || undefined,
      },
      { onSuccess: () => onDone() },
    )
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-lg border border-border bg-panel p-3"
    >
      {patientId ? (
        <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-sm">
          <span className="font-medium text-text">{patientLabel}</span>
          <button
            type="button"
            className="text-accent-text underline"
            onClick={() => {
              setPatientId('')
              setPatientLabel('')
            }}
          >
            Change
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <TextField
            label="Patient"
            hint="Name, file number or ID number"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {normalizePatientQuery(query).length >= 2 && (
            <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-lg border border-border">
              {(search.data?.items ?? []).map((p) => (
                <li key={p.patient_id}>
                  <button
                    type="button"
                    className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-raised"
                    onClick={() => {
                      setPatientId(p.patient_id)
                      setPatientLabel(
                        `${p.last_name}, ${p.first_name} (${p.account_no}-${p.dependant_code})`,
                      )
                      setQuery('')
                    }}
                  >
                    <span className="font-medium text-text">
                      {p.last_name}, {p.first_name}
                    </span>
                    <span className="text-xs text-muted">
                      File {p.account_no}-{p.dependant_code}
                    </span>
                  </button>
                </li>
              ))}
              {search.data && search.data.items.length === 0 && (
                <li className="px-3 py-2 text-sm text-muted">No match.</li>
              )}
            </ul>
          )}
        </div>
      )}

      <div>
        <label htmlFor="wl-practitioner" className="mb-1.5 block text-sm font-medium text-text">
          Practitioner
        </label>
        <select
          id="wl-practitioner"
          className={selectClass}
          value={practitionerId}
          onChange={(e) => setPractitionerId(e.target.value)}
        >
          <option value="">Choose…</option>
          {activePractitioners.map((p) => (
            <option key={p.id} value={p.id}>
              {providerName(p)}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="wl-type" className="mb-1.5 block text-sm font-medium text-text">
          Appointment type (optional)
        </label>
        <select
          id="wl-type"
          className={selectClass}
          value={appointmentTypeId}
          onChange={(e) => setAppointmentTypeId(e.target.value)}
        >
          <option value="">Any</option>
          {activeTypes.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>

      <TextField
        label="Notes (optional)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />

      {add.isError && <Alert>{errorMessage(add.error)}</Alert>}

      <div className="flex gap-2">
        <Button type="submit" busy={add.isPending} disabled={!valid}>
          Add to waiting list
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
