/**
 * Settings: appointment reminders. Which channels to send, and how long
 * before the appointment. Sending itself is a logging stub for now (see
 * the backend's `booking::reminders::provider`); this just configures when
 * a reminder is scheduled.
 */
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { FormEvent } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import {
  useCreateReminderSetting,
  useDeleteReminderSetting,
  useReminderSettings,
  useSetReminderSettingActive,
} from './api'
import type { ReminderChannel } from './types'

const CHANNEL_LABELS: Record<ReminderChannel, string> = {
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  email: 'Email',
}

function formatLeadTime(mins: number): string {
  if (mins % 1440 === 0) return `${mins / 1440} day${mins === 1440 ? '' : 's'} before`
  if (mins % 60 === 0) return `${mins / 60} hour${mins === 60 ? '' : 's'} before`
  return `${mins} minutes before`
}

export function ReminderSettingsPanel() {
  const canManage = useCan('booking.manage_settings')
  const settings = useReminderSettings()
  const [creating, setCreating] = useState(false)
  const del = useDeleteReminderSetting()

  if (settings.isError) return <Alert>{errorMessage(settings.error)}</Alert>
  if (!settings.data)
    return <p className="py-6 text-sm text-muted">Loading reminder settings…</p>

  return (
    <div className="flex flex-col gap-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          No reminder is sent for a cancelled appointment or a deceased patient.
        </p>
        {canManage && !creating && (
          <Button variant="secondary" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden="true" />
            New reminder
          </Button>
        )}
      </div>
      {creating && <CreateForm onDone={() => setCreating(false)} />}
      {settings.data.length === 0 ? (
        <p className="text-sm text-muted">No reminders configured yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {settings.data.map((s) => (
            <li
              key={s.id}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-4 ${s.is_active ? '' : 'opacity-60'}`}
            >
              <div>
                <p className="font-medium text-text">{CHANNEL_LABELS[s.channel]}</p>
                <p className="text-sm text-muted">{formatLeadTime(s.lead_minutes)}</p>
              </div>
              {canManage && (
                <div className="flex gap-2">
                  <ToggleActive id={s.id} isActive={s.is_active} />
                  <Button
                    variant="ghost"
                    aria-label={`Delete ${CHANNEL_LABELS[s.channel]} reminder`}
                    busy={del.isPending}
                    onClick={() => del.mutate(s.id)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ToggleActive({ id, isActive }: { id: string; isActive: boolean }) {
  const setActive = useSetReminderSettingActive(id)
  return (
    <Button
      variant="ghost"
      busy={setActive.isPending}
      onClick={() => setActive.mutate(!isActive)}
    >
      {isActive ? 'Deactivate' : 'Reactivate'}
    </Button>
  )
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const create = useCreateReminderSetting()
  const [channel, setChannel] = useState<ReminderChannel>('sms')
  const [leadMinutes, setLeadMinutes] = useState('1440')

  const minutesNum = Number(leadMinutes)
  const valid = Number.isInteger(minutesNum) && minutesNum >= 1 && minutesNum <= 10_080

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    create.mutate(
      { channel, lead_minutes: minutesNum },
      { onSuccess: () => onDone() },
    )
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex flex-wrap gap-3">
        <div>
          <label htmlFor="rs-channel" className="mb-1.5 block text-sm font-medium text-text">
            Channel
          </label>
          <select
            id="rs-channel"
            className="block min-h-11 rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong"
            value={channel}
            onChange={(e) => setChannel(e.target.value as ReminderChannel)}
          >
            {(Object.keys(CHANNEL_LABELS) as Array<ReminderChannel>).map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
        <TextField
          label="Minutes before the appointment"
          className="w-56"
          type="number"
          min={1}
          max={10_080}
          value={leadMinutes}
          onChange={(e) => setLeadMinutes(e.target.value)}
          required
        />
      </div>
      {create.isError && <Alert>{errorMessage(create.error)}</Alert>}
      <div className="flex gap-3">
        <Button type="submit" busy={create.isPending} disabled={!valid}>
          Create
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
