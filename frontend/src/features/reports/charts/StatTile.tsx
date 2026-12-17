import { Minus, TrendingDown, TrendingUp } from 'lucide-react'

import { useCountUp } from '../animation'
import { formatDeltaPct } from '../format'
import { Sparkline } from './Sparkline'

export function StatTile({
  label,
  value,
  format,
  isLoading,
  deltaPct,
  goodDirection = 'up',
  sparklinePoints,
}: {
  label: string
  /** Undefined while loading. */
  value: number | undefined
  format: (n: number) => string
  isLoading: boolean
  /** Signed percentage change vs. the comparison period; undefined if there's nothing to compare. */
  deltaPct?: number
  /** Which direction counts as an improvement, for the delta's colour. */
  goodDirection?: 'up' | 'down'
  sparklinePoints?: ReadonlyArray<number>
}) {
  const animated = useCountUp(value)
  const good =
    deltaPct === undefined || deltaPct === 0
      ? null
      : deltaPct > 0 === (goodDirection === 'up')

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-panel p-4">
      <p className="text-sm text-muted">{label}</p>
      {isLoading || animated === undefined ? (
        <div
          aria-hidden="true"
          className="h-9 w-24 animate-pulse rounded bg-raised"
        />
      ) : (
        <div className="flex items-end justify-between gap-3">
          <p
            className="text-3xl font-semibold tracking-tight text-text"
            style={{ fontVariantNumeric: 'proportional-nums' }}
          >
            {format(animated)}
          </p>
          {sparklinePoints && sparklinePoints.length > 1 && (
            <Sparkline points={sparklinePoints} />
          )}
        </div>
      )}
      {!isLoading && deltaPct !== undefined && (
        <p
          className={`inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
            good === null
              ? 'bg-raised text-muted'
              : good
                ? 'bg-success-surface text-success'
                : 'bg-danger-surface text-danger'
          }`}
        >
          {good === null ? (
            <Minus aria-hidden="true" className="size-3" />
          ) : deltaPct > 0 ? (
            <TrendingUp aria-hidden="true" className="size-3" />
          ) : (
            <TrendingDown aria-hidden="true" className="size-3" />
          )}
          {formatDeltaPct(deltaPct)}
          <span className="sr-only"> vs. the comparison period</span>
        </p>
      )}
    </div>
  )
}
