/**
 * Reviewing one duplicate group: pick which record survives, which of the
 * others actually merge into it (a name-and-DOB match can be a coincidence),
 * and the final details for the surviving record.
 */
import { useState } from 'react'
import { revalidateLogic, useStore } from '@tanstack/react-form'
import { z } from 'zod'

import { useAppForm } from '#/components/form/form'
import { Button } from '#/components/ui/Button'
import { Alert, Checkbox } from '#/components/ui/Field'
import { errorMessage } from '#/lib/api/errors'
import { usePerson } from '../api'
import { personToDraft, toPersonUpdate } from '../edit/model'
import { friendlyError } from '../errors'
import { formatDate, fullName } from '../format'
import { personSchema } from '../new-file/model'
import { PersonFields } from '../new-file/PersonFields'
import { useMergePeople } from './api'
import type {
  DuplicateCandidate,
  DuplicateGroup,
  PersonDetails,
} from '../types'

const mergeSchema = z.object({ person: personSchema })

/** The record with the most files is the one most worth keeping, by default. */
function defaultKeep(people: ReadonlyArray<DuplicateCandidate>): string {
  return [...people].sort((a, b) => b.files_count - a.files_count)[0]?.id ?? ''
}

export function MergeGroupPanel({
  group,
  onDone,
}: {
  group: DuplicateGroup
  onDone: (merged: boolean) => void
}) {
  const [keepId, setKeepId] = useState(() => defaultKeep(group.people))
  const [included, setIncluded] = useState(
    () => new Set(group.people.map((p) => p.id)),
  )

  const toggleIncluded = (id: string) => {
    setIncluded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const mergeIds = group.people
    .filter((p) => p.id !== keepId && included.has(p.id))
    .map((p) => p.id)

  return (
    <div className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold text-text">
          Which record survives?
        </legend>
        {group.people.map((p) => (
          <label
            key={p.id}
            className="flex items-start gap-3 rounded-lg border border-border bg-card p-3 text-sm"
          >
            <input
              type="radio"
              name={`keep-${group.people.map((x) => x.id).join('-')}`}
              className="mt-1 size-4 accent-[var(--color-accent)]"
              checked={keepId === p.id}
              onChange={() => setKeepId(p.id)}
            />
            <span className="flex-1">
              <span className="font-medium text-text">{fullName(p)}</span>
              <span className="block text-muted">
                {formatDate(p.date_of_birth)} · {p.id_number ?? 'no ID number'}{' '}
                · {p.files_count} file{p.files_count === 1 ? '' : 's'}
              </span>
            </span>
            {p.id !== keepId && (
              <Checkbox
                label="Merge this one in"
                checked={included.has(p.id)}
                onChange={() => toggleIncluded(p.id)}
              />
            )}
          </label>
        ))}
      </fieldset>

      <MergeFields
        key={keepId}
        keepId={keepId}
        mergeIds={mergeIds}
        onDone={onDone}
      />
    </div>
  )
}

function MergeFields({
  keepId,
  mergeIds,
  onDone,
}: {
  keepId: string
  mergeIds: Array<string>
  onDone: (merged: boolean) => void
}) {
  const keep = usePerson(keepId)
  if (keep.isError) return <Alert>{errorMessage(keep.error)}</Alert>
  if (!keep.data)
    return <p className="text-sm text-muted">Loading the record's details…</p>
  return (
    <MergeFieldsForm original={keep.data} mergeIds={mergeIds} onDone={onDone} />
  )
}

function MergeFieldsForm({
  original,
  mergeIds,
  onDone,
}: {
  original: PersonDetails
  mergeIds: Array<string>
  onDone: (merged: boolean) => void
}) {
  const merge = useMergePeople()
  const form = useAppForm({
    defaultValues: { person: personToDraft(original) },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: mergeSchema },
    onSubmit: async ({ value }) => {
      try {
        await merge.mutateAsync({
          keep_person_id: original.id,
          merge_person_ids: mergeIds,
          fields: toPersonUpdate(original, value.person),
        })
      } catch {
        return
      }
      onDone(true)
    },
  })
  const submitting = useStore(form.store, (s) => s.isSubmitting)

  if (mergeIds.length === 0) {
    return (
      <p className="text-sm text-muted">
        Choose at least one other record above to merge into this one.
      </p>
    )
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
      className="flex flex-col gap-5"
    >
      <p className="text-sm text-muted">
        Final details for the surviving record — pulled in from either record,
        your call. Every file, medical aid membership and payer link the
        others carry moves here; their own records stay, marked merged, so
        nothing is lost.
      </p>
      <PersonFields form={form} fields="person" contact address />
      {merge.error ? <Alert>{friendlyError(merge.error)}</Alert> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" busy={submitting}>
          Merge {mergeIds.length} record{mergeIds.length === 1 ? '' : 's'} into
          this one
        </Button>
        <Button variant="secondary" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
