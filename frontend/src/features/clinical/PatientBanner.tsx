import { useId, useState } from 'react'
import { AlertTriangle } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { usePatientFile, usePerson } from '#/features/patients/api'
import { SEX_LABELS } from '#/features/patients/format'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import {
  useAddAllergy,
  useAddChronicCondition,
  useAllergies,
  useChronicConditions,
  useUpdateAllergy,
  useUpdateChronicCondition,
} from './api'
import { formatOnset, SEVERITY_CLASS, SEVERITY_LABELS } from './format'
import type { Severity } from './types'

const selectClass =
  'block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong'

function age(dateOfBirth: string | null): number | null {
  if (!dateOfBirth) return null
  const dob = new Date(`${dateOfBirth}T00:00:00Z`)
  if (Number.isNaN(dob.getTime())) return null
  const now = new Date()
  let years = now.getUTCFullYear() - dob.getUTCFullYear()
  const beforeBirthdayThisYear =
    now.getUTCMonth() < dob.getUTCMonth() ||
    (now.getUTCMonth() === dob.getUTCMonth() &&
      now.getUTCDate() < dob.getUTCDate())
  if (beforeBirthdayThisYear) years -= 1
  return years
}

export function PatientBanner({
  personId,
  accountId,
  dependantCode,
}: {
  personId: string
  accountId: string
  dependantCode: string
}) {
  const person = usePerson(personId)
  const file = usePatientFile(accountId)
  const allergies = useAllergies(personId)
  const conditions = useChronicConditions(personId)

  const name = person.data
    ? `${person.data.first_name} ${person.data.last_name}`
    : '…'
  const years = person.data ? age(person.data.date_of_birth) : null
  const sex = person.data?.sex ? SEX_LABELS[person.data.sex] : null
  const medicalAid = file.data?.medical_aid
    ? `${file.data.medical_aid.scheme_name} · ${file.data.medical_aid.plan_name}`
    : 'Private'

  return (
    <section
      aria-label="Patient summary"
      className="on-navy flex flex-col gap-4 rounded-2xl bg-navy p-5"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold text-text">{name}</h2>
        <p className="text-sm text-muted">
          {[
            years !== null ? `${years}y` : null,
            sex,
            `dependant ${dependantCode}`,
            file.data ? `file ${file.data.account_no}` : null,
            medicalAid,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>

      <AllergiesList personId={personId} allergies={allergies.data} />
      <ConditionsList personId={personId} conditions={conditions.data} />
    </section>
  )
}

function AllergiesList({
  personId,
  allergies,
}: {
  personId: string
  allergies: ReturnType<typeof useAllergies>['data']
}) {
  const canWrite = useCan('clinical_notes.write')
  const [adding, setAdding] = useState(false)
  const update = useUpdateAllergy(personId)

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">Allergies</h3>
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
      {!allergies ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : allergies.length === 0 && !adding ? (
        <p className="text-sm text-muted">None recorded.</p>
      ) : (
        <ul className="mt-1.5 flex flex-wrap gap-2">
          {allergies.map((a) => (
            <li
              key={a.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-warn bg-warn/15 px-2.5 py-1 text-xs"
            >
              {a.severity === 'severe' && (
                <AlertTriangle
                  aria-hidden="true"
                  className="size-3 text-warn-text"
                />
              )}
              <span className="font-medium text-warn-text">{a.substance}</span>
              <span className={SEVERITY_CLASS[a.severity]}>
                {SEVERITY_LABELS[a.severity]}
              </span>
              {a.onset_date && (
                <span className="text-subtle">
                  since {formatOnset(a.onset_date)}
                </span>
              )}
              {canWrite && (
                <button
                  type="button"
                  onClick={() => update.mutate({ id: a.id, is_active: false })}
                  className="text-subtle hover:text-danger"
                  aria-label={`Remove ${a.substance} allergy`}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <AddAllergyForm personId={personId} onDone={() => setAdding(false)} />
      )}
    </div>
  )
}

function AddAllergyForm({
  personId,
  onDone,
}: {
  personId: string
  onDone: () => void
}) {
  const add = useAddAllergy(personId)
  const [substance, setSubstance] = useState('')
  const [severity, setSeverity] = useState<Severity>('mild')
  const [onsetDate, setOnsetDate] = useState('')
  const substanceId = useId()
  const severityId = useId()

  function submit() {
    if (!substance.trim()) return
    add.mutate(
      { substance, severity, onset_date: onsetDate || null },
      { onSuccess: onDone },
    )
  }

  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-card p-3">
      <div>
        <label
          htmlFor={substanceId}
          className="mb-1 block text-xs font-medium text-text"
        >
          Substance
        </label>
        <input
          id={substanceId}
          value={substance}
          onChange={(e) => setSubstance(e.target.value)}
          className="block min-h-9 w-40 rounded-md border border-border bg-page px-2 text-sm text-text"
        />
      </div>
      <div>
        <label
          htmlFor={severityId}
          className="mb-1 block text-xs font-medium text-text"
        >
          Severity
        </label>
        <select
          id={severityId}
          value={severity}
          onChange={(e) => setSeverity(e.target.value as Severity)}
          className="block min-h-9 rounded-md border border-border bg-page px-2 text-sm text-text"
        >
          <option value="mild">Mild</option>
          <option value="moderate">Moderate</option>
          <option value="severe">Severe</option>
        </select>
      </div>
      <input
        type="date"
        aria-label="Onset date"
        value={onsetDate}
        onChange={(e) => setOnsetDate(e.target.value)}
        className="block min-h-9 rounded-md border border-border bg-page px-2 text-sm text-text"
      />
      {add.isError && <Alert>{errorMessage(add.error)}</Alert>}
      <Button
        busy={add.isPending}
        onClick={submit}
        className="min-h-9 px-3 text-xs"
      >
        Save
      </Button>
      <Button variant="ghost" onClick={onDone} className="min-h-9 px-3 text-xs">
        Cancel
      </Button>
    </div>
  )
}

function ConditionsList({
  personId,
  conditions,
}: {
  personId: string
  conditions: ReturnType<typeof useChronicConditions>['data']
}) {
  const canWrite = useCan('clinical_notes.write')
  const [adding, setAdding] = useState(false)
  const update = useUpdateChronicCondition(personId)

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">Chronic conditions</h3>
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
      {!conditions ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : conditions.length === 0 && !adding ? (
        <p className="text-sm text-muted">None recorded.</p>
      ) : (
        <ul className="mt-1.5 flex flex-wrap gap-2">
          {conditions.map((c) => (
            <li
              key={c.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs"
            >
              <span className="text-text">{c.condition}</span>
              {c.severity && (
                <span className={SEVERITY_CLASS[c.severity]}>
                  {SEVERITY_LABELS[c.severity]}
                </span>
              )}
              {c.onset_date && (
                <span className="text-subtle">
                  since {formatOnset(c.onset_date)}
                </span>
              )}
              {canWrite && (
                <button
                  type="button"
                  onClick={() => update.mutate({ id: c.id, is_active: false })}
                  className="text-subtle hover:text-danger"
                  aria-label={`Remove ${c.condition}`}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <AddConditionForm personId={personId} onDone={() => setAdding(false)} />
      )}
    </div>
  )
}

function AddConditionForm({
  personId,
  onDone,
}: {
  personId: string
  onDone: () => void
}) {
  const add = useAddChronicCondition(personId)
  const [condition, setCondition] = useState('')
  const [severity, setSeverity] = useState<Severity | ''>('')
  const [onsetDate, setOnsetDate] = useState('')
  const conditionId = useId()

  function submit() {
    if (!condition.trim()) return
    add.mutate(
      { condition, severity: severity || null, onset_date: onsetDate || null },
      { onSuccess: onDone },
    )
  }

  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-card p-3">
      <div>
        <label
          htmlFor={conditionId}
          className="mb-1 block text-xs font-medium text-text"
        >
          Condition
        </label>
        <input
          id={conditionId}
          value={condition}
          onChange={(e) => setCondition(e.target.value)}
          className="block min-h-9 w-40 rounded-md border border-border bg-page px-2 text-sm text-text"
        />
      </div>
      <select
        aria-label="Severity"
        value={severity}
        onChange={(e) => setSeverity(e.target.value as Severity | '')}
        className={`${selectClass} min-h-9 w-auto`}
      >
        <option value="">No severity</option>
        <option value="mild">Mild</option>
        <option value="moderate">Moderate</option>
        <option value="severe">Severe</option>
      </select>
      <input
        type="date"
        aria-label="Onset date"
        value={onsetDate}
        onChange={(e) => setOnsetDate(e.target.value)}
        className="block min-h-9 rounded-md border border-border bg-page px-2 text-sm text-text"
      />
      {add.isError && <Alert>{errorMessage(add.error)}</Alert>}
      <Button
        busy={add.isPending}
        onClick={submit}
        className="min-h-9 px-3 text-xs"
      >
        Save
      </Button>
      <Button variant="ghost" onClick={onDone} className="min-h-9 px-3 text-xs">
        Cancel
      </Button>
    </div>
  )
}
