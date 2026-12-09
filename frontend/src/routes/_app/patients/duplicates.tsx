import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import { useDuplicates } from '#/features/patients/duplicates/api'
import { MergeGroupPanel } from '#/features/patients/duplicates/MergeGroupPanel'
import { fullName } from '#/features/patients/format'
import { errorMessage } from '#/lib/api/errors'
import { requirePermission } from '#/lib/auth/guards'
import type { DuplicateGroup } from '#/features/patients/types'

export const Route = createFileRoute('/_app/patients/duplicates')({
  beforeLoad: () => requirePermission({ anyOf: ['people.merge'] }),
  head: () => ({ meta: [{ title: 'Duplicate people · doctr8' }] }),
  component: DuplicatesPage,
})

const REASON_LABELS: Record<DuplicateGroup['reason'], string> = {
  same_id_number: 'Same ID number',
  same_name_and_dob: 'Same name and date of birth',
}

/** Stable across a refetch: the group is the same set of people. */
function groupKey(g: DuplicateGroup): string {
  return g.people
    .map((p) => p.id)
    .sort()
    .join(',')
}

function DuplicatesPage() {
  const duplicates = useDuplicates()
  const [reviewing, setReviewing] = useState<string | null>(null)

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-text">
          Duplicate people
        </h1>
        <p className="mt-1 text-sm text-muted">
          People who share an ID number, or a name and date of birth.
          Merging moves everything on a duplicate's files to the record you
          keep; the duplicate's own record stays, marked merged — nothing is
          deleted.
        </p>
      </header>

      {duplicates.isError ? (
        <div className="flex flex-col items-start gap-3">
          <Alert>{errorMessage(duplicates.error)}</Alert>
          <Button variant="secondary" onClick={() => void duplicates.refetch()}>
            Try again
          </Button>
        </div>
      ) : !duplicates.data ? (
        <p className="py-12 text-center text-sm text-muted">
          Looking for duplicates…
        </p>
      ) : duplicates.data.length === 0 ? (
        <div className="rounded-lg border border-border bg-panel px-6 py-10 text-center">
          <p className="font-semibold text-text">No duplicates found</p>
          <p className="mt-1 text-sm text-muted">
            Nobody in the practice currently shares an ID number, or a name
            and date of birth, with anyone else.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-4">
          {duplicates.data.map((g) => {
            const key = groupKey(g)
            return (
              <li
                key={key}
                className="rounded-lg border border-border bg-card"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div>
                    <p className="text-sm font-semibold text-text">
                      {REASON_LABELS[g.reason]}
                    </p>
                    <p className="text-sm text-muted">
                      {g.people.map(fullName).join(', ')}
                    </p>
                  </div>
                  {reviewing !== key && (
                    <Button
                      variant="secondary"
                      onClick={() => setReviewing(key)}
                    >
                      Review
                    </Button>
                  )}
                </div>
                {reviewing === key && (
                  <div className="border-t border-border px-5 py-5">
                    <MergeGroupPanel
                      group={g}
                      onDone={() => setReviewing(null)}
                    />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
