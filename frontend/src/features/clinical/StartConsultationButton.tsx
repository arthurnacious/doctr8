import { useId, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { useProviders } from '#/features/billing/api'
import { providerName } from '#/features/billing/invoice'
import { useAppointmentTypes, useLocations } from '#/features/booking/api'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import { useStartEncounter } from './api'

const selectClass =
  'block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong'

export function StartConsultationButton({ patientId }: { patientId: string }) {
  const canStart = useCan('encounters.manage')
  const [open, setOpen] = useState(false)

  if (!canStart) return null
  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Start consultation
      </Button>
    )
  }
  return (
    <StartConsultationForm
      patientId={patientId}
      onCancel={() => setOpen(false)}
    />
  )
}

function StartConsultationForm({
  patientId,
  onCancel,
}: {
  patientId: string
  onCancel: () => void
}) {
  const navigate = useNavigate()
  const providers = useProviders()
  const locations = useLocations()
  const canSeeAppointmentTypes = useCan('diary.view')
  const appointmentTypes = useAppointmentTypes()
  const start = useStartEncounter(patientId)
  const practitionerId = useId()
  const locationId = useId()
  const appointmentTypeId = useId()
  const [practitioner, setPractitioner] = useState('')
  const [location, setLocation] = useState('')
  const [appointmentType, setAppointmentType] = useState('')

  const practiceProviders = (providers.data ?? []).filter(
    (p) => p.kind === 'practice',
  )
  const activeAppointmentTypes = (appointmentTypes.data ?? []).filter(
    (at) => at.is_active,
  )

  function submit() {
    if (!practitioner || !location) return
    start.mutate(
      {
        practitioner_id: practitioner,
        location_id: location,
        appointment_type_id: appointmentType || null,
      },
      {
        onSuccess: (encounter) =>
          void navigate({
            to: '/consultations/$encounterId',
            params: { encounterId: encounter.id },
          }),
      },
    )
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor={practitionerId}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Practitioner
          </label>
          <select
            id={practitionerId}
            className={selectClass}
            value={practitioner}
            onChange={(e) => setPractitioner(e.target.value)}
          >
            <option value="">Choose a practitioner</option>
            {practiceProviders.map((p) => (
              <option key={p.id} value={p.id}>
                {providerName(p)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor={locationId}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Location
          </label>
          <select
            id={locationId}
            className={selectClass}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          >
            <option value="">Choose a location</option>
            {(locations.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        {canSeeAppointmentTypes && (
          <div>
            <label
              htmlFor={appointmentTypeId}
              className="mb-1.5 block text-sm font-medium text-text"
            >
              Appointment type
            </label>
            <select
              id={appointmentTypeId}
              className={selectClass}
              value={appointmentType}
              onChange={(e) => setAppointmentType(e.target.value)}
            >
              <option value="">No appointment type</option>
              {activeAppointmentTypes.map((at) => (
                <option key={at.id} value={at.id}>
                  {at.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {start.isError && <Alert>{errorMessage(start.error)}</Alert>}
      <div className="flex gap-2">
        <Button
          busy={start.isPending}
          disabled={!practitioner || !location}
          onClick={submit}
        >
          Start
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
