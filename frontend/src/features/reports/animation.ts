/**
 * Small, purposeful motion for the dashboard: numbers count up, bars draw
 * in. Every animation checks `prefers-reduced-motion` and renders the end
 * state immediately when it's set, rather than skipping decoration that
 * happens to also be motion.
 */
import { useEffect, useRef, useState } from 'react'

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return reduced
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3
}

/**
 * Animates from the previous value to `target` over `durationMs`. Renders
 * `target` immediately (no animation) on first mount, when motion is
 * reduced, or when `target` is undefined (nothing to show yet).
 */
export function useCountUp(
  target: number | undefined,
  durationMs = 600,
): number | undefined {
  const reduced = useReducedMotion()
  const [value, setValue] = useState(target)
  const from = useRef(target)
  const frame = useRef<number>(0)
  const mounted = useRef(false)

  useEffect(() => {
    if (target === undefined) return
    if (!mounted.current || reduced) {
      mounted.current = true
      from.current = target
      setValue(target)
      return
    }
    const start = from.current ?? target
    const startTime = performance.now()
    cancelAnimationFrame(frame.current)
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs)
      setValue(start + (target - start) * easeOutCubic(t))
      if (t < 1) frame.current = requestAnimationFrame(tick)
      else from.current = target
    }
    frame.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.current)
  }, [target, reduced, durationMs])

  return value
}
