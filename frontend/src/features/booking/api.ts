import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import { useCodeSearch } from '#/features/billing/draft/api'
import type {
  Appointment,
  AppointmentStatus,
  AppointmentType,
  ExceptionKind,
  FreeSlot,
  Location,
  ReminderChannel,
  ReminderSetting,
  Room,
  TariffCodeRef,
  WaitingListEntry,
  WorkingHour,
  WorkingHourException,
} from './types'

export const bookingKeys = {
  appointmentTypes: (includeInactive: boolean) =>
    ['booking', 'appointment-types', includeInactive] as const,
  locations: (includeInactive: boolean) =>
    ['booking', 'locations', includeInactive] as const,
  rooms: (locationId: string, includeInactive: boolean) =>
    ['booking', 'rooms', locationId, includeInactive] as const,
  workingHours: (providerId: string, locationId?: string) =>
    ['booking', 'working-hours', providerId, locationId ?? null] as const,
  exceptions: (from: string, to: string, providerId?: string) =>
    [
      'booking',
      'working-hour-exceptions',
      from,
      to,
      providerId ?? null,
    ] as const,
  appointments: (filter: AppointmentFilter) =>
    ['booking', 'appointments', filter] as const,
  freeSlots: (filter: FreeSlotsFilter) =>
    ['booking', 'free-slots', filter] as const,
  reminderSettings: ['booking', 'reminder-settings'] as const,
  waitingList: ['booking', 'waiting-list'] as const,
  waitingListMatches: (practitionerId: string, appointmentTypeId?: string) =>
    [
      'booking',
      'waiting-list',
      'matches',
      practitionerId,
      appointmentTypeId ?? null,
    ] as const,
}

// -----------------------------------------------------------------------------
// Appointment types
// -----------------------------------------------------------------------------

export function useAppointmentTypes(includeInactive = false) {
  return useQuery({
    queryKey: bookingKeys.appointmentTypes(includeInactive),
    queryFn: () =>
      api<Array<AppointmentType>>(
        `/appointment-types?include_inactive=${includeInactive}`,
      ),
  })
}

export interface AppointmentTypeInput {
  name: string
  default_duration_mins: number
  color: string
  tariff_code_ids: Array<string>
}

export function useCreateAppointmentType() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: AppointmentTypeInput) =>
      api<AppointmentType>('/appointment-types', {
        method: 'POST',
        json: input,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['booking', 'appointment-types'] })
    },
  })
}

export function useUpdateAppointmentType(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (
      changes: Partial<AppointmentTypeInput & { is_active: boolean }>,
    ) =>
      api<AppointmentType>(`/appointment-types/${id}`, {
        method: 'PUT',
        json: changes,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['booking', 'appointment-types'] })
    },
  })
}

export function useTariffSearch(q: string) {
  return useCodeSearch<TariffCodeRef>('tariffs', q)
}

// -----------------------------------------------------------------------------
// Locations and rooms
// -----------------------------------------------------------------------------

export function useLocations(includeInactive = false) {
  return useQuery({
    queryKey: bookingKeys.locations(includeInactive),
    queryFn: () =>
      api<Array<Location>>(`/locations?include_inactive=${includeInactive}`),
  })
}

export function useCreateLocation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) =>
      api<Location>('/locations', { method: 'POST', json: { name } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['booking', 'locations'] })
    },
  })
}

export function useUpdateLocation(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (changes: Partial<{ name: string; is_active: boolean }>) =>
      api<Location>(`/locations/${id}`, { method: 'PUT', json: changes }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['booking', 'locations'] })
    },
  })
}

export function useRooms(locationId: string, includeInactive = false) {
  return useQuery({
    queryKey: bookingKeys.rooms(locationId, includeInactive),
    queryFn: () =>
      api<Array<Room>>(
        `/locations/${locationId}/rooms?include_inactive=${includeInactive}`,
      ),
    enabled: Boolean(locationId),
  })
}

