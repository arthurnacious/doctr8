/**
 * The container every dashboard chart mounts in: title, an optional "view as
 * table" toggle (the accessibility twin required for every chart), and the
 * loading/error/empty states. On a background refetch the previous render
 * stays up at reduced opacity instead of flashing a skeleton.
 */
import { useId, useState } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { errorMessage } from '#/lib/api/errors'
import type { ReactNode } from 'react'

export function ChartCard({
  title,
  description,
  isLoading,
  isFetching = false,
  error,
  onRetry,
  isEmpty = false,
  emptyMessage = 'Nothing in this range yet.',
  table,
  children,
  minHeightClassName = 'min-h-64',
  headerAction,
}: {
  title: string
  description?: string
  isLoading: boolean
  isFetching?: boolean
  error?: unknown
  onRetry: () => void
  isEmpty?: boolean
  emptyMessage?: string
  /** The accessible table twin of the same data. */
  table: ReactNode
  children: ReactNode
  minHeightClassName?: string
  /** A link or button shown next to the chart/table toggle, e.g. a
   * deep link into the filtered detail screen this data summarises. */
  headerAction?: ReactNode
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const titleId = useId()

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-lg border border-border bg-panel p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id={titleId} className="text-sm font-semibold text-text">
            {title}
          </h3>
          {description && (
            <p className="mt-0.5 text-xs text-muted">{description}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {headerAction}
          {!isLoading && !error && !isEmpty && (
            <div
              role="group"
              aria-label={`${title}: view as`}
              className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs"
            >
              <button
                type="button"
                aria-pressed={view === 'chart'}
                onClick={() => setView('chart')}
                className={`min-h-7 rounded-md px-2.5 transition-colors ${view === 'chart' ? 'bg-raised text-text' : 'text-muted'}`}
              >
                Chart
              </button>
              <button
                type="button"
                aria-pressed={view === 'table'}
                onClick={() => setView('table')}
                className={`min-h-7 rounded-md px-2.5 transition-colors ${view === 'table' ? 'bg-raised text-text' : 'text-muted'}`}
              >
                Table
              </button>
            </div>
          )}
        </div>
      </div>

      {error ? (
        <div
          className={`flex flex-col items-start justify-center gap-3 ${minHeightClassName}`}
        >
          <Alert>{errorMessage(error)}</Alert>
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : isLoading ? (
        <div
          aria-hidden="true"
          className={`animate-pulse rounded-lg bg-raised ${minHeightClassName}`}
        />
      ) : isEmpty ? (
        <p
          className={`flex items-center justify-center text-center text-sm text-muted ${minHeightClassName}`}
        >
          {emptyMessage}
        </p>
      ) : (
        <div
          style={{ opacity: isFetching ? 0.6 : 1 }}
          className="transition-opacity duration-150"
        >
          {view === 'chart' ? children : table}
        </div>
      )}
    </section>
  )
}
