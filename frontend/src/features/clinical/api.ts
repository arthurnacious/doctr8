import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type {
  Addendum,
  Allergy,
  ChronicCondition,
  ClinicalLetter,
  Diagnosis,
  Encounter,
  LetterKind,
  LetterTemplate,
  Note,
  NoteDraft,
  NoteTemplate,
  Prescription,
  Severity,
  Vitals,
  VitalsDraft,
  VitalsTrendPoint,
} from './types'

export const clinicalKeys = {
  all: ['clinical'] as const,
  recent: (limit: number) => ['clinical', 'recent', limit] as const,
  visits: (personId: string) => ['clinical', 'visits', personId] as const,
  encounter: (id: string) => ['clinical', 'encounter', id] as const,
  note: (encounterId: string) => ['clinical', 'note', encounterId] as const,
  addenda: (encounterId: string) =>
    ['clinical', 'addenda', encounterId] as const,
  templates: ['clinical', 'templates'] as const,
  vitals: (encounterId: string) => ['clinical', 'vitals', encounterId] as const,
  vitalsTrend: (personId: string) =>
    ['clinical', 'vitals-trend', personId] as const,
  allergies: (personId: string) => ['clinical', 'allergies', personId] as const,
  conditions: (personId: string) =>
    ['clinical', 'chronic-conditions', personId] as const,
  diagnoses: (encounterId: string) =>
    ['clinical', 'diagnoses', encounterId] as const,
  prescription: (encounterId: string) =>
    ['clinical', 'prescription', encounterId] as const,
  letterTemplates: (kind?: LetterKind) =>
    ['clinical', 'letter-templates', kind ?? 'all'] as const,
  letter: (id: string) => ['clinical', 'letter', id] as const,
  encounterLetters: (encounterId: string) =>
    ['clinical', 'letters', 'encounter', encounterId] as const,
  personLetters: (personId: string) =>
    ['clinical', 'letters', 'person', personId] as const,
}

/** Every encounter for this person, newest first — the patient file's Visits tab. */
export function useVisits(personId: string) {
  return useQuery({
    queryKey: clinicalKeys.visits(personId),
    queryFn: () => api<Array<Encounter>>(`/persons/${personId}/encounters`),
  })
}

/** Recent completed visits across the practice — the dashboard's "past consultations". */
export function useRecentEncounters(limit = 5) {
  return useQuery({
    queryKey: clinicalKeys.recent(limit),
    queryFn: () => api<Array<Encounter>>(`/encounters?limit=${limit}`),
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
    mutationFn: (body: {
      practitioner_id: string
      location_id: string
      appointment_type_id?: string | null
      appointment_id?: string | null
    }) =>
      api<Encounter>(`/patients/${patientId}/encounters`, {
        method: 'POST',
        json: body,
      }),
    onSuccess: (encounter) => {
      qc.setQueryData(clinicalKeys.encounter(encounter.id), encounter)
      void qc.invalidateQueries({ queryKey: ['clinical', 'visits'] })
      if (encounter.appointment_id) {
        void qc.invalidateQueries({ queryKey: ['booking', 'appointments'] })
      }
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
      if (encounter.appointment_id) {
        void qc.invalidateQueries({ queryKey: ['booking', 'appointments'] })
      }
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

// -----------------------------------------------------------------------------
// Notes
// -----------------------------------------------------------------------------

export function useNote(encounterId: string) {
  return useQuery({
    queryKey: clinicalKeys.note(encounterId),
    queryFn: () => api<Note | null>(`/encounters/${encounterId}/note`),
  })
}

/** Autosave: create-or-update the draft. The server rejects it once signed. */
export function useSaveNote(encounterId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (draft: NoteDraft) =>
      api<Note>(`/encounters/${encounterId}/note`, {
        method: 'PUT',
        json: draft,
      }),
    onSuccess: (note) => qc.setQueryData(clinicalKeys.note(encounterId), note),
  })
}

export function useSignNote(encounterId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<Note>(`/encounters/${encounterId}/note/sign`, { method: 'POST' }),
    onSuccess: (note) => qc.setQueryData(clinicalKeys.note(encounterId), note),
  })
}

