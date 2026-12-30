import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type { CreateFileRequest } from './new-file/model'
import type {
  FileMode,
  InactiveReason,
  MembershipHistoryEntry,
  PatientFile,
  PatientPage,
  PatientSearchParams,
  PatientStatus,
  PersonDetails,
  PersonSummary,
  Scheme,
} from './types'

export const PAGE_SIZE = 25

/**
 * Query keys for the people module. Everything starts with 'patients', so
 * `invalidateQueries({ queryKey: patientKeys.all })` refreshes it all.
 */
export const patientKeys = {
  all: ['patients'] as const,
  lists: () => ['patients', 'list'] as const,
  list: (p: PatientSearchParams) => ['patients', 'list', p] as const,
  file: (accountId: string) => ['patients', 'file', accountId] as const,
  people: () => ['patients', 'person'] as const,
  person: (personId: string) => ['patients', 'person', personId] as const,
  memberships: () => ['patients', 'membership'] as const,
  membership: (id: string) => ['patients', 'membership', id] as const,
  membershipHistory: (accountId: string) =>
    ['patients', 'membership-history', accountId] as const,
  settings: () => ['patients', 'settings'] as const,
  schemes: () => ['medical-schemes'] as const,
  personSearch: (q: string) => ['patients', 'person-search', q] as const,
}

/** The patient list. POST so names and ID numbers never go in a URL. */
export function searchPatients(p: PatientSearchParams): Promise<PatientPage> {
  return api<PatientPage>('/patients/search', {
    method: 'POST',
    json: {
      query: p.query.trim() || undefined,
      status: p.status,
      page: p.page,
      page_size: PAGE_SIZE,
    },
  })
}

export function usePatientList(p: PatientSearchParams) {
  return useQuery({
    queryKey: patientKeys.list(p),
    queryFn: () => searchPatients(p),
    // Keep showing the previous page while the next one loads.
    placeholderData: keepPreviousData,
  })
}

export function usePatientFile(accountId: string, enabled = true) {
  return useQuery({
    queryKey: patientKeys.file(accountId),
    queryFn: () => api<PatientFile>(`/patient-files/${accountId}`),
    enabled: enabled && Boolean(accountId),
  })
}

export function usePerson(personId: string | undefined) {
  return useQuery({
    queryKey: patientKeys.person(personId ?? ''),
    queryFn: () => api<PersonDetails>(`/persons/${personId}`),
    enabled: Boolean(personId),
  })
}

/** The practice's file mode, for the new-file flow. */
export function useFileSettings() {
  return useQuery({
    queryKey: patientKeys.settings(),
    queryFn: () => api<{ file_mode: FileMode }>('/patient-files/settings'),
  })
}

export function useSchemes() {
  return useQuery({
    queryKey: patientKeys.schemes(),
    queryFn: () => api<Array<Scheme>>('/medical-schemes'),
    staleTime: 10 * 60_000,
  })
}

/** Find someone already in the practice (POST: names stay out of URLs). */
export function usePersonSearch(query: string) {
  const q = query.trim()
  return useQuery({
    queryKey: patientKeys.personSearch(q),
    queryFn: () =>
      api<Array<PersonSummary>>('/persons/search', {
        method: 'POST',
        json: { query: q, limit: 8 },
      }),
    enabled: q.length >= 2,
    placeholderData: keepPreviousData,
  })
}

/** Find a file to move a patient onto, by searching the patients on it. */
export function useAccountSearch(query: string) {
  const q = query.trim()
  return useQuery({
    queryKey: ['patients', 'account-search', q] as const,
    queryFn: () => searchPatients({ query: q, status: 'active', page: 1 }),
    enabled: q.length >= 2,
    placeholderData: keepPreviousData,
  })
}

/** One request creates people, membership, account and patients together. */
export function useCreateFile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateFileRequest) =>
      api<PatientFile>('/patient-files', { method: 'POST', json: body }),
    onSuccess: (file) => {
      qc.setQueryData(patientKeys.file(file.id), file)
      void qc.invalidateQueries({ queryKey: patientKeys.lists() })
    },
  })
}

// -----------------------------------------------------------------------------
// Editing. Each mutation updates the cache from the response straight away;
// other screens catch up through the patient_file.changed event.
// -----------------------------------------------------------------------------

function useFileMutation<TVars>(
  accountId: string,
  request: (vars: TVars) => Promise<PatientFile>,
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: request,
    onSuccess: (file) => {
      qc.setQueryData(patientKeys.file(accountId), file)
      void qc.invalidateQueries({ queryKey: patientKeys.lists() })
      void qc.invalidateQueries({
        queryKey: patientKeys.membershipHistory(accountId),
      })
    },
  })
}

