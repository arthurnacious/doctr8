import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { formatDateTime } from '#/features/patients/format'
import { useDebouncedValue } from '#/lib/hooks/useDebouncedValue'
import { errorMessage } from '#/lib/api/errors'
import { useCan, useSession } from '#/lib/auth/session'
import { useShortcut } from '#/lib/shortcuts/useShortcut'
import { Kbd } from '#/components/ui/Kbd'
import {
  useAddAddendum,
  useAddenda,
  useNote,
  useNoteTemplates,
  useSaveNote,
  useSignNote,
} from './api'
import type { Note } from './types'

const SAVE_DELAY_MS = 2500

const SECTIONS: ReadonlyArray<{
  key: 'subjective' | 'objective' | 'assessment' | 'plan'
  label: string
}> = [
  { key: 'subjective', label: 'Subjective' },
  { key: 'objective', label: 'Objective' },
  { key: 'assessment', label: 'Assessment' },
  { key: 'plan', label: 'Plan' },
]

export function NotesSection({ encounterId }: { encounterId: string }) {
  const canView = useCan('clinical_notes.view')
  const note = useNote(encounterId)

  if (!canView) {
    return (
      <section className="rounded-lg border border-border bg-panel p-5">
        <h3 className="mb-2 text-sm font-semibold text-text">Notes</h3>
        <p className="text-sm text-muted">
          You don't have access to clinical notes in this practice.
        </p>
      </section>
    )
  }
  if (note.isError) {
    return (
      <section className="rounded-lg border border-border bg-panel p-5">
        <Alert>{errorMessage(note.error)}</Alert>
      </section>
    )
  }
  if (note.data === undefined) {
    return (
      <section className="rounded-lg border border-border bg-panel p-5">
        <p className="text-sm text-muted">Loading notes…</p>
      </section>
    )
  }
  return <NoteEditor encounterId={encounterId} initial={note.data} />
}

type Fields = Record<(typeof SECTIONS)[number]['key'], string>

