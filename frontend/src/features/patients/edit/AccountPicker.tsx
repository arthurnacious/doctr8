import { useId, useState } from 'react'

import { Button } from '#/components/ui/Button'
import { TextField } from '#/components/ui/Field'
import { useDebouncedValue } from '#/lib/hooks/useDebouncedValue'
import { useAccountSearch } from '../api'
import { fullName } from '../format'
import type { MovedToAccount } from './model'

/**
 * Pick a file to move a patient onto, by searching for someone already on
 * it (by name, ID or file number) and choosing their file.
 */
export function AccountPicker({
  value,
  onChange,
  excludeAccountId,
  error,
}: {
  value: MovedToAccount | null
  onChange: (a: MovedToAccount | null) => void
  excludeAccountId: string
  error?: string
}) {
  const [query, setQuery] = useState('')
  const debounced = useDebouncedValue(query, 250)
  const results = useAccountSearch(debounced)
  const listId = useId()

  if (value) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
        <div>
          <p className="text-xs text-subtle">File to move them to</p>
          <p className="font-semibold text-text">{value.label}</p>
        </div>
        <Button variant="ghost" onClick={() => onChange(null)}>
          Choose another file
        </Button>
      </div>
    )
  }

  const items = (results.data?.items ?? []).filter(
    (p) => p.account_id !== excludeAccountId,
  )
  const byAccount = new Map(items.map((p) => [p.account_id, p]))

  return (
    <div className="flex flex-col gap-2">
      <TextField
        label="Search by someone already on that file"
        hint="Search by name, ID number or file number"
        type="search"
        value={query}
        autoComplete="off"
        spellCheck={false}
        error={error}
        aria-controls={listId}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul id={listId} aria-label="Matching files" className="flex flex-col gap-1">
        {debounced.trim().length >= 2 &&
          results.isSuccess &&
          byAccount.size === 0 && (
            <li className="px-1 text-sm text-muted">Nobody matches.</li>
          )}
        {[...byAccount.values()].map((p) => (
          <li key={p.account_id}>
            <button
              type="button"
              onClick={() =>
                onChange({
                  id: p.account_id,
                  account_no: p.account_no,
                  label: `File ${p.account_no} · ${fullName(p)}`,
                })
              }
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 text-left text-sm hover:border-border-strong hover:bg-raised"
            >
              <span className="font-medium text-text">{fullName(p)}</span>
              <span className="tabular-nums text-muted">
                File {p.account_no}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
