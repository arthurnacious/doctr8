/**
 * Submit several ready claims together. Each goes through the same single
 * -claim submit endpoint, in turn (it already re-validates as a safety net),
 * so one rejection doesn't stop the rest; the results are summarised after.
 */
import { useState } from 'react'

import { Button } from '#/components/ui/Button'
import { errorMessage } from '#/lib/api/errors'
import { useSubmitClaim } from './api'
import type { ClaimListItem } from './types'

interface Result {
  invoiceNo: number
  ok: boolean
  message: string
}

export function BatchSubmit({
  items,
  selected,
  onClear,
}: {
  items: ReadonlyArray<ClaimListItem>
  selected: ReadonlySet<string>
  onClear: () => void
}) {
  const submit = useSubmitClaim()
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<Array<Result> | null>(null)
  const count = selected.size
  if (count === 0 && !results) return null

  const run = async () => {
    setRunning(true)
    setResults(null)
    const out: Array<Result> = []
    for (const item of items) {
      if (!selected.has(item.id)) continue
      try {
        await submit.mutateAsync(item.id)
        out.push({ invoiceNo: item.invoice_no, ok: true, message: 'Submitted' })
      } catch (e) {
        out.push({
          invoiceNo: item.invoice_no,
          ok: false,
          message: errorMessage(e),
        })
      }
    }
    setResults(out)
    setRunning(false)
    onClear()
  }

  return (
    <section
      aria-label="Batch submit"
      className="flex flex-col gap-3 rounded-lg border border-border bg-panel p-4"
    >
      {count > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-text">
            {count} claim{count === 1 ? '' : 's'} selected
          </p>
          <Button busy={running} onClick={() => void run()}>
            Submit selected
          </Button>
          <Button variant="secondary" disabled={running} onClick={onClear}>
            Clear selection
          </Button>
        </div>
      )}
      {results && (
        <div role="status">
          <p className="mb-2 text-sm font-semibold text-text">
            {results.filter((r) => r.ok).length} of {results.length} submitted
          </p>
          <ul className="flex flex-col gap-1 text-sm">
            {results.map((r) => (
              <li
                key={r.invoiceNo}
                className={r.ok ? 'text-success' : 'text-danger'}
              >
                Invoice {r.invoiceNo}: {r.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
