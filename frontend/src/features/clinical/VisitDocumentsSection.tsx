import { useId, useState } from 'react'
import { Plus } from 'lucide-react'
import type { FormEvent } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { useCan, useSession } from '#/lib/auth/session'
import { useRovingRows } from '#/lib/hooks/useRovingRows'
import { friendlyError } from '#/features/patients/errors'
import { DOC_TYPE_LABELS, formatBytes, formatDateTime } from '#/features/patients/format'
import {
  fetchDownloadLink,
  useEncounterDocuments,
  useUploadDocument,
} from '#/features/patients/documents/api'
import type { DocType, Document } from '#/features/patients/types'

const DOC_TYPES: Array<DocType> = ['report', 'other']

const selectClass =
  'block min-h-9 rounded-md border border-border bg-page px-2 text-sm text-text'

export function VisitDocumentsSection({
  encounterId,
  personId,
}: {
  encounterId: string
  personId: string
}) {
  const canView = useCan('documents.view')
  const canManage = useCan('documents.manage')
  const docs = useEncounterDocuments(encounterId)
  const [uploading, setUploading] = useState(false)
  const session = useSession()
  const powerModeOn = session.status === 'signed_in' && session.user.power_mode
  const list = docs.data ?? []
  const { current, registerRow, onKeyDown, setActive } = useRovingRows<
    Document,
    HTMLLIElement
  >(
    list,
    (d) => void fetchDownloadLink(d.id).then((l) => window.open(l.url, '_blank', 'noopener')),
    powerModeOn,
  )

  if (!canView) {
    return (
      <section aria-label="Lab results and scans" className="rounded-lg border border-border bg-panel p-5">
        <h3 className="mb-2 text-sm font-semibold text-text">Lab results and scans</h3>
        <p className="text-sm text-muted">
          You don't have access to documents in this practice.
        </p>
      </section>
    )
  }

  return (
    <section aria-label="Lab results and scans" className="rounded-lg border border-border bg-panel p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">Lab results and scans</h3>
        {canManage && !uploading && (
          <Button
            variant="ghost"
            onClick={() => setUploading(true)}
            className="min-h-7 px-2 text-xs"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            Attach
          </Button>
        )}
      </div>

      {!docs.data ? (
        <p className="mt-2 text-sm text-muted">Loading…</p>
      ) : list.length === 0 && !uploading ? (
        <p className="mt-2 text-sm text-muted">Nothing attached to this visit yet.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2" aria-label="Attachments">
          {list.map((d, index) => (
            <li
              key={d.id}
              ref={registerRow(index)}
              tabIndex={index === current ? 0 : -1}
              onKeyDown={(e) => onKeyDown(e, index)}
              onFocus={() => setActive(index)}
              onClick={() =>
                void fetchDownloadLink(d.id).then((l) =>
                  window.open(l.url, '_blank', 'noopener'),
                )
              }
              aria-label={`Download ${d.original_filename}`}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none"
            >
              <div>
                <p className="text-sm text-text">{d.original_filename}</p>
                <p className="text-xs text-muted">
                  {DOC_TYPE_LABELS[d.doc_type]} · {formatBytes(d.size_bytes)} ·{' '}
                  {formatDateTime(d.created_at)}
                </p>
              </div>
              <span className="text-xs text-muted">Download</span>
            </li>
          ))}
        </ul>
      )}

      {uploading && (
        <AttachForm
          personId={personId}
          encounterId={encounterId}
          onDone={() => setUploading(false)}
        />
      )}
    </section>
  )
}

function AttachForm({
  personId,
  encounterId,
  onDone,
}: {
  personId: string
  encounterId: string
  onDone: () => void
}) {
  const upload = useUploadDocument(personId)
  const [docType, setDocType] = useState<DocType>('report')
  const [file, setFile] = useState<File | null>(null)
  const id = useId()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!file) return
    upload.mutate(
      { file, doc_type: docType, note: '', encounter_id: encounterId },
      { onSuccess: onDone },
    )
  }

  return (
    <form
      onSubmit={submit}
      className="mt-2 flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
    >
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor={`${id}-type`} className="mb-1 block text-xs font-medium text-text">
            Type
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
        <div>
          <label htmlFor={`${id}-file`} className="mb-1 block text-xs font-medium text-text">
            File
          </label>
          <input
            id={`${id}-file`}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            required
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block min-h-9 text-sm text-text file:mr-2 file:min-h-9 file:rounded-md file:border-0 file:bg-raised file:px-2 file:text-xs file:font-medium file:text-text"
          />
        </div>
      </div>
      {upload.isError && <Alert>{friendlyError(upload.error)}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" busy={upload.isPending} disabled={!file} className="min-h-9 px-3 text-xs">
          Attach
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} className="min-h-9 px-3 text-xs">
          Cancel
        </Button>
      </div>
    </form>
  )
}
