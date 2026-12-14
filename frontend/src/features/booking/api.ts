import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import { useCodeSearch } from '#/features/billing/draft/api'
import type {
  AppointmentType,
  ExceptionKind,
  Location,
  Room,
  TariffCodeRef,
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
    ['booking', 'working-hour-exceptions', from, to, providerId ?? null] as const,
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
      api<AppointmentType>('/appointment-types', { method: 'POST', json: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['booking', 'appointment-types'] })
    },
  })
}

export function useUpdateAppointmentType(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (changes: Partial<AppointmentTypeInput & { is_active: boolean }>) =>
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
