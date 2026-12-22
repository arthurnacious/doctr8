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

/** Booking stage 2: appointments and availability. */

export type AppointmentStatus =
  | 'booked'
  | 'confirmed'
  | 'arrived'
  | 'in_consultation'
  | 'completed'
  | 'no_show'
  | 'cancelled'

export interface Appointment {
  id: string
  patient_id: string
  account_id: string
  dependant_code: string
  patient_first_name: string
  patient_last_name: string
  practitioner_id: string
  practitioner_title: string | null
  practitioner_first_name: string | null
  practitioner_last_name: string
  location_id: string
  location_name: string
  room_id: string | null
  room_name: string | null
  appointment_type_id: string
  appointment_type_name: string
  appointment_type_color: string
  starts_at: string
  ends_at: string
  status: AppointmentStatus
  cancel_reason: string | null
  notes: string | null
  overbooked: boolean
  status_changed_at: string
  created_at: string
}

export interface FreeSlot {
  location_id: string
  starts_at: string
  ends_at: string
}

/** Booking stage 5: reminders and the waiting list. */

export type ReminderChannel = 'sms' | 'whatsapp' | 'email'

export interface ReminderSetting {
  id: string
  channel: ReminderChannel
  lead_minutes: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface WaitingListEntry {
  id: string
  patient_id: string
  account_id: string
  dependant_code: string
  patient_first_name: string
  patient_last_name: string
  practitioner_id: string
  practitioner_first_name: string | null
  practitioner_last_name: string
  appointment_type_id: string | null
  appointment_type_name: string | null
  notes: string | null
  created_at: string
}
