/** A clicked appointment: its details, and a way to change its status. */
import { useState } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { errorMessage } from '#/lib/api/errors'
import { useSetAppointmentStatus, useWaitingListMatches } from '../api'
import { STATUS_LABELS, formatClock } from '../format'
import { StatusBadge } from '../StatusIcon'
import { StartFromAppointment } from './StartFromAppointment'
import type { Appointment, AppointmentStatus, WaitingListEntry } from '../types'

const selectClass =
  'block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong'

const NEXT_STATUSES: Array<AppointmentStatus> = [
  'booked',
  'confirmed',
  'arrived',
  'in_consultation',
  'completed',
  'no_show',
  'cancelled',
]

export function AppointmentDetail({
  appointment,
  onClose,
  onBookForWaitingEntry,
}: {
  appointment: Appointment
  onClose: () => void
  onBookForWaitingEntry: (entry: WaitingListEntry, freed: Appointment) => void
}) {
  const setStatus = useSetAppointmentStatus(appointment.id)
  const [nextStatus, setNextStatus] = useState<AppointmentStatus>(appointment.status)
  const [reason, setReason] = useState('')
  const [showMatches, setShowMatches] = useState(false)

  function save() {
    if (nextStatus === appointment.status) return
    setStatus.mutate(
      { status: nextStatus, reason: nextStatus === 'cancelled' ? reason.trim() : undefined },
      {
        onSuccess: () => {
          if (nextStatus === 'cancelled') setShowMatches(true)
          else onClose()
        },
      },
    )
  }

  if (showMatches) {
    return (
      <WaitingListMatches
        appointment={appointment}
        onBook={(entry) => onBookForWaitingEntry(entry, appointment)}
        onClose={onClose}
      />
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]">
      <button
        type="button"
        aria-label="Close appointment details"
        tabIndex={-1}
        onClick={onClose}
        className="dialog-backdrop absolute inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Appointment details"
        className="dialog-panel relative flex max-h-[75vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-2xl border border-border-strong bg-panel p-5"
      >
        <div>
          <h2 className="text-lg font-semibold text-text">
            {appointment.patient_last_name}, {appointment.patient_first_name}
          </h2>
          <p className="text-sm text-muted">
            {formatClock(appointment.starts_at)}–{formatClock(appointment.ends_at)} ·{' '}
            {appointment.appointment_type_name} · {appointment.location_name}
            {appointment.room_name ? ` · ${appointment.room_name}` : ''}
          </p>
          <p className="text-sm text-muted">
            {appointment.practitioner_title} {appointment.practitioner_first_name}{' '}
            {appointment.practitioner_last_name}
          </p>
          <div className="mt-2">
            <StatusBadge status={appointment.status} />
          </div>
          {appointment.overbooked && (
            <p className="mt-1 text-xs text-danger">Overbooked</p>
          )}
          {appointment.notes && (
            <p className="mt-2 text-sm text-text">{appointment.notes}</p>
          )}
        </div>

        {appointment.status === 'arrived' && (
          <StartFromAppointment appointment={appointment} />
        )}

        <div>
          <label htmlFor="status" className="mb-1.5 block text-sm font-medium text-text">
            Change status
          </label>
          <select
            id="status"
            className={selectClass}
            value={nextStatus}
            onChange={(e) => setNextStatus(e.target.value as AppointmentStatus)}
          >
            {NEXT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        {nextStatus === 'cancelled' && (
          <TextField
            label="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}

        {setStatus.isError && <Alert>{errorMessage(setStatus.error)}</Alert>}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button
            busy={setStatus.isPending}
            disabled={
              nextStatus === appointment.status ||
              (nextStatus === 'cancelled' && !reason.trim())
            }
            onClick={save}
          >
            Save
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Shown right after a cancellation: anyone on the waiting list for this
 * practitioner (and ideally this appointment type) who could take the slot
 * that just freed up. */
function WaitingListMatches({
  appointment,
  onBook,
  onClose,
}: {
  appointment: Appointment
  onBook: (entry: WaitingListEntry) => void
  onClose: () => void
}) {
  const matches = useWaitingListMatches(
    appointment.practitioner_id,
    appointment.appointment_type_id,
  )

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]">
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        onClick={onClose}
        className="dialog-backdrop absolute inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Patients waiting for this slot"
        className="dialog-panel relative flex max-h-[75vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-2xl border border-border-strong bg-panel p-5"
      >
        <div>
          <h2 className="text-lg font-semibold text-text">Appointment cancelled</h2>
          <p className="text-sm text-muted">
            {formatClock(appointment.starts_at)}–{formatClock(appointment.ends_at)} with{' '}
            {appointment.practitioner_title} {appointment.practitioner_last_name} is free again.
          </p>
        </div>

        {matches.isError && <Alert>{errorMessage(matches.error)}</Alert>}
        {matches.data && matches.data.length === 0 && (
          <p className="text-sm text-muted">Nobody's on the waiting list for this slot.</p>
        )}
        {matches.data && matches.data.length > 0 && (
          <ul className="flex flex-col gap-2">
            {matches.data.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
              >
                <div>
                  <p className="text-sm font-medium text-text">
                    {entry.patient_last_name}, {entry.patient_first_name}
                  </p>
                  {entry.notes && <p className="text-xs text-muted">{entry.notes}</p>}
                </div>
                <Button variant="secondary" onClick={() => onBook(entry)}>
                  Book
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  )
}
