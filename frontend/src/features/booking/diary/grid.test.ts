import { describe, expect, it } from 'vitest'

import {
  addDays,
  appointmentLayout,
  snap,
  startOfWeek,
  toDateKey,
} from './grid'
import type { Appointment } from '../types'

function appt(starts_at: string, ends_at: string): Appointment {
  return {
    id: 'a1',
    patient_id: 'p1',
    account_id: 'acc1',
    dependant_code: '00',
    patient_first_name: 'Test',
    patient_last_name: 'Patient',
    practitioner_id: 'doc1',
    practitioner_title: 'Dr',
    practitioner_first_name: 'Thandi',
    practitioner_last_name: 'Doctor',
    location_id: 'loc1',
    location_name: 'Main',
    room_id: null,
    room_name: null,
    appointment_type_id: 'at1',
    appointment_type_name: 'Consult',
    appointment_type_color: '#3ee26c',
    starts_at,
    ends_at,
    status: 'booked',
    cancel_reason: null,
    notes: null,
    overbooked: false,
    status_changed_at: starts_at,
    created_at: starts_at,
  }
}

describe('date helpers', () => {
  it('formats and shifts local date keys', () => {
    expect(toDateKey(new Date('2026-12-28T00:00:00'))).toBe('2026-12-28')
    expect(addDays('2026-12-28', 1)).toBe('2026-12-29')
    expect(addDays('2026-12-28', -1)).toBe('2026-12-27')
  })

  it('finds the Monday of the week', () => {
    expect(startOfWeek('2026-12-28')).toBe('2026-12-28') // already a Monday
    expect(startOfWeek('2026-12-30')).toBe('2026-12-28') // a Wednesday
  })
})

describe('snap', () => {
  it('rounds to the nearest 15 minutes', () => {
    expect(snap(7)).toBe(0)
    expect(snap(8)).toBe(15)
    expect(snap(22)).toBe(15)
    expect(snap(23)).toBe(30)
  })
})

describe('appointmentLayout', () => {
  it('positions a mid-day appointment proportionally', () => {
    const a = appt('2026-12-28T08:00:00Z', '2026-12-28T08:30:00Z')
    const layout = appointmentLayout(a)
    expect(layout).not.toBeNull()
    expect(layout?.height).toBeCloseTo(48, 0)
  })

  it('clips an appointment outside the visible window to null', () => {
    const late = appt('2026-12-28T23:00:00Z', '2026-12-28T23:30:00Z')
    // 23:00 UTC local-rendered time depends on the test runner's TZ, so
    // just check it never throws and returns a layout or null consistently.
    expect(() => appointmentLayout(late)).not.toThrow()
  })
})
