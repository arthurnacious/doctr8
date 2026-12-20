/**
 * Patient search for the command palette: name, ID number or membership
 * number go straight to the search endpoint; a file number typed as "A-1042"
 * (or "A1042") is unwrapped to the plain number the endpoint expects.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import { useDebouncedValue } from '#/lib/hooks/useDebouncedValue'
import type { PatientPage } from '#/features/patients/types'

const RESULT_LIMIT = 6
const FILE_NUMBER = /^[A-Za-z]-?(\d+)$/

export function normalizePatientQuery(raw: string): string {
  const q = raw.trim()
  const m = FILE_NUMBER.exec(q)
  return m ? m[1] : q
}

export function usePalettePatientSearch(rawQuery: string) {
  const debounced = useDebouncedValue(rawQuery.trim(), 200)
  const query = normalizePatientQuery(debounced)
  return useQuery({
    queryKey: ['command-palette', 'patients', query],
    queryFn: () =>
      api<PatientPage>('/patients/search', {
        method: 'POST',
        json: { query, status: 'all', page: 1, page_size: RESULT_LIMIT },
      }),
    enabled: query.length >= 2,
    placeholderData: keepPreviousData,
  })
}
