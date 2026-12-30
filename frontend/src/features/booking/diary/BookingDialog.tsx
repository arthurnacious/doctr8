/**
 * Book a slot: search for the patient (name, file number or ID number),
 * create a new patient file inline if they're new, pick an appointment
 * type, and confirm. Also handles walk-ins (no time to pick: booked as
 * "arrived" right now).
 */
import { useState } from 'react'
import type { FormEvent } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { useCan } from '#/lib/auth/session'
import { errorMessage } from '#/lib/api/errors'
import {
  normalizePatientQuery,
  usePalettePatientSearch,
} from '#/features/command-palette/patients'
import { useCreateFile } from '#/features/patients/api'
import { useProviders } from '#/features/billing/api'
import {
  useAppointmentTypes,
  useBookAppointment,
  useLocations,
  useRooms,
  useWalkIn,
} from '../api'
import type { Location } from '../types'

const selectClass =
  'block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong'

function patientLabelOf(p: {
  first_name: string
  last_name: string
  account_no: number
  dependant_code: string
}): string {
  return `${p.last_name}, ${p.first_name} (${p.account_no}-${p.dependant_code})`
}

/** "2026-12-28T08:00:00.000Z" -> "2026-12-28T08:00", in the viewer's time zone. */
function toLocalInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fromLocalInput(value: string): string {
  return new Date(value).toISOString()
}

