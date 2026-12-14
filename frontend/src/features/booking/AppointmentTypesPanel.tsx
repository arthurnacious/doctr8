/**
 * Settings: appointment types. Name, default duration, a colour for the
 * diary, and an ordered list of tariff codes to pre-fill a new invoice.
 */
import { useId, useState } from 'react'
import { Plus, X } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import {
  useAppointmentTypes,
  useCreateAppointmentType,
  useTariffSearch,
  useUpdateAppointmentType,
} from './api'
import type { FormEvent } from 'react'
import type { AppointmentType } from './types'

/** A selected tariff code; `code` is null for one restored on edit, before
 * it has been looked up again by a search. */
interface PickedTariff {
  id: string
  code: string | null
}

export function AppointmentTypesPanel() {
  const canManage = useCan('booking.manage_settings')
  const types = useAppointmentTypes(true)
  const [creating, setCreating] = useState(false)

  if (types.isError) return <Alert>{errorMessage(types.error)}</Alert>
  if (!types.data)
    return <p className="py-6 text-sm text-muted">Loading appointment types…</p>

  return (
    <div className="flex flex-col gap-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Used on the diary and to pre-fill tariff codes on a new invoice.
        </p>
        {canManage && !creating && (
          <Button variant="secondary" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden="true" />
            New appointment type
          </Button>
        )}
      </div>
      {creating && <CreateForm onDone={() => setCreating(false)} />}
      {types.data.length === 0 ? (
        <p className="text-sm text-muted">No appointment types yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {types.data.map((t) => (
            <TypeRow key={t.id} type={t} canManage={canManage} />
          ))}
        </ul>
      )}
    </div>
  )
}

function TypeRow({
  type,
  canManage,
}: {
  type: AppointmentType
  canManage: boolean
}) {
  const [editing, setEditing] = useState(false)
  const update = useUpdateAppointmentType(type.id)

  if (editing) {
    return <EditForm type={type} onDone={() => setEditing(false)} />
  }

  return (
    <li
      className={`rounded-lg border border-border bg-card p-4 ${type.is_active ? '' : 'opacity-60'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="size-4 shrink-0 rounded-full border border-border-strong"
            style={{ backgroundColor: type.color }}
          />
          <p className="font-medium text-text">{type.name}</p>
          {!type.is_active && (
            <span className="rounded-full bg-raised px-2 py-0.5 text-sm text-muted">
              Inactive
            </span>
          )}
        </div>
        {canManage && (
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button
              variant="ghost"
              busy={update.isPending}
              onClick={() =>
                update.mutate({ is_active: !type.is_active })
              }
            >
              {type.is_active ? 'Deactivate' : 'Reactivate'}
            </Button>
          </div>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">
        {type.default_duration_mins} minutes
        {type.tariff_code_ids.length > 0 &&
          ` · ${type.tariff_code_ids.length} default tariff code${type.tariff_code_ids.length === 1 ? '' : 's'}`}
      </p>
      {update.isError && (
        <Alert>
          <span className="mt-2 block">{errorMessage(update.error)}</span>
        </Alert>
      )}
    </li>
  )
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const create = useCreateAppointmentType()
  return (
    <TypeForm
      submitLabel="Create"
      pending={create.isPending}
      error={create.error}
      onCancel={onDone}
      onSubmit={(values) =>
        create.mutate(values, { onSuccess: () => onDone() })
      }
    />
  )
}

function EditForm({
  type,
  onDone,
}: {
  type: AppointmentType
  onDone: () => void
}) {
  const update = useUpdateAppointmentType(type.id)
  return (
    <TypeForm
      initial={type}
      submitLabel="Save"
      pending={update.isPending}
      error={update.error}
      onCancel={onDone}
      onSubmit={(values) =>
        update.mutate(values, { onSuccess: () => onDone() })
      }
    />
  )
}

function TypeForm({
  initial,
  submitLabel,
  pending,
  error,
  onCancel,
  onSubmit,
}: {
  initial?: AppointmentType
  submitLabel: string
  pending: boolean
  error: unknown
  onCancel: () => void
  onSubmit: (values: {
    name: string
    default_duration_mins: number
    color: string
    tariff_code_ids: Array<string>
  }) => void
}) {
  const id = useId()
  const [name, setName] = useState(initial?.name ?? '')
  const [duration, setDuration] = useState(
    String(initial?.default_duration_mins ?? 30),
  )
  const [color, setColor] = useState(initial?.color ?? '#3b82f6')
  const [tariffs, setTariffs] = useState<Array<PickedTariff>>(
    () => initial?.tariff_code_ids.map((tid) => ({ id: tid, code: null })) ?? [],
  )

  const durationNum = Number(duration)
  const valid =
    name.trim().length > 0 &&
    Number.isInteger(durationNum) &&
    durationNum >= 1 &&
    durationNum <= 480

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    onSubmit({
      name: name.trim(),
      default_duration_mins: durationNum,
      color,
      tariff_code_ids: tariffs.map((t) => t.id),
    })
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex flex-wrap gap-3">
        <TextField
          label="Name"
          className="min-w-48 flex-1"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={100}
          required
        />
        <TextField
          label="Duration (minutes)"
          className="w-40"
          type="number"
          min={1}
          max={480}
          value={duration}
          onChange={(e) => setDuration(e.target.value)}
          required
        />
        <div>
          <label
            htmlFor={`${id}-color`}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Colour
          </label>
          <input
            id={`${id}-color`}
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="block size-11 cursor-pointer rounded-lg border border-border bg-card"
          />
        </div>
      </div>
      <TariffPicker selected={tariffs} onChange={setTariffs} />
      {error ? <Alert>{errorMessage(error)}</Alert> : null}
      <div className="flex gap-3">
        <Button type="submit" busy={pending} disabled={!valid}>
          {submitLabel}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function TariffPicker({
  selected,
  onChange,
}: {
  selected: Array<PickedTariff>
  onChange: (next: Array<PickedTariff>) => void
}) {
  const [q, setQ] = useState('')
  const results = useTariffSearch(q)
  const options = (results.data ?? []).filter(
    (r) => !selected.some((s) => s.id === r.id),
  )

  return (
    <div>
      <TextField
        label="Default tariff codes (optional)"
        hint="Pre-fills a new invoice for this appointment type."
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search by code or description…"
      />
      {q.trim().length >= 2 && options.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 rounded-lg border border-border bg-card p-1">
          {options.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                onClick={() => {
                  onChange([...selected, { id: o.id, code: o.code }])
                  setQ('')
                }}
                className="block w-full rounded-md px-3 py-2 text-left text-sm text-text hover:bg-raised"
              >
                <span className="font-medium">{o.code}</span> — {o.description}
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {selected.map((t) => (
            <li
              key={t.id}
              className="flex items-center gap-1.5 rounded-full bg-raised px-3 py-1 text-sm text-text"
            >
              {t.code ?? 'Existing code'}
              <button
                type="button"
                aria-label={`Remove ${t.code}`}
                onClick={() => onChange(selected.filter((s) => s.id !== t.id))}
                className="text-muted hover:text-text"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
