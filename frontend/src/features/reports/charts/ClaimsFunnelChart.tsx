/**
 * The claims funnel: four tracked outcomes, in process order. Each stage is
 * a status, not a category, so it gets a status colour instead of a
 * categorical one — accepted/paid read as good outcomes, rejected as a
 * problem, and "submitted" (still in flight, no outcome yet) stays neutral.
 */
import { useReducedMotion } from '../animation'
import { useMarkTooltip, ChartTooltip } from './tooltip'
import type { ClaimsFunnel } from '../types'

const STAGES: ReadonlyArray<{
  key: keyof ClaimsFunnel
  label: string
  color: string
}> = [
  { key: 'submitted', label: 'Submitted', color: 'var(--color-text-subtle)' },
  { key: 'accepted', label: 'Accepted', color: 'var(--color-success)' },
  { key: 'rejected', label: 'Rejected', color: 'var(--color-danger)' },
  { key: 'paid', label: 'Paid', color: 'var(--color-accent)' },
]

export function ClaimsFunnelChart({
  funnel,
  formatCents,
}: {
  funnel: ClaimsFunnel
  formatCents: (cents: number) => string
}) {
  const reduced = useReducedMotion()
  const { containerRef, hover, show, hide } = useMarkTooltip<string>()
  const base = Math.max(1, funnel.submitted.count)

  return (
    <div ref={containerRef} className="relative flex flex-col gap-2.5">
      {STAGES.map((stage) => {
        const data = funnel[stage.key]
        const pct = Math.min(100, (data.count / base) * 100)
        return (
          <div key={stage.key} className="flex items-center gap-3">
            <div className="w-20 shrink-0 text-sm text-text">{stage.label}</div>
            <div
              className="h-7 min-w-0 flex-1 cursor-default rounded bg-raised"
              onPointerEnter={(e) => show(stage.key, e.currentTarget)}
              onPointerLeave={hide}
              onFocus={(e) => show(stage.key, e.currentTarget)}
              onBlur={hide}
              tabIndex={0}
              role="img"
              aria-label={`${stage.label}: ${data.count} claims, ${formatCents(data.cents)}`}
            >
              <div
                className={`h-7 rounded ${reduced ? '' : 'transition-[width] duration-500 ease-out'}`}
                style={{ width: `${pct}%`, backgroundColor: stage.color }}
              />
            </div>
            <div className="w-10 shrink-0 text-right text-sm tabular-nums text-text">
              {data.count}
            </div>
          </div>
        )
      })}
      <ChartTooltip hover={hover} containerRef={containerRef}>
        {hover &&
          (() => {
            const stage = STAGES.find((s) => s.key === hover.key)!
            const data = funnel[stage.key]
            return (
              <>
                <strong className="font-semibold">{data.count} claims</strong>{' '}
                <span className="text-muted">
                  {stage.label} · {formatCents(data.cents)}
                </span>
              </>
            )
          })()}
      </ChartTooltip>
    </div>
  )
}
