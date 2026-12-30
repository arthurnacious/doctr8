/** Recent visits, newest first — unbilled ones flagged so nothing slips through. */
import { Link } from '@tanstack/react-router'

import { useRecentEncounters } from '#/features/clinical/api'
import { formatClock } from '../booking/format'

export function PastConsultations() {
  const recent = useRecentEncounters(6)
  const items = recent.data ?? []

  return (
    <div className="flex flex-col gap-3 rounded-[28px] bg-card p-6">
      <h2 className="text-lg font-medium text-text">Past consultations</h2>
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">
          No consultations completed yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((e) => {
            const unbilled = e.billing.status === 'not_billed'
            return (
              <li
                key={e.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3 ${
                  unbilled ? 'border border-warn bg-card' : 'bg-surface'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-text">
                    {e.patient.last_name}, {e.patient.first_name}
                    <span className="ml-2 font-normal text-muted">
                      Dep {e.patient.dependant_code}
                    </span>
                  </p>
                  <p className="truncate text-xs text-muted">
                    {formatClock(e.start_time)} · {e.practitioner}
                  </p>
                </div>
                {unbilled ? (
                  <Link
                    to="/consultations/$encounterId"
                    params={{ encounterId: e.id }}
                    className="shrink-0 text-sm font-semibold text-warn-text underline underline-offset-4"
                  >
                    Not billed yet · Bill this visit
                  </Link>
                ) : (
                  <Link
                    to="/consultations/$encounterId"
                    params={{ encounterId: e.id }}
                    className="shrink-0 text-sm font-medium text-teal-text underline underline-offset-4"
                  >
                    View
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
