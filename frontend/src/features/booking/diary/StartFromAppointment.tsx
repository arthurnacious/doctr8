/** One click: start the consultation for an arrived appointment, using its own practitioner/location/type. */
import { useNavigate } from '@tanstack/react-router'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { useStartEncounter } from '#/features/clinical/api'
import { errorMessage } from '#/lib/api/errors'
import type { Appointment } from '../types'

export function StartFromAppointment({ appointment }: { appointment: Appointment }) {
  const navigate = useNavigate()
  const start = useStartEncounter(appointment.patient_id)
  return (
    <div className="flex flex-col gap-2">
      <Button
        busy={start.isPending}
        onClick={() =>
          start.mutate(
            {
              practitioner_id: appointment.practitioner_id,
              location_id: appointment.location_id,
              appointment_type_id: appointment.appointment_type_id,
              appointment_id: appointment.id,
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
      >
        Start consultation
      </Button>
      {start.isError && <Alert>{errorMessage(start.error)}</Alert>}
    </div>
  )
}
