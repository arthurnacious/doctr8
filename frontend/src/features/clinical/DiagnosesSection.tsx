import { useId, useState } from 'react'
import { AlertTriangle, Star } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { useCodeSearch } from '#/features/billing/draft/api'
import type { Icd10Ref } from '#/features/billing/draft/model'
import { usePerson } from '#/features/patients/api'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import { useDebouncedValue } from '#/lib/hooks/useDebouncedValue'
import {
  useAddDiagnosis,
  useDiagnoses,
  useRemoveDiagnosis,
  useSetPrimaryDiagnosis,
} from './api'
import { diagnosisWarnings } from './format'

const today = () => new Date().toISOString().slice(0, 10)

export function DiagnosesSection({
  encounterId,
  personId,
}: {
  encounterId: string
  personId: string
}) {
  const canView = useCan('clinical_notes.view')
  const canWrite = useCan('clinical_notes.write')
  const diagnoses = useDiagnoses(encounterId)
  const person = usePerson(personId)
  const remove = useRemoveDiagnosis(encounterId)
  const setPrimary = useSetPrimaryDiagnosis(encounterId)
  const [adding, setAdding] = useState(false)

  if (!canView) {
    return (
      <section aria-label="Diagnoses" className="rounded-lg border border-border bg-panel p-5">
        <h3 className="mb-2 text-sm font-semibold text-text">Diagnoses</h3>
        <p className="text-sm text-muted">
          You don't have access to diagnoses in this practice.
        </p>
      </section>
    )
  }

  const patient = person.data
    ? { sex: person.data.sex, date_of_birth: person.data.date_of_birth }
    : undefined
  const list = diagnoses.data ?? []

  return (
    <section aria-label="Diagnoses" className="rounded-lg border border-border bg-panel p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">Diagnoses</h3>
        {canWrite && !adding && (
          <Button
            variant="ghost"
            onClick={() => setAdding(true)}
            className="min-h-7 px-2 text-xs"
          >
            Add
          </Button>
        )}
      </div>

      {!diagnoses.data ? (
        <p className="mt-2 text-sm text-muted">Loading…</p>
      ) : list.length === 0 && !adding ? (
        <p className="mt-2 text-sm text-muted">None recorded.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {list.map((d) => {
            const warnings = diagnosisWarnings(d, patient, today())
            return (
              <li
                key={d.id}
                className="rounded-lg border border-border bg-card px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {d.is_primary && (
                      <Star
                        aria-label="Primary diagnosis"
                        className="size-3.5 fill-warning text-warning"
                      />
                    )}
                    <span className="text-sm text-text">
                      {d.icd10_code} — {d.description}
                    </span>
                    {d.is_pmb && (
                      <span className="rounded-full bg-raised px-1.5 py-0.5 text-xs text-muted">
                        PMB
                      </span>
                    )}
                  </div>
                  {canWrite && (
                    <div className="flex items-center gap-2">
                      {!d.is_primary && (
                        <button
                          type="button"
                          onClick={() => setPrimary.mutate(d.id)}
                          className="text-xs text-muted hover:text-text"
                        >
                          Make primary
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => remove.mutate(d.id)}
                        className="text-subtle hover:text-danger"
                        aria-label={`Remove ${d.icd10_code}`}
                      >
                        ×
                      </button>
                    </div>
                  )}
                </div>
                {warnings.length > 0 && (
                  <ul className="mt-1.5 flex flex-col gap-0.5">
                    {warnings.map((w) => (
                      <li
                        key={w}
                        className="flex items-start gap-1.5 text-xs text-warning"
                      >
                        <AlertTriangle
                          aria-hidden="true"
                          className="mt-0.5 size-3 shrink-0"
                        />
                        {w}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {adding && (
        <AddDiagnosisForm
          encounterId={encounterId}
          onDone={() => setAdding(false)}
        />
      )}
    </section>
  )
}

function AddDiagnosisForm({
  encounterId,
  onDone,
}: {
  encounterId: string
  onDone: () => void
}) {
  const add = useAddDiagnosis(encounterId)
  const [query, setQuery] = useState('')
  const q = useDebouncedValue(query.trim(), 250)
  const results = useCodeSearch<Icd10Ref>('icd10', q)
  const listId = useId()
  const matches = results.data ?? []

  function pick(code: string) {
    setQuery('')
    add.mutate({ icd10_code: code })
  }

  return (
    <div className="relative mt-2">
      <input
        autoFocus
        placeholder="Search ICD-10 by code or words"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search ICD-10 codes"
        aria-controls={listId}
        className="block min-h-9 w-full rounded-md border border-border bg-page px-2 text-sm text-text"
      />
      {add.isError && <Alert>{errorMessage(add.error)}</Alert>}
      <div className="mt-1.5 flex justify-end">
        <Button variant="ghost" onClick={onDone} className="min-h-7 px-2 text-xs">
          Done
        </Button>
      </div>
      {matches.length > 0 && (
        <ul
          id={listId}
          aria-label="Matching ICD-10 codes"
          className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-border-strong bg-card"
        >
          {matches.map((m) => (
            <li key={m.code}>
              <button
                type="button"
                className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-sm text-text hover:bg-raised focus:bg-raised"
                onClick={() => pick(m.code)}
              >
                <span className="font-medium">{m.code}</span>
                <span className="truncate text-muted">{m.description}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