function NoteEditor({
  encounterId,
  initial,
}: {
  encounterId: string
  initial: Note | null
}) {
  const canWrite = useCan('clinical_notes.write')
  const session = useSession()
  const powerModeOn =
    session.status === 'signed_in' && session.user.power_mode
  const templates = useNoteTemplates()
  const save = useSaveNote(encounterId)
  const sign = useSignNote(encounterId)

  const signed = initial?.status === 'signed'
  const [fields, setFields] = useState<Fields>(() => ({
    subjective: initial?.subjective ?? '',
    objective: initial?.objective ?? '',
    assessment: initial?.assessment ?? '',
    plan: initial?.plan ?? '',
  }))
  const [templateId, setTemplateId] = useState(initial?.template_id ?? '')
  const [confirmingSign, setConfirmingSign] = useState(false)
  const lastSaved = useRef(
    JSON.stringify({ ...fields, template_id: initial?.template_id ?? null }),
  )
  const templateSelectId = useId()

  useShortcut(
    {
      id: 'consultation.sign-note',
      keys: 'mod+enter',
      label: 'Sign note (confirms, then signs)',
      group: 'Consultation',
      scope: { screen: 'consultation' },
      powerModeOnly: true,
      permission: 'clinical_notes.write',
      allowInInputs: true,
    },
    () => {
      if (signed || !canWrite || !initial) return
      if (confirmingSign) {
        sign.mutate(undefined, { onSettled: () => setConfirmingSign(false) })
      } else {
        setConfirmingSign(true)
      }
    },
  )

  const debounced = useDebouncedValue(
    { ...fields, template_id: templateId || null },
    SAVE_DELAY_MS,
  )

  useEffect(() => {
    if (signed || !canWrite) return
    const json = JSON.stringify(debounced)
    if (json === lastSaved.current) return
    lastSaved.current = json
    save.mutate(debounced)
  }, [debounced, signed, canWrite])

  function applyTemplate(id: string) {
    setTemplateId(id)
    const tpl = templates.data?.find((t) => t.id === id)
    if (tpl) {
      setFields({
        subjective: tpl.subjective ?? '',
        objective: tpl.objective ?? '',
        assessment: tpl.assessment ?? '',
        plan: tpl.plan ?? '',
      })
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-text">Notes</h3>
        {signed ? (
          <p className="text-sm text-muted">
            Signed by {initial.signed_by_name} ·{' '}
            {initial.signed_at && formatDateTime(initial.signed_at)}
          </p>
        ) : (
          save.isPending && <p className="text-xs text-muted">Saving…</p>
        )}
      </div>

      {!signed && canWrite && templates.data && templates.data.length > 0 && (
        <div>
          <label
            htmlFor={templateSelectId}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Start from a template
          </label>
          <select
            id={templateSelectId}
            value={templateId}
            onChange={(e) => applyTemplate(e.target.value)}
            className="block min-h-11 w-full max-w-xs rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong sm:w-auto"
          >
            <option value="">No template</option>
            {templates.data
              .filter((t) => t.is_active)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {SECTIONS.map(({ key, label }) => (
          <NoteField
            key={key}
            label={label}
            value={fields[key]}
            readOnly={signed || !canWrite}
            onChange={(v) => setFields((f) => ({ ...f, [key]: v }))}
          />
        ))}
      </div>

      {save.isError && <Alert>{errorMessage(save.error)}</Alert>}

      {!signed && canWrite && initial && (
        <div>
          {confirmingSign ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-text">
                Sign this note? It can't be edited afterwards.
              </p>
              <Button
                busy={sign.isPending}
                onClick={() =>
                  sign.mutate(undefined, {
                    onSettled: () => setConfirmingSign(false),
                  })
                }
              >
                Sign
              </Button>
              <Button variant="ghost" onClick={() => setConfirmingSign(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => setConfirmingSign(true)}>
              Sign note
              {powerModeOn && <Kbd keys="mod+enter" />}
            </Button>
          )}
          {sign.isError && <Alert>{errorMessage(sign.error)}</Alert>}
        </div>
      )}

      {signed && (
        <Addenda
          encounterId={encounterId}
          noteId={initial.id}
          canWrite={canWrite}
        />
      )}
    </section>
  )
}

function NoteField({
  label,
  value,
  readOnly,
  onChange,
}: {
  label: string
  value: string
  readOnly: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-sm font-medium text-text"
      >
        {label}
      </label>
      {readOnly ? (
        <p className="min-h-20 whitespace-pre-wrap rounded-lg border border-border bg-card px-3 py-2 text-sm text-text">
          {value || '—'}
        </p>
      ) : (
        <textarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={4}
          className="block w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-text hover:border-border-strong"
        />
      )}
    </div>
  )
}

function Addenda({
  encounterId,
  canWrite,
}: {
  encounterId: string
  noteId: string
  canWrite: boolean
}) {
  const addenda = useAddenda(encounterId, true)
  const add = useAddAddendum(encounterId)
  const [adding, setAdding] = useState(false)
  const [body, setBody] = useState('')
  const bodyId = useId()

  return (
    <div className="border-t border-border pt-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-text">Addenda</h4>
        {canWrite && !adding && (
          <Button
            variant="ghost"
            onClick={() => setAdding(true)}
            className="min-h-7 px-2 text-xs"
          >
            Add addendum
          </Button>
        )}
      </div>
      {addenda.data && addenda.data.length > 0 && (
        <ul className="mt-2 flex flex-col gap-3">
          {addenda.data.map((a) => (
            <li
              key={a.id}
              className="rounded-lg border border-border bg-card p-3"
            >
              <p className="whitespace-pre-wrap text-sm text-text">{a.body}</p>
              <p className="mt-1 text-xs text-muted">
                {a.author_name} · {formatDateTime(a.created_at)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <div className="mt-2 flex flex-col gap-2">
          <label htmlFor={bodyId} className="sr-only">
            Addendum
          </label>
          <textarea
            id={bodyId}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            className="block w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-text"
          />
          {add.isError && <Alert>{errorMessage(add.error)}</Alert>}
          <div className="flex gap-2">
            <Button
              busy={add.isPending}
              disabled={!body.trim()}
              onClick={() =>
                add.mutate(body, {
                  onSuccess: () => {
                    setBody('')
                    setAdding(false)
                  },
                })
              }
            >
              Save addendum
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
