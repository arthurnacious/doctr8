import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type { DocType, Document, DownloadLink } from '../types'

export const documentKeys = {
  list: (personId: string) => ['patients', 'documents', personId] as const,
  forEncounter: (encounterId: string) =>
    ['patients', 'documents', 'encounter', encounterId] as const,
}

export function useDocuments(personId: string) {
  return useQuery({
    queryKey: documentKeys.list(personId),
    queryFn: () => api<Array<Document>>(`/persons/${personId}/documents`),
  })
}

/** Documents tagged to one visit — lab results and scans. */
export function useEncounterDocuments(encounterId: string) {
  return useQuery({
    queryKey: documentKeys.forEncounter(encounterId),
    queryFn: () => api<Array<Document>>(`/encounters/${encounterId}/documents`),
  })
}

/** POST /persons/{id}/documents: multipart, so the file never touches JSON. */
export function useUploadDocument(personId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: {
      file: File
      doc_type: DocType
      note: string
      encounter_id?: string
    }) => {
      const form = new FormData()
      form.set('doc_type', v.doc_type)
      if (v.note.trim()) form.set('note', v.note.trim())
      if (v.encounter_id) form.set('encounter_id', v.encounter_id)
      form.set('file', v.file)
      return api<Document>(`/persons/${personId}/documents`, {
        method: 'POST',
        formData: form,
      })
    },
    onSuccess: (doc) => {
      void qc.invalidateQueries({ queryKey: documentKeys.list(personId) })
      if (doc.encounter_id) {
        void qc.invalidateQueries({
          queryKey: documentKeys.forEncounter(doc.encounter_id),
        })
      }
    },
  })
}

/** GET /documents/{id}/download: a fresh, short-lived link each time. */
export function fetchDownloadLink(id: string): Promise<DownloadLink> {
  return api<DownloadLink>(`/documents/${id}/download`)
}

export function useDeleteDocument(personId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api(`/documents/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: documentKeys.list(personId) })
    },
  })
}