export function useAddenda(encounterId: string, enabled: boolean) {
  return useQuery({
    queryKey: clinicalKeys.addenda(encounterId),
    queryFn: () =>
      api<Array<Addendum>>(`/encounters/${encounterId}/note/addenda`),
    enabled,
  })
}

export function useAddAddendum(encounterId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: string) =>
      api<Addendum>(`/encounters/${encounterId}/note/addenda`, {
        method: 'POST',
        json: { body },
      }),
    onSuccess: () =>
      void qc.invalidateQueries({
        queryKey: clinicalKeys.addenda(encounterId),
      }),
  })
}

export function useNoteTemplates() {
  return useQuery({
    queryKey: clinicalKeys.templates,
    queryFn: () => api<Array<NoteTemplate>>('/note-templates'),
  })
}

// -----------------------------------------------------------------------------
// Vitals
// -----------------------------------------------------------------------------

export function useVitals(encounterId: string) {
  return useQuery({
    queryKey: clinicalKeys.vitals(encounterId),
    queryFn: () => api<Vitals | null>(`/encounters/${encounterId}/vitals`),
  })
}

export function useSaveVitals(encounterId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (draft: VitalsDraft) =>
      api<Vitals>(`/encounters/${encounterId}/vitals`, {
        method: 'PUT',
        json: draft,
      }),
    onSuccess: (vitals) =>
      qc.setQueryData(clinicalKeys.vitals(encounterId), vitals),
  })
}

export function useVitalsTrend(personId: string) {
  return useQuery({
    queryKey: clinicalKeys.vitalsTrend(personId),
    queryFn: () => api<Array<VitalsTrendPoint>>(`/persons/${personId}/vitals`),
  })
}

// -----------------------------------------------------------------------------
// Allergies
// -----------------------------------------------------------------------------

export function useAllergies(personId: string) {
  return useQuery({
    queryKey: clinicalKeys.allergies(personId),
    queryFn: () => api<Array<Allergy>>(`/persons/${personId}/allergies`),
  })
}

export function useAddAllergy(personId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      substance: string
      severity: Severity
      onset_date?: string | null
    }) =>
      api<Allergy>(`/persons/${personId}/allergies`, {
        method: 'POST',
        json: body,
      }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: clinicalKeys.allergies(personId) }),
  })
}

export function useUpdateAllergy(personId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string
      substance?: string
      severity?: Severity
      onset_date?: string | null
      is_active?: boolean
    }) => api<Allergy>(`/allergies/${id}`, { method: 'PATCH', json: body }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: clinicalKeys.allergies(personId) }),
  })
}

// -----------------------------------------------------------------------------
// Chronic conditions
// -----------------------------------------------------------------------------

export function useChronicConditions(personId: string) {
  return useQuery({
    queryKey: clinicalKeys.conditions(personId),
    queryFn: () =>
      api<Array<ChronicCondition>>(`/persons/${personId}/chronic-conditions`),
  })
}

export function useAddChronicCondition(personId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      condition: string
      severity?: Severity | null
      onset_date?: string | null
    }) =>
      api<ChronicCondition>(`/persons/${personId}/chronic-conditions`, {
        method: 'POST',
        json: body,
      }),
    onSuccess: () =>
      void qc.invalidateQueries({
        queryKey: clinicalKeys.conditions(personId),
      }),
  })
}

export function useUpdateChronicCondition(personId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string
      condition?: string
      severity?: Severity | null
      onset_date?: string | null
      is_active?: boolean
    }) =>
      api<ChronicCondition>(`/chronic-conditions/${id}`, {
        method: 'PATCH',
        json: body,
      }),
    onSuccess: () =>
      void qc.invalidateQueries({
        queryKey: clinicalKeys.conditions(personId),
      }),
  })
}

// -----------------------------------------------------------------------------
// Diagnoses
// -----------------------------------------------------------------------------

export function useDiagnoses(encounterId: string) {
  return useQuery({
    queryKey: clinicalKeys.diagnoses(encounterId),
    queryFn: () =>
      api<Array<Diagnosis>>(`/encounters/${encounterId}/diagnoses`),
  })
}

