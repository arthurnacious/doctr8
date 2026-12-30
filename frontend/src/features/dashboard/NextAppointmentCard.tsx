/** The soonest patient still waiting to be seen today. */
import { usePatientFile } from '#/features/patients/api'
import { CountdownRing } from './CountdownRing'
import { countdownFraction, startsInLabel } from './logic'
import type { Appointment } from '../booking/types'

export function NextAppointmentCard({
  appointment,
  nowIso,
}: {
  appointment: Appointment
  nowIso: string
}) {
  const file = usePatientFile(appointment.account_id)

  return (
    <div className="flex items-center gap-4 rounded-[28px] bg-card p-6">
      <CountdownRing
        fraction={countdownFraction(appointment.starts_at, nowIso)}
      />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium uppercase tracking-wide text-subtle">
          Next appointment
        </p>
        <p className="truncate text-lg font-semibold text-text">
          {appointment.patient_last_name}, {appointment.patient_first_name}
        </p>
        <p className="truncate text-sm text-muted">
          {appointment.appointment_type_name}
          {' · '}
          Dep {appointment.dependant_code}
          {file.data && ` · File ${file.data.account_no}`}
        </p>
        <p className="mt-1 text-sm font-semibold text-teal-text">
          {startsInLabel(appointment.starts_at, nowIso)}
        </p>
      </div>
    </div>
  )
}
