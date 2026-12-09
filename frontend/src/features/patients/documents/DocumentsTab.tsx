import { useId, useState } from 'react'
import { Download, Plus, Trash2 } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { useCan } from '#/lib/auth/session'
import { errorMessage } from '#/lib/api/errors'
import { DOC_TYPE_LABELS, formatBytes, formatDateTime } from '../format'
import { friendlyError } from '../errors'
import {
  fetchDownloadLink,
  useDeleteDocument,
  useDocuments,
  useUploadDocument,
} from './api'
import type { FormEvent } from 'react'
import type { DocType, Document, DownloadLink } from '../types'

const DOC_TYPES = Object.keys(DOC_TYPE_LABELS) as Array<DocType>

const selectClass =
  'block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong'

export function DocumentsTab({ personId }: { personId: string }) {
  const canView = useCan('documents.view')
  const canManage = useCan('documents.manage')
  const docs = useDocuments(personId)
  const [filter, setFilter] = useState<DocType | 'all'>('all')
  const [uploading, setUploading] = useState(false)

  if (!canView) {
    return (
      <p className="py-6 text-sm text-muted">
        You don't have access to documents in this practice.
      </p>
    )
  }
  if (docs.isError) return <Alert>{errorMessage(docs.error)}</Alert>
  if (!docs.data)
    return <p className="py-6 text-sm text-muted">Loading documents…</p>

  const filtered =
    filter === 'all' ? docs.data : docs.data.filter((d) => d.doc_type === filter)

  return (
    <div className="flex flex-col gap-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TypeFilter value={filter} onChange={setFilter} />
        {canManage && !uploading && (
          <Button variant="secondary" onClick={() => setUploading(true)}>
            <Plus className="size-4" aria-hidden="true" />
            Upload document
          </Button>
        )}
      </div>
      {uploading && (
        <UploadForm personId={personId} onDone={() => setUploading(false)} />
      )}
      {filtered.length === 0 ? (
        <p className="text-sm text-muted">
          No documents{filter !== 'all' ? ' of this type' : ''} yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {filtered.map((d) => (
            <DocumentRow
              key={d.id}
              doc={d}
              personId={personId}
              canManage={canManage}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function TypeFilter({
  value,
  onChange,
}: {
  value: DocType | 'all'
  onChange: (v: DocType | 'all') => void
}) {
  const id = useId()
  return (
    <div className="min-w-48">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-text">
        Filter by type
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as DocType | 'all')}
        className={selectClass}
      >
        <option value="all">All types</option>
        {DOC_TYPES.map((t) => (
          <option key={t} value={t}>
            {DOC_TYPE_LABELS[t]}
          </option>
        ))}
      </select>
    </div>
  )
}

function UploadForm({
  personId,
  onDone,
}: {
  personId: string
  onDone: () => void
}) {
  const upload = useUploadDocument(personId)
  const [docType, setDocType] = useState<DocType>('id_document')
  const [note, setNote] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const id = useId()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!file) return
    upload.mutate(
      { file, doc_type: docType, note },
      { onSuccess: () => onDone() },
    )
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
    >
      <div>
        <label
          htmlFor={`${id}-type`}
          className="mb-1.5 block text-sm font-medium text-text"
        >
          Document type
        </label>
        <select
          id={`${id}-type`}
          value={docType}
          onChange={(e) => setDocType(e.target.value as DocType)}
          className={selectClass}
        >
          {DOC_TYPES.map((t) => (
            <option key={t} value={t}>
              {DOC_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      <TextField
        label="Note (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div>
        <label
          htmlFor={`${id}-file`}
          className="mb-1.5 block text-sm font-medium text-text"
        >
          File
        </label>
        <input
          id={`${id}-file`}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          required
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block w-full min-h-11 text-sm text-text file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-raised file:px-3 file:text-sm file:font-medium file:text-text"
        />
        <p className="mt-1.5 text-sm text-muted">
          PDF, JPEG, PNG or WEBP, up to 20 MB.
        </p>
      </div>
      {upload.isError && <Alert>{friendlyError(upload.error)}</Alert>}
      <div className="flex gap-3">
        <Button type="submit" busy={upload.isPending} disabled={!file}>
          Upload
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function DocumentRow({
  doc,
  personId,
  canManage,
}: {
  doc: Document
  personId: string
  canManage: boolean
}) {
  const del = useDeleteDocument(personId)
  const [confirming, setConfirming] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [link, setLink] = useState<DownloadLink | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const previewable =
    doc.content_type === 'application/pdf' || doc.content_type.startsWith('image/')

  const togglePreview = async () => {
    if (previewing) {
      setPreviewing(false)
      return
    }
    setBusy(true)
    setError(null)
    try {
      setLink(await fetchDownloadLink(doc.id))
      setPreviewing(true)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const download = async () => {
    setError(null)
    try {
      const l = await fetchDownloadLink(doc.id)
      window.open(l.url, '_blank', 'noopener')
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <li className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium text-text">{doc.original_filename}</p>
          <p className="text-sm text-muted">
            {DOC_TYPE_LABELS[doc.doc_type]} · {formatBytes(doc.size_bytes)} ·{' '}
            {formatDateTime(doc.created_at)}
          </p>
          {doc.note && <p className="mt-1 text-sm text-text">{doc.note}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {previewable && (
            <Button variant="secondary" busy={busy} onClick={() => void togglePreview()}>
              {previewing ? 'Hide preview' : 'Preview'}
            </Button>
          )}
          <Button variant="secondary" onClick={() => void download()}>
            <Download className="size-4" aria-hidden="true" />
            Download
          </Button>
          {canManage && !confirming && (
            <Button variant="danger" onClick={() => setConfirming(true)}>
              <Trash2 className="size-4" aria-hidden="true" />
              Delete
            </Button>
          )}
        </div>
      </div>
      {confirming && (
        <div
          role="group"
          aria-label="Confirm deleting this document"
          className="mt-3 flex flex-col gap-2 rounded-lg border border-border bg-panel p-3"
        >
          <p className="text-sm text-text">
            Delete {doc.original_filename}? This can't be undone from here.
          </p>
          <div className="flex gap-3">
            <Button
              variant="danger"
              busy={del.isPending}
              onClick={() => del.mutate(doc.id)}
              autoFocus
            >
              Delete
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
          {del.isError && <Alert>{friendlyError(del.error)}</Alert>}
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      {previewing && link && (
        <div className="mt-3 overflow-hidden rounded-lg border border-border">
          {doc.content_type === 'application/pdf' ? (
            <iframe
              src={link.url}
              title={doc.original_filename}
              className="h-96 w-full"
            />
          ) : (
            <img
              src={link.url}
              alt={doc.original_filename}
              className="max-h-96 w-full bg-panel object-contain"
            />
          )}
        </div>
      )}
    </li>
  )
}
