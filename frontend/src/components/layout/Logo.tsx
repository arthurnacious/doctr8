/**
 * The doctr8 mark: two people forming an infinity. Flat colours only, all
 * from the brand tokens (styles.css) so it already matches both themes —
 * the left loop and the right head are the iris accent, which is already a
 * different value per theme (dark mode's is lighter, for contrast against
 * a near-black page).
 *
 * The gap that makes the two loops read as interwoven is drawn by
 * stroking over the overlap in the background colour. It defaults to the
 * page colour (where both current placements sit); pass `background` when
 * the mark sits on something else, so the gap keeps matching what's
 * actually behind it.
 */
export function Logo({
  withWordmark = true,
  background = 'var(--color-page)',
}: {
  withWordmark?: boolean
  background?: string
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg viewBox="2 -1 60 40" className="h-8 w-12 shrink-0" role="img" aria-label="doctr8">
        <path
          d="M32.0,22.0 33.1,20.7 34.2,19.5 35.3,18.3 36.5,17.1 37.8,16.0 39.1,14.9 40.6,13.9 42.1,13.1 43.8,12.4 45.6,12.0 47.4,11.8 49.3,12.0 51.2,12.7 53.0,13.7 54.6,15.3 55.9,17.2 56.7,19.5 57.0,22.0 56.7,24.5 55.9,26.8 54.6,28.7 53.0,30.3 51.2,31.3 49.3,32.0 47.4,32.2 45.6,32.0 43.8,31.6 42.1,30.9 40.6,30.1 39.1,29.1 37.8,28.0 36.5,26.9 35.3,25.7 34.2,24.5 33.1,23.3 32.0,22.0"
          fill="none"
          stroke="var(--color-secondary)"
          strokeWidth="8.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M36.6,26.9 35.0,25.3 33.5,23.7 32.0,22.0 30.5,20.3 29.0,18.7 27.4,17.1"
          fill="none"
          stroke={background}
          strokeWidth="12.5"
        />
        <path
          d="M32.0,22.0 30.9,20.7 29.8,19.5 28.7,18.3 27.5,17.1 26.2,16.0 24.9,14.9 23.4,13.9 21.9,13.1 20.2,12.4 18.4,12.0 16.6,11.8 14.7,12.0 12.8,12.7 11.0,13.7 9.4,15.3 8.1,17.2 7.3,19.5 7.0,22.0 7.3,24.5 8.1,26.8 9.4,28.7 11.0,30.3 12.8,31.3 14.7,32.0 16.6,32.2 18.4,32.0 20.2,31.6 21.9,30.9 23.4,30.1 24.9,29.1 26.2,28.0 27.5,26.9 28.7,25.7 29.8,24.5 30.9,23.3 32.0,22.0"
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth="8.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="17" cy="4.5" r="5.6" fill="var(--color-coral)" />
        <circle cx="47" cy="4.5" r="5.6" fill="var(--color-accent)" />
      </svg>
      {withWordmark && (
        <span
          aria-hidden="true"
          className="text-lg text-text"
          style={{ fontWeight: 700, letterSpacing: '-0.03em' }}
        >
          doctr8
        </span>
      )}
    </span>
  )
}
