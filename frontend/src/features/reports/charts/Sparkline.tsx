/** A stat tile's trend: a thin line over the period's daily values, no axes. */
export function Sparkline({
  points,
  width = 72,
  height = 24,
}: {
  points: ReadonlyArray<number>
  width?: number
  height?: number
}) {
  if (points.length < 2) return null
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const step = width / (points.length - 1)
  const coords = points.map((p, i) => {
    const x = i * step
    const y = height - ((p - min) / span) * (height - 4) - 2
    return [x, y] as const
  })
  const d = coords
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(' ')
  const [lastX, lastY] = coords[coords.length - 1]

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className="shrink-0"
    >
      <path
        d={d}
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle
        cx={lastX}
        cy={lastY}
        r={2.5}
        fill="var(--color-accent)"
        stroke="var(--color-panel)"
        strokeWidth={1.5}
      />
    </svg>
  )
}
