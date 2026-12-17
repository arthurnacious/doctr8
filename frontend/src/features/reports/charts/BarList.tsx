/**
 * A ranked horizontal bar list: ICD-10 chapters, tariff codes, medical aids,
 * rejection reasons — anything that's "the top N of one measure". One hue;
 * the row's own label carries identity, so there's no legend to draw.
 */
import { useReducedMotion } from '../animation'
import { useMarkTooltip, ChartTooltip } from './tooltip'

export interface BarListItem {
  key: string
  label: string
  value: number
}

export function BarList({
  items,
  format,
  barColor = 'var(--color-accent)',
}: {
  items: ReadonlyArray<BarListItem>
  format: (n: number) => string
  barColor?: string
}) {
  const reduced = useReducedMotion()
  const { containerRef, hover, show, hide } = useMarkTooltip<string>()
  const max = Math.max(1, ...items.map((i) => i.value))

  return (
    <div ref={containerRef} className="relative flex flex-col gap-2.5">
      {items.map((item) => {
        const pct = (Math.max(0, item.value) / max) * 100
        return (
          <div key={item.key} className="flex items-center gap-3">
            <div
              className="w-28 shrink-0 truncate text-sm text-text sm:w-40"
              title={item.label}
            >
              {item.label}
            </div>
            <div
              className="h-6 min-w-0 flex-1 cursor-default rounded bg-raised"
              onPointerEnter={(e) => show(item.key, e.currentTarget)}
              onPointerLeave={hide}
              onFocus={(e) => show(item.key, e.currentTarget)}
              onBlur={hide}
              tabIndex={0}
              role="img"
              aria-label={`${item.label}: ${format(item.value)}`}
            >
              <div
                className={`h-6 rounded ${reduced ? '' : 'transition-[width] duration-500 ease-out'}`}
                style={{ width: `${pct}%`, backgroundColor: barColor }}
              />
            </div>
            <div className="w-20 shrink-0 text-right text-sm tabular-nums text-text sm:w-24">
              {format(item.value)}
            </div>
          </div>
        )
      })}
      <ChartTooltip hover={hover} containerRef={containerRef}>
        {hover && (
          <>
            <strong className="font-semibold">
              {format(items.find((i) => i.key === hover.key)?.value ?? 0)}
            </strong>{' '}
            <span className="text-muted">
              {items.find((i) => i.key === hover.key)?.label}
            </span>
          </>
        )}
      </ChartTooltip>
    </div>
  )
}
