import { useEffect, useRef, useState } from 'react'

import { usePrefersReducedMotion } from '#/lib/theme'

export function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3
}

/**
 * A stat number that counts from its previous value to `value` over
 * `durationMs`, ease-out. Jumps straight to `value` with reduced motion,
 * or on first mount (only a *change* animates, not the initial render).
 */
export function useCountUp(value: number, durationMs = 1400): number {
  const [displayed, setDisplayed] = useState(value)
  const reducedMotion = usePrefersReducedMotion()
  const mounted = useRef(false)
  const raf = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true
      setDisplayed(value)
      return
    }
    if (reducedMotion) {
      setDisplayed(value)
      return
    }
    const from = displayed
    const delta = value - from
    if (delta === 0) return
    const start = performance.now()
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / durationMs)
      setDisplayed(Math.round(from + delta * easeOutCubic(p)))
      if (p < 1) raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
    return () => {
      if (raf.current !== undefined) cancelAnimationFrame(raf.current)
    }
    // `displayed` is intentionally not a dependency: it's the animation's
    // own start point, read once when `value` changes, not on every frame.
  }, [value, reducedMotion, durationMs])

  return displayed
}
