/**
 * The shared grid behind both the day view (one column per practitioner)
 * and the week view (one column per day, for one practitioner): a fixed
 * 07:00–19:00 time column, clickable empty cells to book, and appointment
 * blocks that can be dragged to move or resized from the bottom edge.
 */
import { useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'

import { STATUS_LABELS, formatClock } from '../format'
import { StatusBadge } from '../StatusIcon'
import {
  DAY_END_MIN,
  DAY_START_MIN,
  ROW_MINUTES,
  appointmentLayout,
  gridHeight,
  gridRows,
  isoPlusMinutes,
  minutesToPx,
  pxToMinutes,
  snap,
  yToIso,
} from './grid'
import type { Appointment } from '../types'

export interface DiaryColumn {
  key: string
  label: string
  practitionerId: string
  locationId: string | null
  dateKey: string
}

export function DiaryGrid({
  columns,
  appointments,
  focusedId,
  canEdit,
  onSlotClick,
  onAppointmentClick,
  onReschedule,
}: {
  columns: ReadonlyArray<DiaryColumn>
  appointments: ReadonlyArray<Appointment>
  focusedId: string | null
  canEdit: boolean
  onSlotClick: (column: DiaryColumn, startsAt: string) => void
  onAppointmentClick: (appointment: Appointment) => void
  onReschedule: (appointment: Appointment, startsAt: string, endsAt: string) => void
}) {
  const rows = gridRows()
  const height = gridHeight()

  return (
    <div className="flex overflow-x-auto rounded-2xl border border-border bg-card">
      <div className="sticky left-0 z-10 w-14 shrink-0 border-r border-border bg-card">
        <div className="h-10 border-b border-border" />
        <div className="relative" style={{ height }}>
          {rows.map((m) => (
            <div
              key={m}
              className="absolute right-2 -translate-y-1/2 text-xs text-muted"
              style={{ top: minutesToPx(m - DAY_START_MIN) }}
            >
              {String(Math.floor(m / 60)).padStart(2, '0')}:
              {String(m % 60).padStart(2, '0')}
            </div>
          ))}
        </div>
      </div>
      {columns.map((col) => (
        <DiaryColumnView
          key={col.key}
          column={col}
          rows={rows}
          height={height}
          appointments={appointments.filter(
            (a) => a.practitioner_id === col.practitionerId,
          )}
          focusedId={focusedId}
          canEdit={canEdit}
          onSlotClick={onSlotClick}
          onAppointmentClick={onAppointmentClick}
          onReschedule={onReschedule}
        />
      ))}
    </div>
  )
}

function DiaryColumnView({
  column,
  rows,
  height,
  appointments,
  focusedId,
  canEdit,
  onSlotClick,
  onAppointmentClick,
  onReschedule,
}: {
  column: DiaryColumn
  rows: Array<number>
  height: number
  appointments: ReadonlyArray<Appointment>
  focusedId: string | null
  canEdit: boolean
  onSlotClick: (column: DiaryColumn, startsAt: string) => void
  onAppointmentClick: (appointment: Appointment) => void
  onReschedule: (appointment: Appointment, startsAt: string, endsAt: string) => void
}) {
  const bodyRef = useRef<HTMLDivElement>(null)

  function clickSlot(e: ReactMouseEvent<HTMLDivElement>) {
    const body = bodyRef.current
    if (!body) return
    const y = e.clientY - body.getBoundingClientRect().top
    onSlotClick(column, yToIso(column.dateKey, y))
  }

  return (
    <div className="w-56 shrink-0 border-r border-border last:border-r-0">
      <div className="flex h-10 items-center justify-center border-b border-border px-2 text-sm font-medium text-text">
        {column.label}
      </div>
      <div
        ref={bodyRef}
        aria-label={`${column.label} column`}
        className="relative cursor-pointer"
        style={{ height }}
        onClick={clickSlot}
      >
        {rows.map((m, i) => (
          <div
            key={m}
            className={`absolute inset-x-0 border-t border-border/60 ${i === 0 ? 'border-t-0' : ''}`}
            style={{ top: minutesToPx(m - DAY_START_MIN), height: minutesToPx(ROW_MINUTES) }}
          />
        ))}
        {appointments.map((a) => (
          <AppointmentBlock
            key={a.id}
            appointment={a}
            focused={a.id === focusedId}
            canEdit={canEdit}
            columnHeight={height}
            onOpen={() => onAppointmentClick(a)}
            onReschedule={onReschedule}
          />
        ))}
      </div>
    </div>
  )
}

function textColor(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 0xff
  const g = (n >> 8) & 0xff
  const b = n & 0xff
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.6 ? '#0a0a0a' : '#ffffff'
}

function AppointmentBlock({
  appointment,
  focused,
  canEdit,
  columnHeight,
  onOpen,
  onReschedule,
}: {
  appointment: Appointment
  focused: boolean
  canEdit: boolean
  columnHeight: number
  onOpen: () => void
  onReschedule: (appointment: Appointment, startsAt: string, endsAt: string) => void
}) {
  const layout = appointmentLayout(appointment)
  const [drag, setDrag] = useState<{ mode: 'move' | 'resize'; startY: number; top: number; height: number } | null>(null)
  if (!layout) return null

  const top = drag ? drag.top : layout.top
  const height = drag ? drag.height : layout.height
  const durationMin = (new Date(appointment.ends_at).getTime() - new Date(appointment.starts_at).getTime()) / 60_000

  function startDrag(e: ReactPointerEvent<HTMLDivElement>, mode: 'move' | 'resize') {
    if (!canEdit) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ mode, startY: e.clientY, top: layout!.top, height: layout!.height })
  }

  function onMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag) return
    const deltaMin = pxToMinutes(e.clientY - drag.startY)
    if (drag.mode === 'move') {
      const newTop = Math.max(0, Math.min(columnHeight - drag.height, drag.top + minutesToPx(deltaMin)))
      setDrag({ ...drag, top: newTop })
    } else {
      const newHeight = Math.max(minutesToPx(15), Math.min(columnHeight - drag.top, drag.height + minutesToPx(deltaMin)))
      setDrag({ ...drag, height: newHeight })
    }
  }

  function endDrag() {
    if (!drag) return
    const startMinutes = snap(DAY_START_MIN + pxToMinutes(drag.top))
    const clampedStart = Math.max(DAY_START_MIN, Math.min(DAY_END_MIN - 15, startMinutes))
    const baseDate = new Date(appointment.starts_at)
    baseDate.setHours(0, clampedStart, 0, 0)
    const startsAt = baseDate.toISOString()
    const minutesHeld = drag.mode === 'move' ? durationMin : Math.max(15, pxToMinutes(drag.height))
    const endsAt = isoPlusMinutes(startsAt, minutesHeld)
    setDrag(null)
    if (startsAt !== appointment.starts_at || endsAt !== appointment.ends_at) {
      onReschedule(appointment, startsAt, endsAt)
    }
  }

  return (
    <div
      role="button"
      tabIndex={-1}
      aria-label={`${appointment.patient_first_name} ${appointment.patient_last_name}, ${formatClock(appointment.starts_at)}, ${STATUS_LABELS[appointment.status]}`}
      className={`absolute inset-x-1 overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-xs shadow-sm transition-shadow ${focused ? 'ring-2 ring-focus' : ''} ${appointment.status === 'cancelled' || appointment.status === 'no_show' ? 'opacity-50' : ''}`}
      style={{
        top,
        height,
        backgroundColor: appointment.appointment_type_color,
        color: textColor(appointment.appointment_type_color),
        borderColor: 'rgb(0 0 0 / 0.15)',
      }}
      onClick={(e) => {
        e.stopPropagation()
        onOpen()
      }}
      onPointerDown={(e) => startDrag(e, 'move')}
      onPointerMove={onMove}
      onPointerUp={endDrag}
    >
      <div className="truncate font-semibold">
        {appointment.patient_last_name}, {appointment.patient_first_name}
      </div>
      <div className="truncate">{appointment.appointment_type_name}</div>
      <StatusBadge status={appointment.status} />
      {canEdit && (
        <div
          className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
          onPointerDown={(e) => startDrag(e, 'resize')}
          onPointerMove={onMove}
          onPointerUp={endDrag}
        />
      )}
    </div>
  )
}
