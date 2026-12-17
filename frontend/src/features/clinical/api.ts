import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type { Encounter } from './types'

export const clinicalKeys = {
  all: ['clinical'] as const,
  visits: (personId: string) => ['clinical', 'visits', personId] as const,
  encounter: (id: string) => ['clinical', 'encounter', id] as const,
}

/** Every encounter for this person, newest first — the patient file's Visits tab. */
export function useVisits(personId: string) {
  return useQuery({
    queryKey: clinicalKeys.visits(personId),
    queryFn: () => api<Array<Encounter>>(`/persons/${personId}/encounters`),
  })
}

export function useEncounter(id: string) {
  return useQuery({
    queryKey: clinicalKeys.encounter(id),
    queryFn: () => api<Encounter>(`/encounters/${id}`),
  })
}

export function useStartEncounter(patientId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { practitioner_id: string; location_id: string }) =>
      api<Encounter>(`/patients/${patientId}/encounters`, {
        method: 'POST',
        json: body,
      }),
    onSuccess: (encounter) => {
      qc.setQueryData(clinicalKeys.encounter(encounter.id), encounter)
      void qc.invalidateQueries({ queryKey: ['clinical', 'visits'] })
    },
  })
}

export function useCompleteEncounter(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<Encounter>(`/encounters/${id}/complete`, { method: 'POST' }),
    onSuccess: (encounter) => {
      qc.setQueryData(clinicalKeys.encounter(id), encounter)
      void qc.invalidateQueries({ queryKey: ['clinical', 'visits'] })
    },
  })
}

export function useCancelEncounter(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<Encounter>(`/encounters/${id}/cancel`, { method: 'POST' }),
    onSuccess: (encounter) => {
      qc.setQueryData(clinicalKeys.encounter(id), encounter)
      void qc.invalidateQueries({ queryKey: ['clinical', 'visits'] })
    },
  })
}
