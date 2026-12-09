import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import type { DocType, Document, DownloadLink } from '../types'

export const documentKeys = {
  list: (personId: string) => ['patients', 'documents', personId] as const,
}

export function useDocuments(personId: string) {
  return useQuery({
    queryKey: documentKeys.list(personId),
    queryFn: () => api<Array<Document>>(`/persons/${personId}/documents`),
  })
}

/** POST /persons/{id}/documents: multipart, so the file never touches JSON. */
export function useUploadDocument(personId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { file: File; doc_type: DocType; note: string }) => {
      const form = new FormData()
      form.set('doc_type', v.doc_type)
      if (v.note.trim()) form.set('note', v.note.trim())
      form.set('file', v.file)
      return api<Document>(`/persons/${personId}/documents`, {
        method: 'POST',
        formData: form,
      })
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: documentKeys.list(personId) })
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