export function useAddDiagnosis(encounterId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { icd10_code: string }) =>
      api<Diagnosis>(`/encounters/${encounterId}/diagnoses`, {
        method: 'POST',
        json: body,
      }),
    onSuccess: () =>
      void qc.invalidateQueries({
        queryKey: clinicalKeys.diagnoses(encounterId),
      }),
  })
}

export function useRemoveDiagnosis(encounterId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api<undefined>(`/diagnoses/${id}`, { method: 'DELETE' }),
    onSuccess: () =>
      void qc.invalidateQueries({
        queryKey: clinicalKeys.diagnoses(encounterId),
      }),
  })
}

export function useSetPrimaryDiagnosis(encounterId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api<Diagnosis>(`/diagnoses/${id}/primary`, { method: 'POST' }),
    onSuccess: () =>
      void qc.invalidateQueries({
        queryKey: clinicalKeys.diagnoses(encounterId),
      }),
  })
}

// -----------------------------------------------------------------------------
// Prescriptions
// -----------------------------------------------------------------------------

export function usePrescription(encounterId: string) {
  return useQuery({
    queryKey: clinicalKeys.prescription(encounterId),
    queryFn: () =>
      api<Prescription | null>(`/encounters/${encounterId}/prescription`),
  })
}

export function useAddPrescriptionItem(encounterId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      nappi_code: string
      dose: string
      frequency: string
      duration: string
      quantity: number
      repeats: number
      is_chronic: boolean
    }) =>
      api<Prescription>(`/encounters/${encounterId}/prescription/items`, {
        method: 'POST',
        json: body,
      }),
    onSuccess: () =>
      void qc.invalidateQueries({
        queryKey: clinicalKeys.prescription(encounterId),
      }),
  })
}

export function useRemovePrescriptionItem(encounterId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api<undefined>(`/prescription-items/${id}`, { method: 'DELETE' }),
    onSuccess: () =>
      void qc.invalidateQueries({
        queryKey: clinicalKeys.prescription(encounterId),
      }),
  })
}

export function useRepeatChronicMedicines(encounterId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<Prescription>(
        `/encounters/${encounterId}/prescription/repeat-chronic`,
        {
          method: 'POST',
        },
      ),
    onSuccess: () =>
      void qc.invalidateQueries({
        queryKey: clinicalKeys.prescription(encounterId),
      }),
  })
}

// -----------------------------------------------------------------------------
// Referral letters and sick notes
// -----------------------------------------------------------------------------

export function useLetterTemplates(kind?: LetterKind) {
  return useQuery({
    queryKey: clinicalKeys.letterTemplates(kind),
    queryFn: () =>
      api<Array<LetterTemplate>>(
        kind ? `/letter-templates?kind=${kind}` : '/letter-templates',
      ),
  })
}

export function useEncounterLetters(encounterId: string) {
  return useQuery({
    queryKey: clinicalKeys.encounterLetters(encounterId),
    queryFn: () =>
      api<Array<ClinicalLetter>>(`/encounters/${encounterId}/letters`),
  })
}

export function usePersonLetters(personId: string) {
  return useQuery({
    queryKey: clinicalKeys.personLetters(personId),
    queryFn: () => api<Array<ClinicalLetter>>(`/persons/${personId}/letters`),
  })
}

export function useLetter(id: string) {
  return useQuery({
    queryKey: clinicalKeys.letter(id),
    queryFn: () => api<ClinicalLetter>(`/letters/${id}`),
  })
}

export function useCreateLetter(encounterId: string, personId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      kind: LetterKind
      template_id?: string | null
      body: string
      sick_from?: string | null
      sick_to?: string | null
    }) =>
      api<ClinicalLetter>(`/encounters/${encounterId}/letters`, {
        method: 'POST',
        json: body,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({
        queryKey: clinicalKeys.encounterLetters(encounterId),
      })
      void qc.invalidateQueries({
        queryKey: clinicalKeys.personLetters(personId),
      })
    },
  })
}
