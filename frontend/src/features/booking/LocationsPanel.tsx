/** Settings: locations and the rooms within them. */
import { useState } from 'react'
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import {
  useCreateLocation,
  useCreateRoom,
  useLocations,
  useRooms,
  useUpdateLocation,
  useUpdateRoom,
} from './api'
import type { FormEvent } from 'react'
import type { Location, Room } from './types'

export function LocationsPanel() {
  const canManage = useCan('booking.manage_settings')
  const locations = useLocations(true)
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  if (locations.isError) return <Alert>{errorMessage(locations.error)}</Alert>
  if (!locations.data)
    return <p className="py-6 text-sm text-muted">Loading locations…</p>

  return (
    <div className="flex flex-col gap-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Where the practice sees patients, and the rooms at each.
        </p>
        {canManage && !creating && (
          <Button variant="secondary" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden="true" />
            New location
          </Button>
        )}
      </div>
      {creating && (
        <CreateLocationForm onDone={() => setCreating(false)} />
      )}
      {locations.data.length === 0 ? (
        <p className="text-sm text-muted">No locations yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {locations.data.map((l) => (
            <LocationRow
              key={l.id}
              location={l}
              canManage={canManage}
              open={open === l.id}
              onToggle={() => setOpen(open === l.id ? null : l.id)}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function LocationRow({
  location,
  canManage,
  open,
  onToggle,
}: {
  location: Location
  canManage: boolean
  open: boolean
  onToggle: () => void
}) {
  const [editing, setEditing] = useState(false)
  const update = useUpdateLocation(location.id)

  return (
    <li
      className={`rounded-lg border border-border bg-card p-4 ${location.is_active ? '' : 'opacity-60'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggle}
          className="flex items-center gap-1.5 font-medium text-text"
        >
          {open ? (
            <ChevronDown className="size-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-4" aria-hidden="true" />
          )}
          {location.name}
          {!location.is_active && (
            <span className="rounded-full bg-raised px-2 py-0.5 text-sm font-normal text-muted">
              Inactive
            </span>
          )}
        </button>
        {canManage && (
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setEditing((e) => !e)}>
              Rename
            </Button>
            <Button
              variant="ghost"
              busy={update.isPending}
              onClick={() => update.mutate({ is_active: !location.is_active })}
            >
              {location.is_active ? 'Deactivate' : 'Reactivate'}
            </Button>
          </div>
        )}
      </div>
      {editing && (
        <div className="mt-3">
          <RenameForm
            value={location.name}
            pending={update.isPending}
            error={update.error}
            onCancel={() => setEditing(false)}
            onSubmit={(name) =>
              update.mutate({ name }, { onSuccess: () => setEditing(false) })
            }
          />
        </div>
      )}
      {open && (
        <div className="mt-3 border-t border-border pt-3">
          <Rooms locationId={location.id} canManage={canManage} />
        </div>
      )}
    </li>
  )
}

function Rooms({
  locationId,
  canManage,
}: {
  locationId: string
  canManage: boolean
}) {
  const rooms = useRooms(locationId, true)
  const [creating, setCreating] = useState(false)

  if (rooms.isError) return <Alert>{errorMessage(rooms.error)}</Alert>
  if (!rooms.data)
    return <p className="text-sm text-muted">Loading rooms…</p>

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-text">Rooms</p>
        {canManage && !creating && (
          <Button variant="ghost" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden="true" />
            New room
          </Button>
        )}
      </div>
      {creating && (
        <CreateRoomForm
          locationId={locationId}
          onDone={() => setCreating(false)}
        />
      )}
      {rooms.data.length === 0 ? (
        <p className="text-sm text-muted">No rooms at this location yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rooms.data.map((r) => (
            <RoomRow
              key={r.id}
              room={r}
              locationId={locationId}
              canManage={canManage}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function RoomRow({
  room,
  locationId,
  canManage,
}: {
  room: Room
  locationId: string
  canManage: boolean
}) {
  const [editing, setEditing] = useState(false)
  const update = useUpdateRoom(room.id, locationId)

  return (
    <li
      className={`flex flex-col gap-2 rounded-md bg-raised/60 px-3 py-2 ${room.is_active ? '' : 'opacity-60'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text">
          {room.name}
          {!room.is_active && (
            <span className="ml-2 rounded-full bg-raised px-2 py-0.5 text-sm text-muted">
              Inactive
            </span>
          )}
        </p>
        {canManage && (
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setEditing((e) => !e)}>
              Rename
            </Button>
            <Button
              variant="ghost"
              busy={update.isPending}
              onClick={() => update.mutate({ is_active: !room.is_active })}
            >
              {room.is_active ? 'Deactivate' : 'Reactivate'}
            </Button>
          </div>
        )}
      </div>
      {editing && (
        <RenameForm
          value={room.name}
          pending={update.isPending}
          error={update.error}
          onCancel={() => setEditing(false)}
          onSubmit={(name) =>
            update.mutate({ name }, { onSuccess: () => setEditing(false) })
          }
        />
      )}
    </li>
  )
}

function CreateLocationForm({ onDone }: { onDone: () => void }) {
  const create = useCreateLocation()
  return (
    <NameForm
      label="Location name"
      pending={create.isPending}
      error={create.error}
      onCancel={onDone}
      onSubmit={(name) => create.mutate(name, { onSuccess: () => onDone() })}
    />
  )
}

function CreateRoomForm({
  locationId,
  onDone,
}: {
  locationId: string
  onDone: () => void
}) {
  const create = useCreateRoom(locationId)
  return (
    <NameForm
      label="Room name"
      pending={create.isPending}
      error={create.error}
      onCancel={onDone}
      onSubmit={(name) => create.mutate(name, { onSuccess: () => onDone() })}
    />
  )
}

/** A single-field create form, for either a location or a room. */
function NameForm({
  label,
  pending,
  error,
  onCancel,
  onSubmit,
}: {
  label: string
  pending: boolean
  error: unknown
  onCancel: () => void
  onSubmit: (name: string) => void
}) {
  const [name, setName] = useState('')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    onSubmit(name.trim())
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
    >
      <TextField
        label={label}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={100}
        autoFocus
        required
      />
      {error ? <Alert>{errorMessage(error)}</Alert> : null}
      <div className="flex gap-3">
        <Button type="submit" busy={pending} disabled={!name.trim()}>
          Create
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function RenameForm({
  value,
  pending,
  error,
  onCancel,
  onSubmit,
}: {
  value: string
  pending: boolean
  error: unknown
  onCancel: () => void
  onSubmit: (name: string) => void
}) {
  const [name, setName] = useState(value)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    onSubmit(name.trim())
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <TextField
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={100}
        autoFocus
        required
      />
      <Button type="submit" busy={pending} disabled={!name.trim()}>
        Save
      </Button>
      <Button type="button" variant="secondary" onClick={onCancel}>
        Cancel
      </Button>
      {error ? <Alert>{errorMessage(error)}</Alert> : null}
    </form>
  )
}