/** PUT /persons/{id}: replaces the person's details. */
export function useUpdatePerson(personId: string, accountId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: Record<string, string>) =>
      api<PersonDetails>(`/persons/${personId}`, { method: 'PUT', json: body }),
    onSuccess: (person) => {
      qc.setQueryData(patientKeys.person(personId), person)
      // Names show on the file and in the list.
      void qc.invalidateQueries({ queryKey: patientKeys.file(accountId) })
      void qc.invalidateQueries({ queryKey: patientKeys.lists() })
    },
  })
}

/** PATCH /medical-aid-memberships/{id}: plan or membership number. */
export function useUpdateMembership(membershipId: string, accountId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { plan_id: string; membership_number: string }) =>
      api<Membership>(`/medical-aid-memberships/${membershipId}`, {
        method: 'PATCH',
        json: body,
      }),
    onSuccess: (membership) => {
      qc.setQueryData(patientKeys.membership(membershipId), membership)
      void qc.invalidateQueries({ queryKey: patientKeys.file(accountId) })
      void qc.invalidateQueries({ queryKey: patientKeys.lists() })
      void qc.invalidateQueries({
        queryKey: patientKeys.membershipHistory(accountId),
      })
    },
  })
}

/** PATCH /accounts/{id}: a new medical aid, or private. */
export function useChangeMedicalAid(accountId: string) {
  return useFileMutation(accountId, (body: object) =>
    api<PatientFile>(`/accounts/${accountId}`, { method: 'PATCH', json: body }),
  )
}

/** POST /accounts/{id}/patients: a new or existing person as a dependant. */
export function useAddDependant(accountId: string) {
  return useFileMutation(accountId, (body: object) =>
    api<PatientFile>(`/accounts/${accountId}/patients`, {
      method: 'POST',
      json: body,
    }),
  )
}

/** PATCH /accounts/{id}: a new guarantor. */
export function useChangeGuarantor(accountId: string) {
  return useFileMutation(accountId, (body: { guarantor_person_id: string }) =>
    api<PatientFile>(`/accounts/${accountId}`, { method: 'PATCH', json: body }),
  )
}

/** PUT /accounts/{id}/main-member: swap who holds dependant code 00. */
export function useChangeMainMember(accountId: string) {
  return useFileMutation(accountId, (body: { person_id: string }) =>
    api<PatientFile>(`/accounts/${accountId}/main-member`, {
      method: 'PUT',
      json: body,
    }),
  )
}

/**
 * PUT /patients/{id}/move: to an existing file, or `new_file: true` to spin
 * off a fresh private one. The response is just the moved patient, so both
 * the old and new file need refreshing.
 */
export function useMovePatient(sourceAccountId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: {
      patientId: string
      target_account_id?: string
      new_file?: boolean
      dependant_code?: string
    }) =>
      api<{ account_id: string }>(`/patients/${v.patientId}/move`, {
        method: 'PUT',
        json: {
          target_account_id: v.target_account_id,
          new_file: v.new_file,
          dependant_code: v.dependant_code,
        },
      }),
    onSuccess: (moved) => {
      void qc.invalidateQueries({ queryKey: patientKeys.file(sourceAccountId) })
      void qc.invalidateQueries({
        queryKey: patientKeys.file(moved.account_id),
      })
      void qc.invalidateQueries({ queryKey: patientKeys.lists() })
    },
  })
}

/** PUT /patients/{id}/status. A reason only makes sense alongside "inactive". */
export function useSetPatientStatus(accountId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: {
      patientId: string
      status: PatientStatus
      reason?: InactiveReason
    }) =>
      api(`/patients/${v.patientId}/status`, {
        method: 'PUT',
        json: { status: v.status, reason: v.reason },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: patientKeys.file(accountId) })
      void qc.invalidateQueries({ queryKey: patientKeys.lists() })
    },
  })
}

/** PUT /patients/{id}/deceased: marks every active file this person has. */
export function useMarkDeceased(accountId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { patientId: string; date_of_death: string }) =>
      api(`/patients/${v.patientId}/deceased`, {
        method: 'PUT',
        json: { date_of_death: v.date_of_death },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: patientKeys.file(accountId) })
      void qc.invalidateQueries({ queryKey: patientKeys.lists() })
    },
  })
}

export interface Membership {
  id: string
  scheme_id: string
  scheme_name: string
  plan_id: string
  plan_name: string
  membership_number: string
  main_member_person_id: string
}

/** GET /medical-aid-memberships/{id}: needed to edit the plan. */
export function useMembership(membershipId: string | undefined) {
  return useQuery({
    queryKey: patientKeys.membership(membershipId ?? ''),
    queryFn: () => api<Membership>(`/medical-aid-memberships/${membershipId}`),
    enabled: Boolean(membershipId),
  })
}

/** GET /accounts/{id}/membership-history: every medical aid this file has had. */
export function useMembershipHistory(accountId: string) {
  return useQuery({
    queryKey: patientKeys.membershipHistory(accountId),
    queryFn: () =>
      api<Array<MembershipHistoryEntry>>(
        `/accounts/${accountId}/membership-history`,
      ),
  })
}
