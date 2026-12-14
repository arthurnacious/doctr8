/**
 * Settings: practitioner working hours (a weekly pattern of shifts) and
 * exceptions for leave, half days, public holidays and extra sessions.
 */
import { useId, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { useProviders } from '#/features/billing/api'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import {
  useCreateException,
  useCreateWorkingHour,
  useDeleteException,
  useDeleteWorkingHour,
  useLocations,
  useWorkingHourExceptions,
  useWorkingHours,
} from './api'
import {
  EXCEPTION_KIND_HINTS,
  EXCEPTION_KIND_LABELS,
  WEEKDAY_LABELS,
  WEEKDAYS,
  exceptionNeedsHours,
  formatTime,
} from './format'
import type { FormEvent } from 'react'
import type { ExceptionKind, WorkingHour, WorkingHourException } from './types'

const selectClass =
  'block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong'

/** This month, as [from, to] ISO dates. */
function thisMonth(): [string, string] {
  const now = new Date()
  const from = new Date(now.getFullYear(), now.getMonth(), 1)
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  return [iso(from), iso(to)]
}

export function WorkingHoursPanel() {
  const canManage = useCan('booking.manage_settings')
  const providers = useProviders()
  const [providerId, setProviderId] = useState('')

  const practitioners = (providers.data ?? []).filter(
    (p) => p.kind === 'practice' && p.is_active,
  )

  if (providers.isError) return <Alert>{errorMessage(providers.error)}</Alert>
  if (!providers.data)
    return <p className="py-6 text-sm text-muted">Loading practitioners…</p>

  return (
    <div className="flex flex-col gap-5 py-2">
      <div className="max-w-sm">
        <label
          htmlFor="practitioner"
          className="mb-1.5 block text-sm font-medium text-text"
        >
          Practitioner
        </label>
        <select
          id="practitioner"
          value={providerId}
          onChange={(e) => setProviderId(e.target.value)}
          className={selectClass}
        >
          <option value="">Choose a practitioner…</option>
          {practitioners.map((p) => (
            <option key={p.id} value={p.id}>
              {[p.title, p.first_name, p.last_name].filter(Boolean).join(' ')}
            </option>
          ))}
        </select>
      </div>
      {practitioners.length === 0 && (
        <p className="text-sm text-muted">
          No active practitioners yet. Add one under Billing providers first.
        </p>
      )}
      {providerId && (
        <>
          <ScheduleSection providerId={providerId} canManage={canManage} />
          <ExceptionsSection providerId={providerId} canManage={canManage} />
        </>
      )}
    </div>
  )
}

function ScheduleSection({
  providerId,
  canManage,
}: {
  providerId: string
  canManage: boolean
}) {
  const hours = useWorkingHours(providerId)
  const locations = useLocations()
  const deleteHour = useDeleteWorkingHour(providerId)
  const [creating, setCreating] = useState(false)

  if (hours.isError) return <Alert>{errorMessage(hours.error)}</Alert>
  if (!hours.data || !locations.data)
    return <p className="text-sm text-muted">Loading working hours…</p>

  const byDay = new Map<number, Array<WorkingHour>>()
  for (const h of hours.data) {
    byDay.set(h.weekday, [...(byDay.get(h.weekday) ?? []), h])
  }
  const locationName = (id: string) =>
    locations.data.find((l) => l.id === id)?.name ?? '—'

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-text">Weekly schedule</h3>
        {canManage && !creating && locations.data.length > 0 && (
          <Button variant="secondary" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden="true" />
            Add a shift
          </Button>
        )}
      </div>
      {locations.data.length === 0 && (
        <p className="text-sm text-muted">
          Add a location before setting working hours.
        </p>
      )}
      {creating && (
        <ShiftForm
          providerId={providerId}
          locations={locations.data}
          onDone={() => setCreating(false)}
        />
      )}
      <ul className="flex flex-col gap-2">
        {WEEKDAYS.map((day) => {
          const shifts = byDay.get(day) ?? []
          if (shifts.length === 0) return null
          return (
            <li key={day} className="rounded-lg border border-border bg-card p-3">
              <p className="mb-1.5 text-sm font-medium text-text">
                {WEEKDAY_LABELS[day]}
              </p>
              <ul className="flex flex-col gap-1">
                {shifts.map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between text-sm text-muted"
                  >
                    <span>
                      {formatTime(s.starts_at)}–{formatTime(s.ends_at)} ·{' '}
                      {locationName(s.location_id)}
                    </span>
                    {canManage && (
                      <Button
                        variant="ghost"
                        busy={
                          deleteHour.isPending &&
                          deleteHour.variables === s.id
                        }
                        onClick={() => deleteHour.mutate(s.id)}
                      >
                        Remove
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
      {hours.data.length === 0 && (
        <p className="text-sm text-muted">No working hours set yet.</p>
      )}
      {deleteHour.isError && <Alert>{errorMessage(deleteHour.error)}</Alert>}
    </section>
  )
}

function ShiftForm({
  providerId,
  locations,
  onDone,
}: {
  providerId: string
  locations: ReadonlyArray<{ id: string; name: string }>
  onDone: () => void
}) {
  const create = useCreateWorkingHour(providerId)
  const id = useId()
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '')
  const [weekday, setWeekday] = useState('0')
  const [startsAt, setStartsAt] = useState('08:00')
  const [endsAt, setEndsAt] = useState('17:00')

  const valid = locationId.length > 0 && endsAt > startsAt

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    create.mutate(
      {
        location_id: locationId,
        weekday: Number(weekday),
        starts_at: `${startsAt}:00`,
        ends_at: `${endsAt}:00`,
      },
      { onSuccess: () => onDone() },
    )
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex flex-wrap gap-3">
        <div className="min-w-40 flex-1">
          <label
            htmlFor={`${id}-location`}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Location
          </label>
          <select
            id={`${id}-location`}
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className={selectClass}
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-32">
          <label
            htmlFor={`${id}-weekday`}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Day
          </label>
          <select
            id={`${id}-weekday`}
            value={weekday}
            onChange={(e) => setWeekday(e.target.value)}
            className={selectClass}
          >
            {WEEKDAYS.map((d) => (
              <option key={d} value={d}>
                {WEEKDAY_LABELS[d]}
              </option>
            ))}
          </select>
        </div>
        <TextField
          label="Starts"
          type="time"
          className="w-32"
          value={startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
          required
        />
        <TextField
          label="Ends"
          type="time"
          className="w-32"
          value={endsAt}
          onChange={(e) => setEndsAt(e.target.value)}
          error={
            endsAt && endsAt <= startsAt
              ? 'Must be after the start time'
              : undefined
          }
          required
        />
      </div>
      {create.isError && <Alert>{errorMessage(create.error)}</Alert>}
      <div className="flex gap-3">
        <Button type="submit" busy={create.isPending} disabled={!valid}>
          Add shift
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function ExceptionsSection({
  providerId,
  canManage,
}: {
  providerId: string
  canManage: boolean
}) {
  const [from, to] = useMemo(thisMonth, [])
  const locations = useLocations()
  const exceptions = useWorkingHourExceptions(from, to, providerId)
  const deleteException = useDeleteException()
  const [creating, setCreating] = useState(false)

  if (exceptions.isError) return <Alert>{errorMessage(exceptions.error)}</Alert>
  if (!exceptions.data || !locations.data)
    return <p className="text-sm text-muted">Loading exceptions…</p>

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-text">
          Exceptions this month
        </h3>
        {canManage && !creating && locations.data.length > 0 && (
          <Button variant="secondary" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden="true" />
            Add an exception
          </Button>
        )}
      </div>
      {creating && (
        <ExceptionForm
          providerId={providerId}
          locations={locations.data}
          onDone={() => setCreating(false)}
        />
      )}
      {exceptions.data.length === 0 ? (
        <p className="text-sm text-muted">No exceptions this month.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {exceptions.data.map((x) => (
            <ExceptionRow
              key={x.id}
              exception={x}
              locationName={
                locations.data.find((l) => l.id === x.location_id)?.name ?? '—'
              }
              canManage={canManage}
              deleting={
                deleteException.isPending &&
                deleteException.variables === x.id
              }
              onDelete={() => deleteException.mutate(x.id)}
            />
          ))}
        </ul>
      )}
      {deleteException.isError && (
        <Alert>{errorMessage(deleteException.error)}</Alert>
      )}
    </section>
  )
}

function ExceptionRow({
  exception,
  locationName,
  canManage,
  deleting,
  onDelete,
}: {
  exception: WorkingHourException
  locationName: string
  canManage: boolean
  deleting: boolean
  onDelete: () => void
}) {
  return (
    <li className="flex items-center justify-between rounded-lg border border-border bg-card p-3 text-sm">
      <div>
        <p className="text-text">
          {exception.date} · {EXCEPTION_KIND_LABELS[exception.kind]}
          {!exception.provider_id && ' · whole location'}
        </p>
        <p className="text-muted">
          {locationName}
          {exception.starts_at && exception.ends_at
            ? ` · ${formatTime(exception.starts_at)}–${formatTime(exception.ends_at)}`
            : ''}
          {exception.note ? ` · ${exception.note}` : ''}
        </p>
      </div>
      {canManage && (
        <Button variant="ghost" busy={deleting} onClick={onDelete}>
          Remove
        </Button>
      )}
    </li>
  )
}

function ExceptionForm({
  providerId,
  locations,
  onDone,
}: {
  providerId: string
  locations: ReadonlyArray<{ id: string; name: string }>
  onDone: () => void
}) {
  const id = useId()
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '')
  const create = useCreateException(locationId)
  const [scope, setScope] = useState<'practitioner' | 'location'>(
    'practitioner',
  )
  const [date, setDate] = useState('')
  const [kind, setKind] = useState<ExceptionKind>('leave')
  const [startsAt, setStartsAt] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const [note, setNote] = useState('')
  const needsHours = exceptionNeedsHours(kind)

  const valid =
    locationId.length > 0 &&
    date.length > 0 &&
    (!needsHours || (startsAt.length > 0 && endsAt.length > 0 && endsAt > startsAt))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    create.mutate(
      {
        provider_id: scope === 'practitioner' ? providerId : undefined,
        date,
        kind,
        starts_at: needsHours ? `${startsAt}:00` : undefined,
        ends_at: needsHours ? `${endsAt}:00` : undefined,
        note: note.trim() || undefined,
      },
      { onSuccess: () => onDone() },
    )
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex flex-wrap gap-3">
        <div className="min-w-40 flex-1">
          <label
            htmlFor={`${id}-location`}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Location
          </label>
          <select
            id={`${id}-location`}
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className={selectClass}
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <TextField
          label="Date"
          type="date"
          className="w-44"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        <div className="min-w-40">
          <label
            htmlFor={`${id}-kind`}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Kind
          </label>
          <select
            id={`${id}-kind`}
            value={kind}
            onChange={(e) => setKind(e.target.value as ExceptionKind)}
            className={selectClass}
          >
            {Object.entries(EXCEPTION_KIND_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-sm text-muted">{EXCEPTION_KIND_HINTS[kind]}</p>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-text">
          Applies to
        </legend>
        <div className="flex gap-4">
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="radio"
              checked={scope === 'practitioner'}
              onChange={() => setScope('practitioner')}
            />
            Just this practitioner
          </label>
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="radio"
              checked={scope === 'location'}
              onChange={() => setScope('location')}
            />
            The whole location (e.g. a public holiday)
          </label>
        </div>
      </fieldset>
      {needsHours && (
        <div className="flex flex-wrap gap-3">
          <TextField
            label="Starts"
            type="time"
            className="w-32"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            required
          />
          <TextField
            label="Ends"
            type="time"
            className="w-32"
            value={endsAt}
            onChange={(e) => setEndsAt(e.target.value)}
            error={
              endsAt && endsAt <= startsAt
                ? 'Must be after the start time'
                : undefined
            }
            required
          />
        </div>
      )}
      <TextField
        label="Note (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
      />
      {create.isError && <Alert>{errorMessage(create.error)}</Alert>}
      <div className="flex gap-3">
        <Button type="submit" busy={create.isPending} disabled={!valid}>
          Add exception
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
