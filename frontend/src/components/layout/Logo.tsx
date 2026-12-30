/**
 * The D8 mark: a navy D with a teal 8 overlapping its right side, a small
 * plus cut into the 8's waist. The cutouts are a real SVG mask (not a
 * stroke drawn in the background colour), so the mark works unchanged on
 * any surface.
 *
 * Colours come from `--logo-d` / `--logo-8` (styles.css): navy D / teal 8
 * in light mode, near-white D / soft teal 8 in dark mode and anywhere on a
 * navy surface regardless of theme (apply the `.on-navy` class to an
 * ancestor, e.g. the sidebar).
 */
import { useId } from 'react'

const SIZES = {
  sm: 'h-8 w-11',
  lg: 'h-16 w-[88px]',
} as const

export function Logo({
  withWordmark = true,
  size = 'sm',
  className = '',
}: {
  withWordmark?: boolean
  size?: keyof typeof SIZES
  className?: string
}) {
  const maskId = useId()
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        viewBox="0 0 230 170"
        className={`${SIZES[size]} shrink-0`}
        role="img"
        aria-label={withWordmark ? undefined : 'doctr8'}
        aria-hidden={withWordmark ? true : undefined}
      >
        <path
          d="M10,0 H66 A85,85 0 0 1 66,170 H10 A10,10 0 0 1 0,160 V10 A10,10 0 0 1 10,0 Z M30,30 V140 H66 A55,55 0 0 0 66,30 Z"
          fill="var(--logo-d)"
          fillRule="evenodd"
        />
        <mask id={maskId}>
          <rect width="230" height="170" fill="#fff" />
          <ellipse cx="170" cy="48" rx="23" ry="24" fill="#000" />
          <ellipse cx="170" cy="121" rx="28" ry="26" fill="#000" />
          <path
            d="M170,77 V97 M160,87 H180"
            stroke="#000"
            strokeWidth="9"
            strokeLinecap="round"
          />
        </mask>
        <g mask={`url(#${maskId})`} fill="var(--logo-8)">
          <ellipse cx="170" cy="48" rx="48" ry="48" />
          <ellipse cx="170" cy="120" rx="56" ry="50" />
        </g>
      </svg>
      {withWordmark && (
        <span
          aria-hidden="true"
          className="text-lg"
          style={{ fontWeight: 600, letterSpacing: '-0.02em' }}
        >
          doctr8
        </span>
      )}
    </span>
  )
}
