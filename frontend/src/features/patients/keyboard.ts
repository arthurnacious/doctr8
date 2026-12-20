/**
 * Row navigation for lists: which row index a key moves focus to. `j`/`k`
 * are power-mode synonyms for Down/Up; `powerModeOn` gates them so a plain
 * keypress on a focused row doesn't hijack the letters for everyone else.
 */
export function nextRowIndex(
  key: string,
  current: number,
  count: number,
  powerModeOn = false,
): number | null {
  if (count === 0) return null
  switch (key) {
    case 'ArrowDown':
      return Math.min(count - 1, current + 1)
    case 'ArrowUp':
      return Math.max(0, current - 1)
    case 'Home':
      return 0
    case 'End':
      return count - 1
    case 'j':
      return powerModeOn ? Math.min(count - 1, current + 1) : null
    case 'k':
      return powerModeOn ? Math.max(0, current - 1) : null
    default:
      return null
  }
}
