/** A small glowing teal ring: how much of the look-ahead window has passed. */
import type { CSSProperties } from 'react'

const SIZE = 64
const STROKE = 6
const RADIUS = (SIZE - STROKE) / 2
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export function CountdownRing({ fraction }: { fraction: number }) {
  const clamped = Math.min(1, Math.max(0, fraction))
  const offset = CIRCUMFERENCE * (1 - clamped)

  return (
    <svg
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="glow-active shrink-0 rounded-full"
      role="img"
      aria-label={`${Math.round(clamped * 100)}% of the way to this appointment`}
    >
      <circle
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={RADIUS}
        fill="none"
        stroke="var(--color-card-edge)"
        strokeWidth={STROKE}
      />
      <circle
        className="ring"
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={RADIUS}
        fill="none"
        stroke="var(--teal)"
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={offset}
        style={{ '--ring-from': CIRCUMFERENCE } as CSSProperties}
        transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
      />
    </svg>
  )
}
