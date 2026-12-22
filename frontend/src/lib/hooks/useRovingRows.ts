import { useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'

import { nextRowIndex } from './rowNav'

/**
 * Roving-tabindex keyboard navigation for a list of rows: one row is in the
 * tab order at a time, Up/Down/Home/End (and, with power mode on, j/k) move
 * between rows, and Enter activates the current one. Works for a `<tr>`, an
 * `<li>`, or any other focusable row element.
 */
export function useRovingRows<T, TElement extends HTMLElement = HTMLElement>(
  rows: ReadonlyArray<T>,
  onActivate: (row: T, index: number) => void,
  powerModeOn = false,
) {
  const [active, setActive] = useState(0)
  const rowRefs = useRef<Array<TElement | null>>([])
  const current = Math.min(active, Math.max(0, rows.length - 1))

  function registerRow(index: number) {
    return (el: TElement | null) => {
      rowRefs.current[index] = el
    }
  }

  function onKeyDown(e: KeyboardEvent<TElement>, index: number) {
    if (e.key === 'Enter') {
      e.preventDefault()
      onActivate(rows[index], index)
      return
    }
    const next = nextRowIndex(e.key, index, rows.length, powerModeOn)
    if (next === null) return
    e.preventDefault()
    setActive(next)
    rowRefs.current[next]?.focus()
  }

  return { current, registerRow, onKeyDown, setActive }
}
