import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import { patientKeys } from '../api'
import type { DuplicateGroup, PersonDetails } from '../types'

export const duplicateKeys = {
  all: ['patients', 'duplicates'] as const,
}

/** GET /persons/duplicates: candidates grouped by why they match. */
export function useDuplicates() {
  return useQuery({
    queryKey: duplicateKeys.all,
    queryFn: () => api<Array<DuplicateGroup>>('/persons/duplicates'),
  })
}

export interface MergeRequest {
  keep_person_id: string
  merge_person_ids: Array<string>
  fields: Record<string, string>
}

/** POST /persons/merge. */
export function useMergePeople() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: MergeRequest) =>
      api<PersonDetails>('/persons/merge', { method: 'POST', json: body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: duplicateKeys.all })
      void qc.invalidateQueries({ queryKey: patientKeys.lists() })
      void qc.invalidateQueries({ queryKey: patientKeys.people() })
    },
  })
}
