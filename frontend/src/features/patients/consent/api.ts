import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type { ConsentRecord, ConsentStatus, ConsentType } from '../types'

export const consentKeys = {
  list: (personId: string) => ['patients', 'consent', personId] as const,
}

export function useConsent(personId: string) {
  return useQuery({
    queryKey: consentKeys.list(personId),
    queryFn: () => api<Array<ConsentRecord>>(`/persons/${personId}/consent`),
  })
}

/** POST /persons/{id}/consent: a new event, never an edit of a past one. */
export function useRecordConsent(personId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: {
      consent_type: ConsentType
      status: ConsentStatus
      note: string
    }) =>
      api<ConsentRecord>(`/persons/${personId}/consent`, {
        method: 'POST',
        json: {
          consent_type: v.consent_type,
          status: v.status,
          note: v.note.trim() || undefined,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: consentKeys.list(personId) })
    },
  })
}
