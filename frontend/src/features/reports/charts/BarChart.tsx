/**
 * A time- or category-bucketed bar chart: grouped (cashflow, registrations)
 * or stacked (debtors ageing). Two series max in this dashboard, so a
 * legend plus each series' own colour is always enough for identity.
 */
import { useReducedMotion } from '../animation'
import { ChartTooltip, SeriesKey, useMarkTooltip } from './tooltip'

export interface BarSeries {
  key: string
  label: string
  color: string
  values: ReadonlyArray<number>
}

const VB_W = 600
const VB_H = 220
const MARGIN = { top: 8, right: 8, bottom: 24, left: 44 }
const PLOT_W = VB_W - MARGIN.left - MARGIN.right
const PLOT_H = VB_H - MARGIN.top - MARGIN.bottom
const BAR_CAP = 24
const GAP = 2

function niceMax(max: number): number {
  if (max <= 0) return 1
  const pow = 10 ** Math.floor(Math.log10(max))
  const n = max / pow
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10
  return step * pow
}

/** Rounded top corners only; square at the baseline. */
function topRoundedRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): string {
  if (h <= 0 || w <= 0) return ''
  const rr = Math.max(0, Math.min(r, w / 2, h))
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`
}

/** Square on all sides: an interior stacked segment, not a data-end. */
function squareRectPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0 || w <= 0) return ''
  return `M${x},${y + h} V${y} H${x + w} V${y + h} Z`
}

export function BarChart({
  categories,
  series,
  stacked = false,
  format,
}: {
  categories: ReadonlyArray<string>
  series: ReadonlyArray<BarSeries>
  stacked?: boolean
  format: (n: number) => string
}) {
  const reduced = useReducedMotion()
  const { containerRef, hover, show, hide } = useMarkTooltip<number>()

  const totals = categories.map((_, i) =>
    stacked
      ? series.reduce((sum, s) => sum + Math.max(0, s.values[i] ?? 0), 0)
      : Math.max(...series.map((s) => s.values[i] ?? 0)),
  )
  const realMax = Math.max(0, ...totals)
  const max = niceMax(Math.max(1, realMax))
  // All-zero data gets a single "0" gridline rather than a fabricated scale.
  const ticks = realMax === 0 ? [0] : [0, 0.33, 0.66, 1].map((f) => max * f)
  const y = (v: number) => MARGIN.top + PLOT_H - (v / max) * PLOT_H

  const slotW = PLOT_W / Math.max(1, categories.length)
  const groupedBarW =
    BAR_CAP * series.length + GAP * (series.length - 1) > slotW * 0.7
      ? (slotW * 0.7 - GAP * (series.length - 1)) / series.length
      : BAR_CAP
  const stackedBarW = Math.min(BAR_CAP, slotW * 0.6)
  const barW = stacked ? stackedBarW : groupedBarW
  const groupW = stacked
    ? barW
    : barW * series.length + GAP * (series.length - 1)

  return (
    <div ref={containerRef} className="relative">
      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        className="w-full"
        role="img"
        aria-label="Bar chart"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={MARGIN.left}
              x2={VB_W - MARGIN.right}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--color-card-edge)"
              strokeWidth={1}
            />
            <text
              x={MARGIN.left - 8}
              y={y(t)}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-subtle text-[9px]"
            >
              {format(t)}
            </text>
          </g>
        ))}

        {categories.map((cat, i) => {
          const slotX = MARGIN.left + i * slotW
          const groupX = slotX + (slotW - groupW) / 2
          let stackTop = MARGIN.top + PLOT_H

          return (
            <g key={cat}>
              {stacked
                ? series.map((s, si) => {
                    const v = Math.max(0, s.values[i] ?? 0)
                    const h = (v / max) * PLOT_H
                    const isTop = si === series.length - 1
                    const segH = h > GAP ? h - GAP : h
                    const segY = stackTop - segH
                    stackTop -= h
                    const path = isTop
                      ? topRoundedRectPath(groupX, segY, barW, segH, 4)
                      : squareRectPath(groupX, segY, barW, segH)
                    return (
                      <path
                        key={s.key}
                        d={path}
                        fill={s.color}
                        className={
                          reduced ? '' : 'transition-all duration-500 ease-out'
                        }
                      />
                    )
                  })
                : series.map((s, si) => {
                    const v = Math.max(0, s.values[i] ?? 0)
                    const h = (v / max) * PLOT_H
                    const barX = groupX + si * (barW + GAP)
                    const barY = MARGIN.top + PLOT_H - h
                    return (
                      <path
                        key={s.key}
                        d={topRoundedRectPath(barX, barY, barW, h, 4)}
                        fill={s.color}
                        className={
                          reduced ? '' : 'transition-all duration-500 ease-out'
                        }
                      />
                    )
                  })}
              {/* One hit target for the whole category: "one tooltip, every series". */}
              <rect
                x={slotX}
                y={MARGIN.top}
                width={slotW}
                height={PLOT_H}
                fill="transparent"
                onPointerEnter={(e) => show(i, e.currentTarget)}
                onPointerLeave={hide}
                onFocus={(e) => show(i, e.currentTarget)}
                onBlur={hide}
                tabIndex={0}
                role="img"
                aria-label={`${cat}: ${series.map((s) => `${s.label} ${format(s.values[i] ?? 0)}`).join(', ')}`}
              />
              <text
                x={slotX + slotW / 2}
                y={VB_H - 6}
                textAnchor="middle"
                className="fill-subtle text-[9px]"
              >
                {cat}
              </text>
            </g>
          )
        })}
      </svg>

      {series.length > 1 && (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <SeriesKey color={s.color} area />
              {s.label}
            </span>
          ))}
        </div>
      )}

      <ChartTooltip hover={hover} containerRef={containerRef}>
        {hover && (
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-text">
              {categories[hover.key]}
            </span>
            {series.map((s) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <SeriesKey color={s.color} />
                <strong className="font-semibold">
                  {format(s.values[hover.key] ?? 0)}
                </strong>
                <span className="text-muted">{s.label}</span>
              </span>
            ))}
          </div>
        )}
      </ChartTooltip>
    </div>
  )
}
