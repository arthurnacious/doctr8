/**
 * Date-range presets and the dashboard's filter state, remembered per
 * practice in localStorage so switching back to a practice restores the
 * view a user left it in.
 */
import type { BucketSize, CompareMode } from './types'

const SA_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Johannesburg',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Today's calendar date in the practice's timezone, as the API sees "today". */
export function todaySA(): string {
  return SA_DATE.format(new Date())
}

function toDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`)
}

function toISO(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function addDays(iso: string, n: number): string {
  const d = toDate(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return toISO(d)
}

export function startOfMonth(iso: string): string {
  const d = toDate(iso)
  d.setUTCDate(1)
  return toISO(d)
}

export type DatePreset = 'today' | '7d' | '30d' | '90d' | 'month' | 'custom'

export const DATE_PRESETS: ReadonlyArray<{
  value: Exclude<DatePreset, 'custom'>
  label: string
}> = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'month', label: 'This month' },
]

export function presetRange(
  preset: Exclude<DatePreset, 'custom'>,
  today: string = todaySA(),
): { from: string; to: string } {
  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case '7d':
      return { from: addDays(today, -6), to: today }
    case '30d':
      return { from: addDays(today, -29), to: today }
    case '90d':
      return { from: addDays(today, -89), to: today }
    case 'month':
      return { from: startOfMonth(today), to: today }
  }
}

/** A sensible bucket for a preset's span, so a 90-day chart isn't 90 bars. */
export function suggestedBucket(preset: DatePreset): BucketSize {
  if (preset === '90d') return 'week'
  return 'day'
}

export interface DashboardFilters {
  preset: DatePreset
  from: string
  to: string
  practitionerId?: string
  compare: CompareMode
  bucket: BucketSize
}

export function defaultFilters(): DashboardFilters {
  const { from, to } = presetRange('30d')
  return { preset: '30d', from, to, compare: 'previous_period', bucket: 'day' }
}

function storageKey(tenantId: string): string {
  return `doctr8.dashboard.filters.${tenantId}`
}

export function loadFilters(tenantId: string): DashboardFilters {
  const fallback = defaultFilters()
  try {
    const raw = localStorage.getItem(storageKey(tenantId))
    if (!raw) return fallback
    const p = JSON.parse(raw) as Partial<DashboardFilters>
    return {
      preset:
        typeof p.preset === 'string' &&
        (DATE_PRESETS.some((d) => d.value === p.preset) ||
          p.preset === 'custom')
          ? p.preset
          : fallback.preset,
      from: typeof p.from === 'string' ? p.from : fallback.from,
      to: typeof p.to === 'string' ? p.to : fallback.to,
      practitionerId:
        typeof p.practitionerId === 'string' ? p.practitionerId : undefined,
      compare:
        p.compare === 'same_period_last_year'
          ? 'same_period_last_year'
          : 'previous_period',
      bucket: p.bucket === 'week' || p.bucket === 'month' ? p.bucket : 'day',
    }
  } catch {
    return fallback
  }
}

export function saveFilters(tenantId: string, filters: DashboardFilters): void {
  try {
    localStorage.setItem(storageKey(tenantId), JSON.stringify(filters))
  } catch {
    // Private mode or blocked storage: filters just don't persist this session.
  }
}
