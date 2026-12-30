import { describe, expect, it } from 'vitest'

import {
  countdownFraction,
  nextAppointment,
  openSlots,
  seenCount,
  startsInLabel,
} from './logic'
import type { Appointment } from '../booking/types'

function appt(overrides: Partial<Appointment>): Appointment {
  return {
    id: overrides.id ?? 'a1',
    patient_id: 'p1',
    account_id: 'acc1',
    dependant_code: '00',
    patient_first_name: 'Thabo',
    patient_last_name: 'Mokoena',
    practitioner_id: 'doc1',
    practitioner_title: 'Dr',
    practitioner_first_name: null,
    practitioner_last_name: 'Treater',
    location_id: 'loc1',
    location_name: 'Main',
    room_id: null,
    room_name: null,
    appointment_type_id: 'at1',
    appointment_type_name: 'Consult',
    appointment_type_color: '#000',
    starts_at: '2026-12-30T08:00:00.000Z',
    ends_at: '2026-12-30T08:20:00.000Z',
    status: 'booked',
    cancel_reason: null,
    notes: null,
    overbooked: false,
    status_changed_at: '2026-12-30T07:00:00.000Z',
    created_at: '2026-12-30T07:00:00.000Z',
    ...overrides,
  }
}

describe('nextAppointment', () => {
  it('picks the earliest bookable one', () => {
    const later = appt({ id: 'later', starts_at: '2026-12-30T10:00:00.000Z' })
    const sooner = appt({ id: 'sooner', starts_at: '2026-12-30T09:00:00.000Z' })
    expect(nextAppointment([later, sooner])?.id).toBe('sooner')
  })

  it('skips completed and cancelled ones', () => {
    const done = appt({
      id: 'done',
      status: 'completed',
      starts_at: '2026-12-30T08:00:00.000Z',
    })
    const upcoming = appt({
      id: 'upcoming',
      starts_at: '2026-12-30T09:00:00.000Z',
    })
    expect(nextAppointment([done, upcoming])?.id).toBe('upcoming')
  })

  it('returns null when nobody is waiting', () => {
    expect(nextAppointment([appt({ status: 'completed' })])).toBeNull()
  })
})

describe('seenCount', () => {
  it('counts only completed appointments', () => {
    const list = [
      appt({ status: 'completed' }),
      appt({ status: 'completed' }),
      appt({ status: 'booked' }),
      appt({ status: 'no_show' }),
    ]
    expect(seenCount(list)).toBe(2)
  })
})

describe('openSlots', () => {
  it('finds a gap between two appointments', () => {
    const list = [
      appt({
        starts_at: '2026-12-30T07:00:00.000Z',
        ends_at: '2026-12-30T07:20:00.000Z',
      }),
      appt({
        starts_at: '2026-12-30T08:00:00.000Z',
        ends_at: '2026-12-30T08:20:00.000Z',
      }),
    ]
    const slots = openSlots(list, '2026-12-30', 20)
    expect(slots.some((s) => s.starts_at === '2026-12-30T07:20:00.000Z')).toBe(
      true,
    )
  })

  it('ignores cancelled and no-show appointments', () => {
    const list = [
      appt({
        starts_at: '2026-12-30T07:00:00.000Z',
        ends_at: '2026-12-30T12:00:00.000Z',
        status: 'cancelled',
      }),
    ]
    const slots = openSlots(list, '2026-12-30', 20)
    expect(slots.length).toBeGreaterThan(0)
  })

  it('reports no gaps when the day is packed solid', () => {
    // Built the same way `openSlots` builds its own window, so this is
    // independent of the test runner's time zone.
    const starts = new Date('2026-12-30T07:00:00').toISOString()
    const ends = new Date('2026-12-30T19:00:00').toISOString()
    const list = [appt({ starts_at: starts, ends_at: ends })]
    expect(openSlots(list, '2026-12-30', 20)).toEqual([])
  })
})

describe('startsInLabel', () => {
  it('rounds to the nearest minute', () => {
    expect(
      startsInLabel('2026-12-30T08:12:00.000Z', '2026-12-30T08:00:00.000Z'),
    ).toBe('Starts in 12 min')
  })

  it('never goes negative', () => {
    expect(
      startsInLabel('2026-12-30T08:00:00.000Z', '2026-12-30T08:05:00.000Z'),
    ).toBe('Starting now')
  })
})

describe('countdownFraction', () => {
  it('is 0 at the start of the look-ahead window', () => {
    expect(
      countdownFraction(
        '2026-12-30T09:00:00.000Z',
        '2026-12-30T08:00:00.000Z',
        60,
      ),
    ).toBe(0)
  })

  it('is 1 once the appointment has arrived', () => {
    expect(
      countdownFraction(
        '2026-12-30T08:00:00.000Z',
        '2026-12-30T08:00:00.000Z',
        60,
      ),
    ).toBe(1)
  })

  it('is partway through mid-window', () => {
    const f = countdownFraction(
      '2026-12-30T08:30:00.000Z',
      '2026-12-30T08:00:00.000Z',
      60,
    )
    expect(f).toBeCloseTo(0.5, 5)
  })
})
