/** Display helpers for the dashboard. Pure functions. */
import { formatRand } from '#/features/billing/money'

const THIN = String.fromCharCode(0x202f) // narrow no-break space

const dateFormat = new Intl.DateTimeFormat('en-ZA', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
})

const dateFormatWithYear = new Intl.DateTimeFormat('en-ZA', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

const monthFormat = new Intl.DateTimeFormat('en-ZA', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

/** "2026-03-11" → "11 Mar". Calendar dates, so format in UTC. */
export function formatShortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? '—' : dateFormat.format(d)
}

export function formatDateWithYear(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? '—' : dateFormatWithYear.format(d)
}

export function formatMonth(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? '—' : monthFormat.format(d)
}

/** "1,284" / "12.9K" / "4.2M" — for a stat tile's big proportional-figure value. */
export function compactNumber(n: number): string {
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  if (abs < 1000) return `${sign}${new Intl.NumberFormat('en-ZA').format(abs)}`
  const units: Array<[number, string]> = [
    [1_000_000_000, 'B'],
    [1_000_000, 'M'],
    [1_000, 'K'],
  ]
  for (const [v, suffix] of units) {
    if (abs >= v) {
      const n2 = abs / v
      const digits =
        n2 >= 100 ? n2.toFixed(0) : n2.toFixed(1).replace(/\.0$/, '')
      return `${sign}${digits}${suffix}`
    }
  }
  return `${sign}${abs}`
}

/** Same compacting, with the Rand prefix: "R 12.9K" for amounts >= R10,000. */
export function compactRand(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const rands = Math.abs(cents) / 100
  if (rands < 10_000) return formatRand(cents)
  return `${sign}R${THIN}${compactNumber(rands)}`
}

/** "+12.4%" / "−3.1%" / "+0.0%" (the real minus sign, not a hyphen). */
export function formatDeltaPct(pct: number): string {
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : '±'
  return `${sign}${Math.abs(pct).toFixed(1)}%`
}

/** Percentage change from `comparison` to `current`; undefined if there's nothing to compare against. */
export function deltaPct(
  current: number,
  comparison: number,
): number | undefined {
  if (comparison === 0) return current === 0 ? undefined : undefined
  return ((current - comparison) / Math.abs(comparison)) * 100
}
