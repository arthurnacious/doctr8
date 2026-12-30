/**
 * A single hover/focus tooltip shared by every chart in this feature: one
 * mark (a bar, a point) reports its own rect on pointer enter or focus, and
 * the tooltip positions itself above it, relative to the chart's container.
 */
import { useCallback, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { useTheme } from '#/lib/theme'

export interface MarkTooltip<T> {
  key: T
  rect: DOMRect
}

export function useMarkTooltip<T>() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<MarkTooltip<T> | null>(null)

  const show = useCallback((key: T, target: Element) => {
    setHover({ key, rect: target.getBoundingClientRect() })
  }, [])
  const hide = useCallback(() => setHover(null), [])

  return { containerRef, hover, show, hide }
}

export function ChartTooltip({
  hover,
  containerRef,
  children,
}: {
  hover: MarkTooltip<unknown> | null
  containerRef: React.RefObject<HTMLDivElement | null>
  children: ReactNode
}) {
  const theme = useTheme()
  if (!hover) return null
  const container = containerRef.current?.getBoundingClientRect()
  if (!container) return null
  const left = hover.rect.left - container.left + hover.rect.width / 2
  const top = hover.rect.top - container.top

  // A small navy card in light mode; in dark, a --surface card with a
  // teal edge (navy itself would nearly vanish against a dark page).
  const themeClass =
    theme === 'light'
      ? 'on-navy bg-navy'
      : 'border border-teal-soft/40 bg-surface'

  return (
    <div
      role="tooltip"
      className={`pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-[calc(100%+8px)] rounded-md px-2.5 py-1.5 text-xs whitespace-nowrap text-text shadow-lg ${themeClass}`}
      style={{ left, top }}
    >
      {children}
    </div>
  )
}

/** A short stroke swatch for a tooltip/legend row — "line keys, not boxes". */
export function SeriesKey({ color, area }: { color: string; area?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 4"
      className="inline-block h-1 w-4 shrink-0 align-middle"
    >
      <rect
        x="0"
        y="0"
        width="16"
        height="4"
        rx="2"
        fill={color}
        opacity={area ? 0.35 : 1}
      />
    </svg>
  )
}
