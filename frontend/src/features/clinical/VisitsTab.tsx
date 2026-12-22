import { useNavigate } from '@tanstack/react-router'

import { Alert } from '#/components/ui/Field'
import { errorMessage } from '#/lib/api/errors'
import { useSession } from '#/lib/auth/session'
import { useRovingRows } from '#/lib/hooks/useRovingRows'
import { formatDateTime } from '#/features/patients/format'
import { useVisits } from './api'
import {
  BILLING_STATUS_CLASS,
  BILLING_STATUS_LABELS,
  ENCOUNTER_STATUS_CLASS,
  ENCOUNTER_STATUS_LABELS,
} from './format'
import type { Encounter } from './types'

export function VisitsTab({ personId }: { personId: string }) {
  const visits = useVisits(personId)
  const navigate = useNavigate()
  const session = useSession()
  const powerModeOn = session.status === 'signed_in' && session.user.power_mode
  const data = visits.data ?? []
  const { current, registerRow, onKeyDown, setActive } = useRovingRows<
    Encounter,
    HTMLLIElement
  >(
    data,
    (v) => void navigate({ to: '/consultations/$encounterId', params: { encounterId: v.id } }),
    powerModeOn,
  )

  if (visits.isError) return <Alert>{errorMessage(visits.error)}</Alert>
  if (!visits.data)
    return <p className="py-6 text-sm text-muted">Loading visits…</p>
  if (data.length === 0)
    return <p className="py-6 text-sm text-muted">No visits recorded yet.</p>

  return (
    <ul
      className="flex flex-col gap-1 py-2"
      aria-label="Past visits, newest first"
    >
      {data.map((v, index) => (
        <li
          key={v.id}
          ref={registerRow(index)}
          tabIndex={index === current ? 0 : -1}
          onKeyDown={(e) => onKeyDown(e, index)}
          onFocus={() => setActive(index)}
          onClick={() =>
            void navigate({
              to: '/consultations/$encounterId',
              params: { encounterId: v.id },
            })
          }
          aria-label={`Open visit from ${formatDateTime(v.start_time)}`}
          className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 rounded-lg px-3 py-2 transition-colors hover:bg-raised focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none"
        >
          <span className="w-40 shrink-0 text-sm text-text">
            {formatDateTime(v.start_time)}
          </span>
          <span className="flex-1 text-sm text-text">{v.practitioner}</span>
          <span className="text-sm text-muted">{v.location}</span>
          <span
            className={`w-20 shrink-0 text-right text-sm ${BILLING_STATUS_CLASS[v.billing.status]}`}
          >
            {BILLING_STATUS_LABELS[v.billing.status]}
          </span>
          <span
            className={`w-24 shrink-0 text-right text-sm ${ENCOUNTER_STATUS_CLASS[v.status]}`}
          >
            {ENCOUNTER_STATUS_LABELS[v.status]}
          </span>
        </li>
      ))}
    </ul>
  )
}
