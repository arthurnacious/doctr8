/** Today, at a glance: who's arrived and waiting, and who's with the doctor. */
import { useEffect, useState } from 'react'

import { StatusBadge } from '../StatusIcon'
import { StartFromAppointment } from './StartFromAppointment'
import type { Appointment } from '../types'

function useMinuteTick(): number {
  const [, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000)
    return () => clearInterval(id)
  }, [])
  return Date.now()
}

function waitingFor(since: string, now: number): string {
  const mins = Math.max(0, Math.round((now - new Date(since).getTime()) / 60_000))
  return `${mins} min`
}

export function FrontDeskPanel({
  appointments,
}: {
  appointments: ReadonlyArray<Appointment>
}) {
  const now = useMinuteTick()
  const arrived = appointments
    .filter((a) => a.status === 'arrived')
    .sort((a, b) => a.status_changed_at.localeCompare(b.status_changed_at))
  const withDoctor = appointments
    .filter((a) => a.status === 'in_consultation')
    .sort((a, b) => a.status_changed_at.localeCompare(b.status_changed_at))

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-text">Front desk — today</h2>
      <div>
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
          Arrived, waiting ({arrived.length})
        </h3>
        {arrived.length === 0 && (
          <p className="text-sm text-muted">Nobody's waiting.</p>
        )}
        <ul className="flex flex-col gap-2">
          {arrived.map((a) => (
            <li
              key={a.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-panel px-3 py-2"
            >
              <div>
                <p className="text-sm font-medium text-text">
                  {a.patient_last_name}, {a.patient_first_name}
                </p>
                <p className="text-xs text-muted">
                  Waiting {waitingFor(a.status_changed_at, now)} ·{' '}
                  {a.practitioner_title} {a.practitioner_last_name}
                </p>
              </div>
              <StartFromAppointment appointment={a} />
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
          With the doctor ({withDoctor.length})
        </h3>
        <ul className="flex flex-col gap-2">
          {withDoctor.map((a) => (
            <li
              key={a.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-panel px-3 py-2"
            >
              <div>
                <p className="text-sm font-medium text-text">
                  {a.patient_last_name}, {a.patient_first_name}
                </p>
                <p className="text-xs text-muted">
                  {a.practitioner_title} {a.practitioner_last_name}
                </p>
              </div>
              <StatusBadge status={a.status} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