export function useCreateRoom(locationId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) =>
      api<Room>(`/locations/${locationId}/rooms`, {
        method: 'POST',
        json: { name },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['booking', 'rooms', locationId] })
    },
  })
}

export function useUpdateRoom(id: string, locationId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (changes: Partial<{ name: string; is_active: boolean }>) =>
      api<Room>(`/rooms/${id}`, { method: 'PUT', json: changes }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['booking', 'rooms', locationId] })
    },
  })
}

// -----------------------------------------------------------------------------
// Working hours and exceptions
// -----------------------------------------------------------------------------

export function useWorkingHours(providerId: string, locationId?: string) {
  const qs = locationId ? `?location_id=${locationId}` : ''
  return useQuery({
    queryKey: bookingKeys.workingHours(providerId, locationId),
    queryFn: () =>
      api<Array<WorkingHour>>(`/providers/${providerId}/working-hours${qs}`),
    enabled: Boolean(providerId),
  })
}

export interface WorkingHourInput {
  location_id: string
  weekday: number
  starts_at: string
  ends_at: string
}

export function useCreateWorkingHour(providerId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: WorkingHourInput) =>
      api<WorkingHour>(`/providers/${providerId}/working-hours`, {
        method: 'POST',
        json: input,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: ['booking', 'working-hours', providerId],
      })
    },
  })
}

export function useDeleteWorkingHour(providerId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/working-hours/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: ['booking', 'working-hours', providerId],
      })
    },
  })
}

export function useWorkingHourExceptions(
  from: string,
  to: string,
  providerId?: string,
) {
  const qs = new URLSearchParams({ from, to })
  if (providerId) qs.set('provider_id', providerId)
  return useQuery({
    queryKey: bookingKeys.exceptions(from, to, providerId),
    queryFn: () =>
      api<Array<WorkingHourException>>(`/working-hour-exceptions?${qs}`),
    enabled: Boolean(from) && Boolean(to),
  })
}

export interface ExceptionInput {
  provider_id?: string
  date: string
  kind: ExceptionKind
  starts_at?: string
  ends_at?: string
  note?: string
}

export function useCreateException(locationId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: ExceptionInput) =>
      api<WorkingHourException>(
        `/locations/${locationId}/working-hour-exceptions`,
        { method: 'POST', json: input },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: ['booking', 'working-hour-exceptions'],
      })
    },
  })
}

export function useDeleteException() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/working-hour-exceptions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: ['booking', 'working-hour-exceptions'],
      })
    },
  })
}

// -----------------------------------------------------------------------------
// Appointments (the diary)
// -----------------------------------------------------------------------------

export interface AppointmentFilter {
  from: string
  to: string
  practitioner_id?: string
  location_id?: string
  patient_id?: string
}

function appointmentQuery(filter: object): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(
    filter as Record<string, string | undefined>,
  )) {
    if (v) qs.set(k, v)
  }
  return qs.toString()
}

export function useAppointments(filter: AppointmentFilter, enabled = true) {
  return useQuery({
    queryKey: bookingKeys.appointments(filter),
    queryFn: () =>
      api<Array<Appointment>>(`/appointments?${appointmentQuery(filter)}`),
    enabled,
  })
}

export interface FreeSlotsFilter {
  practitioner_id: string
  appointment_type_id: string
  from: string
  to: string
  location_id?: string
}

export function useFreeSlots(filter: FreeSlotsFilter, enabled = true) {
  return useQuery({
    queryKey: bookingKeys.freeSlots(filter),
    queryFn: () =>
      api<Array<FreeSlot>>(
        `/appointments/free-slots?${appointmentQuery(filter)}`,
      ),
    enabled:
      enabled &&
      Boolean(filter.practitioner_id) &&
      Boolean(filter.appointment_type_id),
  })
}

export interface BookingInput {
  patient_id: string
  practitioner_id: string
  location_id: string
  room_id?: string
  appointment_type_id: string
  starts_at: string
  ends_at?: string
  notes?: string
  overbook?: boolean
}

