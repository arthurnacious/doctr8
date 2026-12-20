/**
 * Small subsequence fuzzy matcher: every character of the query must appear,
 * in order, somewhere in the text. No dependency pulled in for this.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase()
  if (!q) return 0
  const t = text.toLowerCase()
  let ti = 0
  let score = 0
  let consecutive = 0
  for (const ch of q) {
    const idx = t.indexOf(ch, ti)
    if (idx === -1) return null
    score += idx === ti ? 2 : 1
    consecutive = idx === ti ? consecutive + 1 : 0
    score += consecutive
    ti = idx + 1
  }
  const firstIdx = t.indexOf(q[0])
  score += Math.max(0, 10 - firstIdx)
  score -= t.length * 0.01
  return score
}

/** `items` whose `text()` fuzzy-matches `query`, best match first. Empty query keeps everything, in order. */
export function fuzzyFilter<T>(
  query: string,
  items: ReadonlyArray<T>,
  text: (item: T) => string,
): Array<T> {
  if (!query.trim()) return [...items]
  return items
    .map((item) => ({ item, score: fuzzyScore(query, text(item)) }))
    .filter((s): s is { item: T; score: number } => s.score !== null)
    .sort((a, b) => b.score - a.score)
    .map((s) => s.item)
}
