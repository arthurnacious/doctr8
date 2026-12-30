/** Pure data shaping for the dashboard's appointment-derived sections. */
import { DAY_END_MIN, DAY_START_MIN } from '../booking/diary/grid'
import type { Appointment } from '../booking/types'

export const BOOKABLE_AHEAD: ReadonlyArray<Appointment['status']> = [
  'booked',
  'confirmed',
  'arrived',
]

/** Appointments sorted earliest first. */
export function byStartTime(
  appointments: ReadonlyArray<Appointment>,
): Array<Appointment> {
  return [...appointments].sort((a, b) =>
    a.starts_at.localeCompare(b.starts_at),
  )
}

/**
 * The soonest patient still waiting to be seen (booked, confirmed or
 * already arrived) — not one already in consultation, which has its own
 * "in room" treatment in the timeline.
 */
export function nextAppointment(
  appointments: ReadonlyArray<Appointment>,
): Appointment | null {
  const upcoming = byStartTime(
    appointments.filter((a) => BOOKABLE_AHEAD.includes(a.status)),
  )
  return upcoming[0] ?? null
}

/** How many of today's appointments have actually been seen (completed). */
export function seenCount(appointments: ReadonlyArray<Appointment>): number {
  return appointments.filter((a) => a.status === 'completed').length
}

export interface OpenSlot {
  starts_at: string
}

/**
 * Gaps of at least `minGapMinutes` where nobody in the practice has
 * anything booked, within the diary's visible business hours. A
 * dashboard-level glance, not a scheduling tool — it doesn't know which
 * practitioner or room is free, just that the practice as a whole isn't
 * booked solid then.
 */
export function openSlots(
  appointments: ReadonlyArray<Appointment>,
  dateKey: string,
  minGapMinutes = 20,
): Array<OpenSlot> {
  const dayStart = new Date(`${dateKey}T00:00:00`)
  const windowStart = new Date(dayStart.getTime() + DAY_START_MIN * 60_000)
  const windowEnd = new Date(dayStart.getTime() + DAY_END_MIN * 60_000)

  const busy = byStartTime(
    appointments.filter(
      (a) => a.status !== 'cancelled' && a.status !== 'no_show',
    ),
  )

  const slots: Array<OpenSlot> = []
  let cursor = windowStart
  for (const a of busy) {
    const start = new Date(a.starts_at)
    const end = new Date(a.ends_at)
    if (start.getTime() - cursor.getTime() >= minGapMinutes * 60_000) {
      slots.push({ starts_at: cursor.toISOString() })
    }
    if (end.getTime() > cursor.getTime()) cursor = end
  }
  if (windowEnd.getTime() - cursor.getTime() >= minGapMinutes * 60_000) {
    slots.push({ starts_at: cursor.toISOString() })
  }
  return slots
}

/** "Starts in 12 min" / "Starts in 1 min" / "Starting now". Never negative. */
export function startsInLabel(startsAtIso: string, nowIso: string): string {
  const mins = Math.max(
    0,
    Math.round(
      (new Date(startsAtIso).getTime() - new Date(nowIso).getTime()) / 60_000,
    ),
  )
  return mins === 0 ? 'Starting now' : `Starts in ${mins} min`
}

/** 0–1: how much of the look-ahead window has elapsed (for the countdown ring). */
export function countdownFraction(
  startsAtIso: string,
  nowIso: string,
  lookAheadMinutes = 60,
): number {
  const msUntil = new Date(startsAtIso).getTime() - new Date(nowIso).getTime()
  const minsUntil = msUntil / 60_000
  if (minsUntil <= 0) return 1
  if (minsUntil >= lookAheadMinutes) return 0
  return 1 - minsUntil / lookAheadMinutes
}
