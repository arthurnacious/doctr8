/** A clicked appointment: its details, and a way to change its status. */
import { useState } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { errorMessage } from '#/lib/api/errors'
import { useSetAppointmentStatus } from '../api'
import { STATUS_LABELS, formatClock } from '../format'
import { StatusBadge } from '../StatusIcon'
import { StartFromAppointment } from './StartFromAppointment'
import type { Appointment, AppointmentStatus } from '../types'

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
}: {
  appointment: Appointment
  onClose: () => void
}) {
  const setStatus = useSetAppointmentStatus(appointment.id)
  const [nextStatus, setNextStatus] = useState<AppointmentStatus>(appointment.status)
  const [reason, setReason] = useState('')

  function save() {
    if (nextStatus === appointment.status) return
    setStatus.mutate(
      { status: nextStatus, reason: nextStatus === 'cancelled' ? reason.trim() : undefined },
      { onSuccess: onClose },
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]">
      <button
        type="button"
        aria-label="Close appointment details"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-page/80"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Appointment details"
        className="relative flex max-h-[75vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-lg border border-border-strong bg-panel p-5"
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
