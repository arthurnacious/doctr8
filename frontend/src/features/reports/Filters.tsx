import { useId } from 'react'

import { SegmentedControl } from '#/components/ui/SegmentedControl'
import { TextField } from '#/components/ui/Field'
import { providerName } from '#/features/billing/invoice'
import { DATE_PRESETS, presetRange, suggestedBucket } from './filters'
import type { Provider } from '#/features/billing/types'
import type { DashboardFilters, DatePreset } from './filters'
import type { BucketSize, CompareMode } from './types'

export function Filters({
  filters,
  onChange,
  providers,
  canFilterByPractitioner,
}: {
  filters: DashboardFilters
  onChange: (next: DashboardFilters) => void
  providers: ReadonlyArray<Provider>
  canFilterByPractitioner: boolean
}) {
  const practitionerId = useId()
  const rangeError =
    filters.from > filters.to
      ? 'The start date is after the end date'
      : undefined

  function setPreset(preset: DatePreset) {
    if (preset === 'custom') {
      onChange({ ...filters, preset })
      return
    }
    const { from, to } = presetRange(preset)
    onChange({ ...filters, preset, from, to, bucket: suggestedBucket(preset) })
  }

  return (
    <div
      role="group"
      aria-label="Filter the dashboard"
      className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-4"
    >
      <div className="flex flex-wrap items-end gap-4">
        <SegmentedControl<DatePreset>
          legend="Date range"
          name="dashboard-preset"
          value={filters.preset}
          onChange={setPreset}
          options={[...DATE_PRESETS, { value: 'custom', label: 'Custom' }]}
        />
        {canFilterByPractitioner && (
          <div>
            <label
              htmlFor={practitionerId}
              className="mb-1.5 block text-sm font-medium text-text"
            >
              Practitioner
            </label>
            <select
              id={practitionerId}
              value={filters.practitionerId ?? ''}
              onChange={(e) =>
                onChange({
                  ...filters,
                  practitionerId: e.target.value || undefined,
                })
              }
              className="block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong"
            >
              <option value="">All practitioners</option>
              {providers
                .filter((p) => p.kind === 'practice')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {providerName(p)}
                  </option>
                ))}
            </select>
          </div>
        )}
        <SegmentedControl<CompareMode>
          legend="Compare to"
          name="dashboard-compare"
          value={filters.compare}
          onChange={(compare) => onChange({ ...filters, compare })}
          options={[
            { value: 'previous_period', label: 'Previous period' },
            { value: 'same_period_last_year', label: 'Same period last year' },
          ]}
        />
        <SegmentedControl<BucketSize>
          legend="Bucket"
          name="dashboard-bucket"
          value={filters.bucket}
          onChange={(bucket) => onChange({ ...filters, bucket })}
          options={[
            { value: 'day', label: 'Day' },
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
          ]}
        />
      </div>

      {filters.preset === 'custom' && (
        <div className="flex flex-wrap items-end gap-4 border-t border-border pt-4">
          <TextField
            label="From"
            type="date"
            value={filters.from}
            onChange={(e) => onChange({ ...filters, from: e.target.value })}
          />
          <TextField
            label="To"
            type="date"
            value={filters.to}
            error={rangeError}
            onChange={(e) => onChange({ ...filters, to: e.target.value })}
          />
        </div>
      )}
    </div>
  )
}
