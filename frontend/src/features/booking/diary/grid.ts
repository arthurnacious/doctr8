/** Pure time/layout math for the diary's day and week grids. */
import type { Appointment } from '../types'

export const DAY_START_MIN = 7 * 60
export const DAY_END_MIN = 19 * 60
export const ROW_MINUTES = 30
export const PX_PER_MIN = 1.6
export const SNAP_MINUTES = 15

export function gridRows(): Array<number> {
  const rows: Array<number> = []
  for (let m = DAY_START_MIN; m < DAY_END_MIN; m += ROW_MINUTES) rows.push(m)
  return rows
}

export function gridHeight(): number {
  return (DAY_END_MIN - DAY_START_MIN) * PX_PER_MIN
}

/** "YYYY-MM-DD" for a Date, in the viewer's own (local) time zone. */
export function toDateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function addDays(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00`)
  d.setDate(d.getDate() + days)
  return toDateKey(d)
}

export function startOfWeek(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00`)
  const dow = (d.getDay() + 6) % 7 // 0 = Monday
  return addDays(dateKey, -dow)
}

/** Minutes since local midnight for an ISO instant, in the viewer's time zone. */
function localMinutes(iso: string): number {
  const d = new Date(iso)
  return d.getHours() * 60 + d.getMinutes()
}

export function minutesToPx(minutesSinceStart: number): number {
  return minutesSinceStart * PX_PER_MIN
}

export function pxToMinutes(px: number): number {
  return px / PX_PER_MIN
}

export function snap(minutes: number): number {
  return Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES
}

/** An appointment's vertical position and height within one day's column, clipped to the visible window. */
export function appointmentLayout(a: Appointment): { top: number; height: number } | null {
  const startMin = localMinutes(a.starts_at)
  const endMin = startMin + (new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()) / 60_000
  if (endMin <= DAY_START_MIN || startMin >= DAY_END_MIN) return null
  const clippedStart = Math.max(startMin, DAY_START_MIN)
  const clippedEnd = Math.min(endMin, DAY_END_MIN)
  return {
    top: minutesToPx(clippedStart - DAY_START_MIN),
    height: Math.max(minutesToPx(clippedEnd - clippedStart), 20),
  }
}

/** Turn a Y offset within the grid into a local wall-clock time on `dateKey`, as an ISO instant. */
export function yToIso(dateKey: string, y: number): string {
  const minutes = snap(DAY_START_MIN + pxToMinutes(y))
  const d = new Date(`${dateKey}T00:00:00`)
  d.setMinutes(d.getMinutes() + minutes)
  return d.toISOString()
}

export function isoPlusMinutes(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString()
}

/** Whether an appointment's local date matches `dateKey`. */
export function isOnDate(a: Appointment, dateKey: string): boolean {
  return toDateKey(new Date(a.starts_at)) === dateKey
}

/** Local midnight to local midnight, as ISO instants, covering `days` days from `fromDateKey`. */
export function isoBounds(fromDateKey: string, days: number): { from: string; to: string } {
  const from = new Date(`${fromDateKey}T00:00:00`)
  const to = new Date(from)
  to.setDate(to.getDate() + days)
  return { from: from.toISOString(), to: to.toISOString() }
}
