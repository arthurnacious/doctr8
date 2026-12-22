import {
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  DoorOpen,
  Stethoscope,
  UserX,
  XCircle,
} from 'lucide-react'

import { STATUS_ICON_NAMES, STATUS_LABELS } from './format'
import type { AppointmentStatus } from './types'

const ICONS = {
  'calendar-clock': CalendarClock,
  'calendar-check': CalendarCheck,
  'door-open': DoorOpen,
  stethoscope: Stethoscope,
  'check-circle-2': CheckCircle2,
  'user-x': UserX,
  'x-circle': XCircle,
} as const

/** Status is never shown by colour alone: an icon and a label too. */
export function StatusBadge({
  status,
  className = '',
}: {
  status: AppointmentStatus
  className?: string
}) {
  const Icon = ICONS[STATUS_ICON_NAMES[status] as keyof typeof ICONS]
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium ${className}`}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {STATUS_LABELS[status]}
    </span>
  )
}
