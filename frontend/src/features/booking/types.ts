/** Booking stage 1: setup data (appointment types, locations/rooms, working hours). */

export interface AppointmentType {
  id: string
  name: string
  default_duration_mins: number
  color: string
  is_active: boolean
  tariff_code_ids: Array<string>
  created_at: string
  updated_at: string
}

export interface Location {
  id: string
  name: string
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface Room {
  id: string
  location_id: string
  name: string
  is_active: boolean
  created_at: string
  updated_at: string
}

/** 0 = Monday … 6 = Sunday (chrono's `num_days_from_monday`). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6

export interface WorkingHour {
  id: string
  provider_id: string
  location_id: string
  weekday: Weekday
  starts_at: string
  ends_at: string
}

export type ExceptionKind = 'leave' | 'half_day' | 'public_holiday' | 'extra_hours'

export interface WorkingHourException {
  id: string
  provider_id: string | null
  location_id: string
  date: string
  kind: ExceptionKind
  starts_at: string | null
  ends_at: string | null
  note: string | null
}

export interface TariffCodeRef {
  id: string
  code: string
  description: string
}
