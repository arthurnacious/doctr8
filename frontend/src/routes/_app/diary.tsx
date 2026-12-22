import { useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'

import { Button, IconButton } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { SegmentedControl } from '#/components/ui/SegmentedControl'
import { useProviders } from '#/features/billing/api'
import { providerName } from '#/features/billing/invoice'
import {
  useAppointments,
  useRemoveFromWaitingList,
  useRescheduleAppointment,
} from '#/features/booking/api'
import { AppointmentDetail } from '#/features/booking/diary/AppointmentDetail'
import { BookingDialog } from '#/features/booking/diary/BookingDialog'
import { DiaryGrid } from '#/features/booking/diary/DiaryGrid'
import { FrontDeskPanel } from '#/features/booking/diary/FrontDeskPanel'
import { WaitingListPanel } from '#/features/booking/diary/WaitingListPanel'
import {
  addDays,
  isoBounds,
  startOfWeek,
  toDateKey,
} from '#/features/booking/diary/grid'
import { errorMessage } from '#/lib/api/errors'
import { requirePermission } from '#/lib/auth/guards'
import { useCan, useSession } from '#/lib/auth/session'
import { navRule } from '#/lib/nav'
import { nextRowIndex } from '#/lib/hooks/rowNav'
import { useShortcut, useShortcutScreen } from '#/lib/shortcuts/useShortcut'
import type { DiaryColumn } from '#/features/booking/diary/DiaryGrid'
import type { Appointment, WaitingListEntry } from '#/features/booking/types'

interface DiarySearch {
  view?: 'day' | 'week'
  date?: string
  practitioner?: string
  patient?: string
  patientLabel?: string
}

export const Route = createFileRoute('/_app/diary')({
  validateSearch: (s: Record<string, unknown>): DiarySearch => ({
    view: s.view === 'week' ? 'week' : 'day',
    date: typeof s.date === 'string' ? s.date : undefined,
    practitioner: typeof s.practitioner === 'string' ? s.practitioner : undefined,
    patient: typeof s.patient === 'string' ? s.patient : undefined,
    patientLabel: typeof s.patientLabel === 'string' ? s.patientLabel : undefined,
  }),
  beforeLoad: () => requirePermission(navRule('/diary')),
  component: DiaryPage,
})

interface PendingSlot {
  column: DiaryColumn
  startsAt: string
  patientId?: string
  patientLabel?: string
  /** Set when this booking fills a waiting-list match: removed on success. */
  waitingListEntryId?: string
}

function DiaryPage() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const session = useSession()
  const powerModeOn = session.status === 'signed_in' && session.user.power_mode
  const canBook = useCan('appointments.book')
  const canManage = useCan('appointments.manage')

  const providers = useProviders()
  const practitioners = (providers.data ?? []).filter(
    (p) => p.kind === 'practice' && p.is_active,
  )

  const today = toDateKey(new Date())
  const dateKey = search.date ?? today
  const view = search.view ?? 'day'

  const [pendingSlot, setPendingSlot] = useState<PendingSlot | null>(null)
  const [bookingSlot, setBookingSlot] = useState<PendingSlot | null>(null)
  const [detail, setDetail] = useState<Appointment | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)

  const weekStart = startOfWeek(dateKey)
  const weekPractitionerId =
    search.practitioner || practitioners[0]?.id || ''

  const columns: Array<DiaryColumn> =
    view === 'day'
      ? practitioners.map((p) => ({
          key: p.id,
          label: providerName(p),
          practitionerId: p.id,
          locationId: null,
          dateKey,
        }))
      : Array.from({ length: 7 }, (_, i) => {
          const d = addDays(weekStart, i)
          return {
            key: d,
            label: new Date(`${d}T00:00:00`).toLocaleDateString('en-ZA', {
              weekday: 'short',
              day: '2-digit',
              month: 'short',
            }),
            practitionerId: weekPractitionerId,
            locationId: null,
            dateKey: d,
          }
        })

  const range = view === 'day' ? isoBounds(dateKey, 1) : isoBounds(weekStart, 7)
  const appointmentsQuery = useAppointments({
    from: range.from,
    to: range.to,
    practitioner_id: view === 'week' ? weekPractitionerId : undefined,
  })
  const appointments = appointmentsQuery.data ?? []
  const sorted = [...appointments].sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const reschedule = useRescheduleAppointment()
  const [rescheduleError, setRescheduleError] = useState<string | null>(null)
  const removeFromWaitingList = useRemoveFromWaitingList()

  function setDate(d: string) {
    void navigate({ search: (prev) => ({ ...prev, date: d }) })
  }

  function clearPatientIntent() {
    void navigate({
      search: (prev) => ({ ...prev, patient: undefined, patientLabel: undefined }),
    })
  }

  function openBooking(column: DiaryColumn, startsAt: string) {
    setPendingSlot({ column, startsAt })
    setBookingSlot({ column, startsAt })
  }

  function bookWaitingEntry(entry: WaitingListEntry, freed: Appointment) {
    setDetail(null)
    setBookingSlot({
      column: {
        key: entry.practitioner_id,
        label: '',
        practitionerId: entry.practitioner_id,
        locationId: freed.location_id,
        dateKey,
      },
      startsAt: freed.starts_at,
      patientId: entry.patient_id,
      patientLabel: `${entry.patient_last_name}, ${entry.patient_first_name}`,
      waitingListEntryId: entry.id,
    })
  }

  useShortcutScreen('diary')
  useShortcut(
    {
      id: 'diary.prev-day',
      keys: 'arrowleft',
      label: 'Previous day',
      group: 'Diary',
      scope: { screen: 'diary' },
      powerModeOnly: true,
    },
    () => setDate(addDays(dateKey, -1)),
  )
  useShortcut(
    {
      id: 'diary.next-day',
      keys: 'arrowright',
      label: 'Next day',
      group: 'Diary',
      scope: { screen: 'diary' },
      powerModeOnly: true,
    },
    () => setDate(addDays(dateKey, 1)),
  )
  useShortcut(
    {
      id: 'diary.today',
      keys: 't',
      label: 'Jump to today',
      group: 'Diary',
      scope: { screen: 'diary' },
      powerModeOnly: true,
    },
    () => setDate(today),
  )
  useShortcut(
    {
      id: 'diary.new-booking',
      keys: 'n',
      label: 'Book in the selected slot',
      group: 'Diary',
      scope: { screen: 'diary' },
      powerModeOnly: true,
      permission: 'appointments.book',
    },
    () => {
      if (pendingSlot) {
        setBookingSlot(pendingSlot)
        return
      }
      const column = columns.at(0)
      if (!column) return
      setBookingSlot({ column, startsAt: new Date().toISOString() })
    },
  )
  useShortcut(
    {
      id: 'diary.next-appointment',
      keys: 'j',
      label: 'Next appointment',
      group: 'Diary',
      scope: { screen: 'diary' },
      powerModeOnly: true,
    },
    () => {
      const current = focusedId ? sorted.findIndex((a) => a.id === focusedId) : -1
      const next = nextRowIndex('j', Math.max(current, 0), sorted.length, powerModeOn)
      if (next !== null) setFocusedId(sorted[next]?.id ?? null)
    },
  )
  useShortcut(
    {
      id: 'diary.prev-appointment',
      keys: 'k',
      label: 'Previous appointment',
      group: 'Diary',
      scope: { screen: 'diary' },
      powerModeOnly: true,
    },
    () => {
      const current = focusedId ? sorted.findIndex((a) => a.id === focusedId) : 0
      const next = nextRowIndex('k', Math.max(current, 0), sorted.length, powerModeOn)
      if (next !== null) setFocusedId(sorted[next]?.id ?? null)
    },
  )
  useShortcut(
    {
      id: 'diary.open-appointment',
      keys: 'enter',
      label: 'Open the selected appointment',
      group: 'Diary',
      scope: { screen: 'diary' },
      powerModeOnly: true,
    },
    () => {
      const a = sorted.find((x) => x.id === focusedId)
      if (a) setDetail(a)
    },
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-text">Diary</h1>
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl
            legend="View"
            name="diary-view"
            value={view}
            onChange={(v) => void navigate({ search: (prev) => ({ ...prev, view: v }) })}
            options={[
              { value: 'day', label: 'Day' },
              { value: 'week', label: 'Week' },
            ]}
          />
          {view === 'week' && (
            <select
              aria-label="Practitioner"
              className="block min-h-11 rounded-lg border border-border bg-card px-3 text-sm text-text"
              value={weekPractitionerId}
              onChange={(e) =>
                void navigate({
                  search: (prev) => ({ ...prev, practitioner: e.target.value }),
                })
              }
            >
              {practitioners.map((p) => (
                <option key={p.id} value={p.id}>
                  {providerName(p)}
                </option>
              ))}
            </select>
          )}
          <div className="flex items-center gap-1">
            <IconButton label="Previous" onClick={() => setDate(addDays(dateKey, -1))}>
              <ChevronLeft className="size-4" />
            </IconButton>
            <Button variant="secondary" onClick={() => setDate(today)}>
              Today
            </Button>
            <IconButton label="Next" onClick={() => setDate(addDays(dateKey, 1))}>
              <ChevronRight className="size-4" />
            </IconButton>
          </div>
          <span className="text-sm text-muted">
            {new Date(`${dateKey}T00:00:00`).toLocaleDateString('en-ZA', {
              weekday: 'long',
              day: '2-digit',
              month: 'long',
              year: 'numeric',
            })}
          </span>
        </div>
      </div>

      {search.patient && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
          <span className="text-sm text-text">
            Pick a slot to book {search.patientLabel ?? 'this patient'}
          </span>
          <Button variant="ghost" onClick={clearPatientIntent}>
            Cancel
          </Button>
        </div>
      )}

      {appointmentsQuery.isError && (
        <Alert>Couldn't load the diary. Try reloading the page.</Alert>
      )}
      {rescheduleError && <Alert>{rescheduleError}</Alert>}

      <div className="flex flex-col gap-4 lg:flex-row">
        <div className="min-w-0 flex-1">
          <DiaryGrid
            columns={columns}
            appointments={appointments}
            focusedId={focusedId}
            canEdit={canBook || canManage}
            onSlotClick={openBooking}
            onAppointmentClick={(a) => {
              setFocusedId(a.id)
              setDetail(a)
            }}
            onReschedule={(a, startsAt, endsAt) => {
              setRescheduleError(null)
              reschedule.mutate(
                { id: a.id, starts_at: startsAt, ends_at: endsAt },
                { onError: (err) => setRescheduleError(errorMessage(err)) },
              )
            }}
          />
        </div>
        <div className="flex w-full flex-col gap-4 lg:w-80 lg:shrink-0">
          {dateKey === today && view === 'day' && (
            <FrontDeskPanel appointments={appointments} />
          )}
          {(canBook || canManage) && <WaitingListPanel />}
        </div>
      </div>

      {bookingSlot && (
        <BookingDialog
          defaultPractitionerId={bookingSlot.column.practitionerId}
          defaultLocationId={bookingSlot.column.locationId ?? undefined}
          defaultStartsAt={bookingSlot.startsAt}
          initialPatientId={bookingSlot.patientId ?? search.patient}
          initialPatientLabel={bookingSlot.patientLabel ?? search.patientLabel}
          onClose={() => setBookingSlot(null)}
          onBooked={() => {
            if (bookingSlot.waitingListEntryId) {
              removeFromWaitingList.mutate(bookingSlot.waitingListEntryId)
            }
            setBookingSlot(null)
            if (search.patient) clearPatientIntent()
          }}
        />
      )}

      {detail && (
        <AppointmentDetail
          appointment={detail}
          onClose={() => setDetail(null)}
          onBookForWaitingEntry={bookWaitingEntry}
        />
      )}
    </div>
  )
}