function invalidateDiary(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ['booking', 'appointments'] })
  void qc.invalidateQueries({ queryKey: ['booking', 'free-slots'] })
}

export function useBookAppointment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: BookingInput) =>
      api<Appointment>('/appointments', { method: 'POST', json: input }),
    onSuccess: () => invalidateDiary(qc),
  })
}

export interface WalkInInput {
  patient_id: string
  practitioner_id: string
  location_id: string
  room_id?: string
  appointment_type_id: string
  notes?: string
  overbook?: boolean
}

export function useWalkIn() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: WalkInInput) =>
      api<Appointment>('/appointments/walk-in', {
        method: 'POST',
        json: input,
      }),
    onSuccess: () => invalidateDiary(qc),
  })
}

export interface RescheduleInput {
  starts_at: string
  ends_at: string
  practitioner_id?: string
  /** Leave unset to keep the current room, `null` to clear it. */
  room_id?: string | null
  overbook?: boolean
}

/** Takes the appointment id per call, so one instance can reschedule any block dragged in the grid. */
export function useRescheduleAppointment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: RescheduleInput & { id: string }) =>
      api<Appointment>(`/appointments/${id}`, { method: 'PUT', json: input }),
    onSuccess: () => invalidateDiary(qc),
  })
}

export function useSetAppointmentStatus(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { status: AppointmentStatus; reason?: string }) =>
      api<Appointment>(`/appointments/${id}/status`, {
        method: 'PUT',
        json: input,
      }),
    onSuccess: () => invalidateDiary(qc),
  })
}

// -----------------------------------------------------------------------------
// Reminder settings
// -----------------------------------------------------------------------------

export function useReminderSettings() {
  return useQuery({
    queryKey: bookingKeys.reminderSettings,
    queryFn: () => api<Array<ReminderSetting>>('/reminder-settings'),
  })
}

export function useCreateReminderSetting() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { channel: ReminderChannel; lead_minutes: number }) =>
      api<ReminderSetting>('/reminder-settings', {
        method: 'POST',
        json: input,
      }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: bookingKeys.reminderSettings }),
  })
}

export function useSetReminderSettingActive(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (is_active: boolean) =>
      api<ReminderSetting>(`/reminder-settings/${id}`, {
        method: 'PUT',
        json: { is_active },
      }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: bookingKeys.reminderSettings }),
  })
}

export function useDeleteReminderSetting() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/reminder-settings/${id}`, { method: 'DELETE' }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: bookingKeys.reminderSettings }),
  })
}

// -----------------------------------------------------------------------------
// Waiting list
// -----------------------------------------------------------------------------

export function useWaitingList() {
  return useQuery({
    queryKey: bookingKeys.waitingList,
    queryFn: () => api<Array<WaitingListEntry>>('/waiting-list'),
  })
}

/** Entries wanting an earlier slot with this practitioner (and this
 * appointment type, when given) — what a cancellation just freed up. */
export function useWaitingListMatches(
  practitionerId: string,
  appointmentTypeId?: string,
) {
  const qs = new URLSearchParams({ practitioner_id: practitionerId })
  if (appointmentTypeId) qs.set('appointment_type_id', appointmentTypeId)
  return useQuery({
    queryKey: bookingKeys.waitingListMatches(practitionerId, appointmentTypeId),
    queryFn: () => api<Array<WaitingListEntry>>(`/waiting-list/matches?${qs}`),
    enabled: Boolean(practitionerId),
  })
}

export interface WaitingListEntryInput {
  patient_id: string
  practitioner_id: string
  appointment_type_id?: string
  notes?: string
}

export function useAddToWaitingList() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: WaitingListEntryInput) =>
      api<WaitingListEntry>('/waiting-list', { method: 'POST', json: input }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ['booking', 'waiting-list'] }),
  })
}

export function useRemoveFromWaitingList() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/waiting-list/${id}`, { method: 'DELETE' }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ['booking', 'waiting-list'] }),
  })
}
