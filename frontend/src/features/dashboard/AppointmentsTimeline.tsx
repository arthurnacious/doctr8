/** Today's appointments as a horizontal strip of cards, with a live "now" marker. */
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'

import { StatusBadge } from '../booking/StatusIcon'
import { StartFromAppointment } from '../booking/diary/StartFromAppointment'
import { BookingDialog } from '../booking/diary/BookingDialog'
import { addDays, toDateKey } from '../booking/diary/grid'
import { formatClock } from '../booking/format'
import { byStartTime, openSlots } from './logic'
import type { Appointment } from '../booking/types'

function cardTone(status: Appointment['status']): string {
  switch (status) {
    case 'completed':
      return 'bg-surface text-muted'
    case 'in_consultation':
      return 'glow-live on-navy bg-navy'
    case 'cancelled':
    case 'no_show':
      return 'bg-surface text-subtle opacity-60'
    default:
      return 'bg-mint text-navy-text'
  }
}

function AppointmentCard({ appointment: a }: { appointment: Appointment }) {
  return (
    <div
      className={`flex min-w-56 shrink-0 flex-col gap-1 rounded-2xl p-3 ${cardTone(a.status)}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold tabular-nums">
          {formatClock(a.starts_at)}
        </span>
        {a.status === 'in_consultation' ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-teal px-2 py-0.5 text-xs font-medium text-on-teal">
            ● {a.room_name ? `In ${a.room_name}` : 'In room'}
          </span>
        ) : (
          <StatusBadge status={a.status} />
        )}
      </div>
      <p className="truncate text-sm font-semibold">
        {a.patient_last_name}, {a.patient_first_name}
      </p>
      <p className="truncate text-xs opacity-80">{a.appointment_type_name}</p>
      {a.status === 'arrived' && (
        <div className="mt-1">
          <StartFromAppointment appointment={a} />
        </div>
      )}
    </div>
  )
}

function OpenSlotButton({
  startsAt,
  onClick,
}: {
  startsAt: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-32 shrink-0 items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-teal-soft p-3 text-sm font-medium text-teal-text hover:bg-mint"
    >
      <Plus className="size-4" aria-hidden="true" />
      {formatClock(startsAt)} open
    </button>
  )
}

function NowMarker({ nowIso }: { nowIso: string }) {
  return (
    <div className="flex shrink-0 items-center gap-2 px-1">
      <span aria-hidden="true" className="blink size-2 rounded-full bg-teal" />
      <span className="text-xs font-semibold tabular-nums text-teal-text">
        now {formatClock(nowIso)}
      </span>
    </div>
  )
}

export function AppointmentsTimeline({
  dateKey,
  onDateChange,
  appointments,
  nowIso,
  isToday,
}: {
  dateKey: string
  onDateChange: (dateKey: string) => void
  appointments: ReadonlyArray<Appointment>
  nowIso: string
  isToday: boolean
}) {
  const [bookingSlot, setBookingSlot] = useState<string | null>(null)
  const sorted = byStartTime(appointments)
  const slots = isToday ? openSlots(appointments, dateKey) : []

  type Item =
    | { kind: 'appointment'; at: string; appointment: Appointment }
    | { kind: 'slot'; at: string; startsAt: string }
  const items: Array<Item> = [
    ...sorted.map((a) => ({
      kind: 'appointment' as const,
      at: a.starts_at,
      appointment: a,
    })),
    ...slots.map((s) => ({
      kind: 'slot' as const,
      at: s.starts_at,
      startsAt: s.starts_at,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at))

  return (
    <div className="flex flex-col gap-3 rounded-[28px] bg-card p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-medium text-text">Appointments</h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onDateChange(addDays(dateKey, -1))}
            aria-label="Previous day"
            className="inline-flex size-8 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-text"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onDateChange(toDateKey(new Date()))}
            className="rounded-full px-3 py-1 text-sm font-medium text-muted hover:bg-raised hover:text-text"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => onDateChange(addDays(dateKey, 1))}
            aria-label="Next day"
            className="inline-flex size-8 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-text"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
          <Link
            to="/diary"
            className="ml-2 text-sm font-medium text-teal-text underline underline-offset-4"
          >
            Open diary
          </Link>
        </div>
      </div>

      {items.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">
          Nothing booked for this day yet.
        </p>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {items.map((item) =>
            item.kind === 'appointment' ? (
              <AppointmentCard
                key={item.appointment.id}
                appointment={item.appointment}
              />
            ) : (
              <OpenSlotButton
                key={item.at}
                startsAt={item.startsAt}
                onClick={() => setBookingSlot(item.startsAt)}
              />
            ),
          )}
        </div>
      )}

      {isToday && <NowMarker nowIso={nowIso} />}

      {bookingSlot && (
        <BookingDialog
          defaultStartsAt={bookingSlot}
          onClose={() => setBookingSlot(null)}
          onBooked={() => setBookingSlot(null)}
        />
      )}
    </div>
  )
}
