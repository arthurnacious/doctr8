import type { AppointmentStatus, ExceptionKind, Weekday } from './types'

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  0: 'Monday',
  1: 'Tuesday',
  2: 'Wednesday',
  3: 'Thursday',
  4: 'Friday',
  5: 'Saturday',
  6: 'Sunday',
}

export const WEEKDAYS: ReadonlyArray<Weekday> = [0, 1, 2, 3, 4, 5, 6]

export const EXCEPTION_KIND_LABELS: Record<ExceptionKind, string> = {
  leave: 'Leave',
  half_day: 'Half day',
  public_holiday: 'Public holiday',
  extra_hours: 'Extra hours',
}

export const EXCEPTION_KIND_HINTS: Record<ExceptionKind, string> = {
  leave: 'Away all day; no hours needed.',
  half_day: 'Working part of the day; set the hours they are in.',
  public_holiday: 'Closed all day; no hours needed.',
  extra_hours: 'An extra session outside their usual hours.',
}

/** Hours worked by a kind of exception need start/end times. */
export function exceptionNeedsHours(kind: ExceptionKind): boolean {
  return kind === 'half_day' || kind === 'extra_hours'
}

/** "08:00:00" -> "08:00" */
export function formatTime(t: string): string {
  return t.slice(0, 5)
}

/** An ISO instant's local HH:MM, in the viewer's own time zone. */
export function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-ZA', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  booked: 'Booked',
  confirmed: 'Confirmed',
  arrived: 'Arrived',
  in_consultation: 'In consultation',
  completed: 'Completed',
  no_show: 'No-show',
  cancelled: 'Cancelled',
}

/** Status is never shown by colour alone: each also gets one of these icon names. */
export const STATUS_ICON_NAMES: Record<AppointmentStatus, string> = {
  booked: 'calendar-clock',
  confirmed: 'calendar-check',
  arrived: 'door-open',
  in_consultation: 'stethoscope',
  completed: 'check-circle-2',
  no_show: 'user-x',
  cancelled: 'x-circle',
}

export const BOOKABLE_STATUSES: ReadonlyArray<AppointmentStatus> = [
  'booked',
  'confirmed',
  'arrived',
  'in_consultation',
]

/** Minutes between two ISO instants. */
export function minutesBetween(a: string, b: string): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 60_000
}
