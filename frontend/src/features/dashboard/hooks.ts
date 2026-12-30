/** Data hooks for the dashboard's appointment-derived sections. */
import { useEffect, useState } from 'react'

import { useAppointments } from '../booking/api'
import { isoBounds, toDateKey } from '../booking/diary/grid'

/** The viewer's own local "today", re-derived if the tab is left open past midnight. */
export function useToday(): string {
  const [dateKey, setDateKey] = useState(() => toDateKey(new Date()))
  useEffect(() => {
    const id = setInterval(() => setDateKey(toDateKey(new Date())), 60_000)
    return () => clearInterval(id)
  }, [])
  return dateKey
}

/** The current instant as an ISO string, ticking every 30s — enough for a "starts in N min" label. */
export function useNowIso(): string {
  const [now, setNow] = useState(() => new Date().toISOString())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date().toISOString()), 30_000)
    return () => clearInterval(id)
  }, [])
  return now
}

export function useDayAppointments(dateKey: string, enabled = true) {
  const range = isoBounds(dateKey, 1)
  return useAppointments({ from: range.from, to: range.to }, enabled)
}

export function useMonthAppointments(dateKey: string, enabled = true) {
  const d = new Date(`${dateKey}T00:00:00`)
  const from = new Date(d.getFullYear(), d.getMonth(), 1).toISOString()
  const to = new Date(d.getFullYear(), d.getMonth() + 1, 1).toISOString()
  return useAppointments({ from, to }, enabled)
}