export function BookingDialog({
  defaultPractitionerId,
  defaultLocationId,
  defaultStartsAt,
  initialPatientId,
  initialPatientLabel,
  onClose,
  onBooked,
}: {
  defaultPractitionerId?: string
  defaultLocationId?: string
  defaultStartsAt?: string
  initialPatientId?: string
  initialPatientLabel?: string
  onClose: () => void
  onBooked: () => void
}) {
  const canOverbook = useCan('appointments.overbook')
  const locations = useLocations()
  const providers = useProviders()
  const appointmentTypes = useAppointmentTypes()
  const book = useBookAppointment()
  const walkIn = useWalkIn()
  const createFile = useCreateFile()

  const [mode, setMode] = useState<'scheduled' | 'walk-in'>(
    defaultStartsAt ? 'scheduled' : 'walk-in',
  )
  const [patientId, setPatientId] = useState(initialPatientId ?? '')
  const [patientLabel, setPatientLabel] = useState(initialPatientLabel ?? '')
  const [query, setQuery] = useState('')
  const [creatingPatient, setCreatingPatient] = useState(false)
  const [newFirstName, setNewFirstName] = useState('')
  const [newLastName, setNewLastName] = useState('')

  const [practitionerId, setPractitionerId] = useState(defaultPractitionerId ?? '')
  const [locationId, setLocationId] = useState(defaultLocationId ?? '')
  const [roomId, setRoomId] = useState('')
  const [appointmentTypeId, setAppointmentTypeId] = useState('')
  const [startsAt, setStartsAt] = useState(
    defaultStartsAt ? toLocalInput(defaultStartsAt) : toLocalInput(new Date().toISOString()),
  )
  const [notes, setNotes] = useState('')
  const [overbook, setOverbook] = useState(false)

  const search = usePalettePatientSearch(patientId ? '' : query)
  const rooms = useRooms(locationId, false)

  const activeLocations = (locations.data ?? []).filter((l) => l.is_active)
  const activeTypes = (appointmentTypes.data ?? []).filter((t) => t.is_active)
  const activeRooms = (rooms.data ?? []).filter((r) => r.is_active)
  const activePractitioners = (providers.data ?? []).filter(
    (p) => p.kind === 'practice' && p.is_active,
  )

  const mutation = mode === 'walk-in' ? walkIn : book
  const busy = mutation.isPending || createFile.isPending

  function pickLocation(id: string) {
    setLocationId(id)
    setRoomId('')
  }

  async function createPatientInline() {
    if (!newFirstName.trim() || !newLastName.trim()) return
    const file = await createFile.mutateAsync({
      patients: [
        {
          person: {
            new: { first_name: newFirstName.trim(), last_name: newLastName.trim() },
          },
        },
      ],
      guarantor: { patient: 0 },
    })
    const p = file.patients[0]
    setPatientId(p.patient_id)
    setPatientLabel(patientLabelOf({ ...p, account_no: file.account_no }))
    setCreatingPatient(false)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!patientId || !practitionerId || !locationId || !appointmentTypeId) return
    if (mode === 'walk-in') {
      walkIn.mutate(
        {
          patient_id: patientId,
          practitioner_id: practitionerId,
          location_id: locationId,
          room_id: roomId || undefined,
          appointment_type_id: appointmentTypeId,
          notes: notes.trim() || undefined,
          overbook: canOverbook ? overbook : undefined,
        },
        { onSuccess: onBooked },
      )
    } else {
      const type = activeTypes.find((t) => t.id === appointmentTypeId)
      const starts = fromLocalInput(startsAt)
      const ends = new Date(
        new Date(starts).getTime() + (type?.default_duration_mins ?? 30) * 60_000,
      ).toISOString()
      book.mutate(
        {
          patient_id: patientId,
          practitioner_id: practitionerId,
          location_id: locationId,
          room_id: roomId || undefined,
          appointment_type_id: appointmentTypeId,
          starts_at: starts,
          ends_at: ends,
          notes: notes.trim() || undefined,
          overbook: canOverbook ? overbook : undefined,
        },
        { onSuccess: onBooked },
      )
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[8vh]">
      <button
        type="button"
        aria-label="Close booking dialog"
        tabIndex={-1}
        onClick={onClose}
        className="dialog-backdrop absolute inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Book an appointment"
        className="dialog-panel relative flex max-h-[80vh] w-full max-w-lg flex-col overflow-y-auto rounded-2xl border border-border-strong bg-panel p-5"
      >
        <h2 className="mb-4 text-lg font-semibold text-text">Book an appointment</h2>

        <form className="flex flex-col gap-4" onSubmit={submit}>
          {!defaultStartsAt && (
            <div className="flex gap-2">
              <Button
                type="button"
                variant={mode === 'scheduled' ? 'primary' : 'secondary'}
                onClick={() => setMode('scheduled')}
              >
                Scheduled
              </Button>
              <Button
                type="button"
                variant={mode === 'walk-in' ? 'primary' : 'secondary'}
                onClick={() => setMode('walk-in')}
              >
                Walk-in (arrived now)
              </Button>
            </div>
          )}

          {patientId ? (
            <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5 text-sm">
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
          ) : creatingPatient ? (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
              <TextField
                label="First name"
                value={newFirstName}
                onChange={(e) => setNewFirstName(e.target.value)}
              />
              <TextField
                label="Last name"
                value={newLastName}
                onChange={(e) => setNewLastName(e.target.value)}
              />
              <div className="flex gap-2">
                <Button
                  type="button"
                  busy={createFile.isPending}
                  onClick={() => void createPatientInline()}
                >
                  Create patient
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setCreatingPatient(false)}
                >
                  Cancel
                </Button>
              </div>
              {createFile.isError && (
                <Alert>{errorMessage(createFile.error)}</Alert>
              )}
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
                <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto rounded-lg border border-border">
                  {(search.data?.items ?? []).map((p) => (
                    <li key={p.patient_id}>
                      <button
                        type="button"
                        className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-raised"
                        onClick={() => {
                          setPatientId(p.patient_id)
                          setPatientLabel(patientLabelOf(p))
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
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCreatingPatient(true)}
              >
                New patient
              </Button>
            </div>
          )}

          {!defaultPractitionerId && (
            <div>
              <label htmlFor="bd-practitioner" className="mb-1.5 block text-sm font-medium text-text">
                Practitioner
              </label>
              <select
                id="bd-practitioner"
                className={selectClass}
                value={practitionerId}
                onChange={(e) => setPractitionerId(e.target.value)}
              >
                <option value="">Choose…</option>
                {activePractitioners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {[p.title, p.first_name, p.last_name].filter(Boolean).join(' ')}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="bd-type" className="mb-1.5 block text-sm font-medium text-text">
              Appointment type
            </label>
            <select
              id="bd-type"
              className={selectClass}
              value={appointmentTypeId}
              onChange={(e) => setAppointmentTypeId(e.target.value)}
            >
              <option value="">Choose…</option>
              {activeTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.default_duration_mins} min)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bd-location" className="mb-1.5 block text-sm font-medium text-text">
              Location
            </label>
            <select
              id="bd-location"
              className={selectClass}
              value={locationId}
              onChange={(e) => pickLocation(e.target.value)}
            >
              <option value="">Choose…</option>
              {activeLocations.map((l: Location) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          {locationId && activeRooms.length > 0 && (
            <div>
              <label htmlFor="bd-room" className="mb-1.5 block text-sm font-medium text-text">
                Room (optional)
              </label>
              <select
                id="bd-room"
                className={selectClass}
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
              >
                <option value="">No room</option>
                {activeRooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'scheduled' && (
            <TextField
              label="Starts at"
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
          )}

          <TextField
            label="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          {canOverbook && (
            <label className="flex items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={overbook}
                onChange={(e) => setOverbook(e.target.checked)}
              />
              Allow overbooking (double-books this practitioner or room)
            </label>
          )}
          {overbook && (
            <Alert tone="info">
              This will book over an existing appointment if there's a clash.
            </Alert>
          )}

          {mutation.isError && <Alert>{errorMessage(mutation.error)}</Alert>}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              busy={busy}
              disabled={!patientId || !practitionerId || !locationId || !appointmentTypeId}
            >
              {mode === 'walk-in' ? 'Book walk-in' : 'Book appointment'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
