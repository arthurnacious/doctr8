import { beforeEach, describe, expect, it } from 'vitest'

import {
  addDays,
  defaultFilters,
  loadFilters,
  presetRange,
  saveFilters,
  startOfMonth,
  suggestedBucket,
} from './filters'

const TODAY = '2026-03-15'

describe('presetRange', () => {
  it('today is a single day', () => {
    expect(presetRange('today', TODAY)).toEqual({ from: TODAY, to: TODAY })
  })

  it('covers the last 7 days inclusive of today', () => {
    expect(presetRange('7d', TODAY)).toEqual({ from: '2026-03-09', to: TODAY })
  })

  it('covers the last 30 and 90 days inclusive of today', () => {
    expect(presetRange('30d', TODAY).from).toBe('2026-02-14')
    expect(presetRange('90d', TODAY).from).toBe('2025-12-16')
  })

  it('this month starts on the 1st', () => {
    expect(presetRange('month', TODAY)).toEqual({
      from: '2026-03-01',
      to: TODAY,
    })
  })
})

describe('date helpers', () => {
  it('addDays crosses month and year boundaries', () => {
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
  })

  it('startOfMonth keeps the month, resets the day', () => {
    expect(startOfMonth('2026-03-15')).toBe('2026-03-01')
  })
})

describe('suggestedBucket', () => {
  it('suggests weekly buckets for a 90 day range and daily otherwise', () => {
    expect(suggestedBucket('90d')).toBe('week')
    expect(suggestedBucket('30d')).toBe('day')
    expect(suggestedBucket('custom')).toBe('day')
  })
})

describe('persisted filters', () => {
  beforeEach(() => localStorage.clear())

  it('falls back to defaults when nothing is stored', () => {
    expect(loadFilters('tenant-a')).toEqual(defaultFilters())
  })

  it('round-trips through localStorage', () => {
    const filters = {
      preset: 'custom' as const,
      from: '2026-01-01',
      to: '2026-01-31',
      practitionerId: 'doc-1',
      compare: 'same_period_last_year' as const,
      bucket: 'month' as const,
    }
    saveFilters('tenant-a', filters)
    expect(loadFilters('tenant-a')).toEqual(filters)
  })

  it('keeps practices separate', () => {
    saveFilters('tenant-a', { ...defaultFilters(), practitionerId: 'doc-1' })
    expect(loadFilters('tenant-b').practitionerId).toBeUndefined()
  })

  it('ignores corrupt data and falls back to defaults', () => {
    localStorage.setItem('doctr8.dashboard.filters.tenant-a', '{not json')
    expect(loadFilters('tenant-a')).toEqual(defaultFilters())
  })

  it('drops unknown values from stored data', () => {
    localStorage.setItem(
      'doctr8.dashboard.filters.tenant-a',
      JSON.stringify({
        preset: 'yearly',
        compare: 'nope',
        bucket: 'fortnight',
      }),
    )
    const loaded = loadFilters('tenant-a')
    expect(loaded.preset).toBe(defaultFilters().preset)
    expect(loaded.compare).toBe('previous_period')
    expect(loaded.bucket).toBe('day')
  })
})
