import { useId, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { AlertTriangle, Printer } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { useCodeSearch } from '#/features/billing/draft/api'
import type { CodeRef } from '#/features/billing/draft/model'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import { useDebouncedValue } from '#/lib/hooks/useDebouncedValue'
import {
  useAddPrescriptionItem,
  usePrescription,
  useRemovePrescriptionItem,
  useRepeatChronicMedicines,
} from './api'

export function PrescriptionsSection({ encounterId }: { encounterId: string }) {
  const canView = useCan('clinical_notes.view')
  const canPrescribe = useCan('prescriptions.prescribe')
  const prescription = usePrescription(encounterId)
  const removeItem = useRemovePrescriptionItem(encounterId)
  const repeatChronic = useRepeatChronicMedicines(encounterId)
  const [adding, setAdding] = useState(false)

  if (!canView) {
    return (
      <section aria-label="Prescription" className="rounded-lg border border-border bg-panel p-5">
        <h3 className="mb-2 text-sm font-semibold text-text">Prescription</h3>
        <p className="text-sm text-muted">
          You don't have access to the prescription in this practice.
        </p>
      </section>
    )
  }

  const items = prescription.data?.items ?? []

  return (
    <section aria-label="Prescription" className="rounded-lg border border-border bg-panel p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">Prescription</h3>
        <div className="flex items-center gap-2">
          {prescription.data && (
            <Link
              to="/consultations/$encounterId/prescription"
              params={{ encounterId }}
              className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-text"
            >
              <Printer className="size-3.5" aria-hidden="true" />
              Print
            </Link>
          )}
          {canPrescribe && (
            <Button
              variant="ghost"
              busy={repeatChronic.isPending}
              onClick={() => repeatChronic.mutate()}
              className="min-h-7 px-2 text-xs"
            >
              Repeat chronic medicines
            </Button>
          )}
          {canPrescribe && !adding && (
            <Button
              variant="ghost"
              onClick={() => setAdding(true)}
              className="min-h-7 px-2 text-xs"
            >
              Add
            </Button>
          )}
        </div>
      </div>

      {repeatChronic.isError && <Alert>{errorMessage(repeatChronic.error)}</Alert>}

      {!prescription.isSuccess ? (
        <p className="mt-2 text-sm text-muted">Loading…</p>
      ) : items.length === 0 && !adding ? (
        <p className="mt-2 text-sm text-muted">Nothing prescribed yet.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {items.map((it) => (
            <li
              key={it.id}
              className="rounded-lg border border-border bg-card px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-text">
                  {it.description}
                  {it.is_chronic && (
                    <span className="ml-1.5 rounded-full bg-raised px-1.5 py-0.5 text-xs text-muted">
                      Chronic
                    </span>
                  )}
                </span>
                {canPrescribe && (
                  <button
                    type="button"
                    onClick={() => removeItem.mutate(it.id)}
                    className="text-subtle hover:text-danger"
                    aria-label={`Remove ${it.description}`}
                  >
                    ×
                  </button>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {it.dose} · {it.frequency} · {it.duration} · qty {it.quantity}
                {it.repeats > 0 ? ` · ${it.repeats} repeats` : ''}
              </p>
              {it.allergy_warning && (
                <p className="mt-1 flex items-start gap-1.5 text-xs text-warning">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                  Matches a recorded allergy to {it.allergy_warning}.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <AddItemForm encounterId={encounterId} onDone={() => setAdding(false)} />
      )}
    </section>
  )
}

function AddItemForm({
  encounterId,
  onDone,
}: {
  encounterId: string
  onDone: () => void
}) {
  const add = useAddPrescriptionItem(encounterId)
  const [query, setQuery] = useState('')
  const [code, setCode] = useState('')
  const [description, setDescription] = useState('')
  const [dose, setDose] = useState('')
  const [frequency, setFrequency] = useState('')
  const [duration, setDuration] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [repeats, setRepeats] = useState('0')
  const [isChronic, setIsChronic] = useState(false)
  const q = useDebouncedValue(query.trim(), 250)
  const results = useCodeSearch<CodeRef>('nappi', q)
  const listId = useId()
  const matches = code ? [] : (results.data ?? [])
  const chronicId = useId()

  function pick(m: CodeRef) {
    setQuery(m.description)
    setCode(m.code)
    setDescription(m.description)
  }

  function submit() {
    const qty = Number(quantity)
    const reps = Number(repeats)
    if (!code || !dose.trim() || !frequency.trim() || !duration.trim()) return
    add.mutate(
      {
        nappi_code: code,
        dose,
        frequency,
        duration,
        quantity: qty,
        repeats: reps,
        is_chronic: isChronic,
      },
      { onSuccess: onDone },
    )
  }

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
      <div className="relative">
        <input
          autoFocus
          placeholder="Search NAPPI by code or words"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setCode('')
          }}
          aria-label="Search NAPPI products"
          aria-controls={listId}
          className="block min-h-9 w-full rounded-md border border-border bg-page px-2 text-sm text-text"
        />
        {matches.length > 0 && (
          <ul
            id={listId}
            aria-label="Matching NAPPI products"
            className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-border-strong bg-card"
          >
            {matches.map((m) => (
              <li key={m.code}>
                <button
                  type="button"
                  className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-sm text-text hover:bg-raised focus:bg-raised"
                  onClick={() => pick(m)}
                >
                  <span className="truncate">{m.description}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {description && <p className="text-xs text-muted">{description}</p>}

      <div className="flex flex-wrap items-end gap-2">
        <Labeled label="Dose">
          {(id) => (
            <input
              id={id}
              value={dose}
              onChange={(e) => setDose(e.target.value)}
              className="block min-h-9 w-28 rounded-md border border-border bg-page px-2 text-sm text-text"
            />
          )}
        </Labeled>
        <Labeled label="Frequency">
          {(id) => (
            <input
              id={id}
              value={frequency}
              onChange={(e) => setFrequency(e.target.value)}
              className="block min-h-9 w-24 rounded-md border border-border bg-page px-2 text-sm text-text"
            />
          )}
        </Labeled>
        <Labeled label="Duration">
          {(id) => (
            <input
              id={id}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="block min-h-9 w-24 rounded-md border border-border bg-page px-2 text-sm text-text"
            />
          )}
        </Labeled>
        <Labeled label="Quantity">
          {(id) => (
            <input
              id={id}
              type="number"
              min={1}
              max={1000}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="block min-h-9 w-20 rounded-md border border-border bg-page px-2 text-sm text-text"
            />
          )}
        </Labeled>
        <Labeled label="Repeats">
          {(id) => (
            <input
              id={id}
              type="number"
              min={0}
              max={5}
              value={repeats}
              onChange={(e) => setRepeats(e.target.value)}
              className="block min-h-9 w-20 rounded-md border border-border bg-page px-2 text-sm text-text"
            />
          )}
        </Labeled>
        <label htmlFor={chronicId} className="flex items-center gap-1.5 pb-2 text-sm text-text">
          <input
            id={chronicId}
            type="checkbox"
            checked={isChronic}
            onChange={(e) => setIsChronic(e.target.checked)}
          />
          Chronic
        </label>
      </div>

      {add.isError && <Alert>{errorMessage(add.error)}</Alert>}
      <div className="flex gap-2">
        <Button busy={add.isPending} onClick={submit} className="min-h-9 px-3 text-xs">
          Save
        </Button>
        <Button variant="ghost" onClick={onDone} className="min-h-9 px-3 text-xs">
          Cancel
        </Button>
      </div>
    </div>
  )
}

function Labeled({
  label,
  children,
}: {
  label: string
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-text">
        {label}
      </label>
      {children(id)}
    </div>
  )
}
