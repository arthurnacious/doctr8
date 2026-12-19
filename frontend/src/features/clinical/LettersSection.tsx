import { useId, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Printer } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import { useCreateLetter, useEncounterLetters, useLetterTemplates } from './api'
import { LETTER_KIND_LABELS, formatLetterDate } from './format'
import type { LetterKind } from './types'

const today = () => new Date().toISOString().slice(0, 10)

export function LettersSection({
  encounterId,
  personId,
}: {
  encounterId: string
  personId: string
}) {
  const canView = useCan('clinical_notes.view')
  const canWrite = useCan('clinical_notes.write')
  const letters = useEncounterLetters(encounterId)
  const [generating, setGenerating] = useState(false)

  if (!canView) {
    return (
      <section aria-label="Letters" className="rounded-lg border border-border bg-panel p-5">
        <h3 className="mb-2 text-sm font-semibold text-text">Letters</h3>
        <p className="text-sm text-muted">
          You don't have access to letters in this practice.
        </p>
      </section>
    )
  }

  const list = letters.data ?? []

  return (
    <section aria-label="Letters" className="rounded-lg border border-border bg-panel p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">Letters</h3>
        {canWrite && !generating && (
          <Button
            variant="ghost"
            onClick={() => setGenerating(true)}
            className="min-h-7 px-2 text-xs"
          >
            Generate letter
          </Button>
        )}
      </div>

      {!letters.data ? (
        <p className="mt-2 text-sm text-muted">Loading…</p>
      ) : list.length === 0 && !generating ? (
        <p className="mt-2 text-sm text-muted">None generated for this visit yet.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {list.map((l) => (
            <li
              key={l.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
            >
              <div>
                <span className="text-sm text-text">{LETTER_KIND_LABELS[l.kind]}</span>
                {l.kind === 'sick_note' && l.sick_from && l.sick_to && (
                  <span className="ml-1.5 text-xs text-muted">
                    {formatLetterDate(l.sick_from)} – {formatLetterDate(l.sick_to)}
                  </span>
                )}
              </div>
              <Link
                to="/consultations/$encounterId/letters/$letterId"
                params={{ encounterId, letterId: l.id }}
                className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-text"
              >
                <Printer className="size-3.5" aria-hidden="true" />
                Print
              </Link>
            </li>
          ))}
        </ul>
      )}

      {generating && (
        <GenerateLetterForm
          encounterId={encounterId}
          personId={personId}
          onDone={() => setGenerating(false)}
        />
      )}
    </section>
  )
}

function GenerateLetterForm({
  encounterId,
  personId,
  onDone,
}: {
  encounterId: string
  personId: string
  onDone: () => void
}) {
  const create = useCreateLetter(encounterId, personId)
  const [kind, setKind] = useState<LetterKind>('referral')
  const [templateId, setTemplateId] = useState('')
  const [body, setBody] = useState('')
  const [sickFrom, setSickFrom] = useState(today())
  const [sickTo, setSickTo] = useState(today())
  const templates = useLetterTemplates(kind)
  const kindId = useId()
  const templateFieldId = useId()
  const bodyId = useId()
  const fromId = useId()
  const toId = useId()

  function changeKind(k: LetterKind) {
    setKind(k)
    setTemplateId('')
    setBody('')
  }

  function pickTemplate(id: string) {
    setTemplateId(id)
    const picked = templates.data?.find((t) => t.id === id)
    if (picked) setBody(picked.body)
  }

  function submit() {
    if (!body.trim()) return
    create.mutate(
      {
        kind,
        template_id: templateId || null,
        body,
        sick_from: kind === 'sick_note' ? sickFrom : null,
        sick_to: kind === 'sick_note' ? sickTo : null,
      },
      { onSuccess: onDone },
    )
  }

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
      <div className="flex flex-wrap gap-3">
        <div>
          <label htmlFor={kindId} className="mb-1 block text-xs font-medium text-text">
            Kind
          </label>
          <select
            id={kindId}
            value={kind}
            onChange={(e) => changeKind(e.target.value as LetterKind)}
            className="block min-h-9 rounded-md border border-border bg-page px-2 text-sm text-text"
          >
            <option value="referral">Referral letter</option>
            <option value="sick_note">Sick note</option>
          </select>
        </div>
        <div>
          <label htmlFor={templateFieldId} className="mb-1 block text-xs font-medium text-text">
            Template
          </label>
          <select
            id={templateFieldId}
            value={templateId}
            onChange={(e) => pickTemplate(e.target.value)}
            className="block min-h-9 min-w-48 rounded-md border border-border bg-page px-2 text-sm text-text"
          >
            <option value="">Write from scratch</option>
            {(templates.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        {kind === 'sick_note' && (
          <>
            <div>
              <label htmlFor={fromId} className="mb-1 block text-xs font-medium text-text">
                First day off
              </label>
              <input
                id={fromId}
                type="date"
                value={sickFrom}
                onChange={(e) => setSickFrom(e.target.value)}
                className="block min-h-9 rounded-md border border-border bg-page px-2 text-sm text-text"
              />
            </div>
            <div>
              <label htmlFor={toId} className="mb-1 block text-xs font-medium text-text">
                Last day off
              </label>
              <input
                id={toId}
                type="date"
                value={sickTo}
                onChange={(e) => setSickTo(e.target.value)}
                className="block min-h-9 rounded-md border border-border bg-page px-2 text-sm text-text"
              />
            </div>
          </>
        )}
      </div>

      <label htmlFor={bodyId} className="mb-1 block text-xs font-medium text-text">
        Letter text
      </label>
      <textarea
        id={bodyId}
        rows={6}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        className="block w-full rounded-md border border-border bg-page p-2 text-sm text-text"
      />

      {create.isError && <Alert>{errorMessage(create.error)}</Alert>}
      <div className="flex gap-2">
        <Button
          busy={create.isPending}
          disabled={!body.trim()}
          onClick={submit}
          className="min-h-9 px-3 text-xs"
        >
          Generate
        </Button>
        <Button variant="ghost" onClick={onDone} className="min-h-9 px-3 text-xs">
          Cancel
        </Button>
      </div>
    </div>
  )
}
