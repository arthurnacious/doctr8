import { useRef } from 'react'
import {
  Link,
  createFileRoute,
  stripSearchParams,
  useNavigate,
} from '@tanstack/react-router'
import { Copy, Plus, Search } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Kbd } from '#/components/ui/Kbd'
import { Alert, TextField } from '#/components/ui/Field'
import { SegmentedControl } from '#/components/ui/SegmentedControl'
import { usePatientList } from '#/features/patients/api'
import { pageCount, pageSummary } from '#/features/patients/format'
import { useListQuery } from '#/features/patients/listQuery'
import { PatientTable } from '#/features/patients/PatientTable'
import { errorMessage } from '#/lib/api/errors'
import { useCan, useSession } from '#/lib/auth/session'
import { useDebouncedValue } from '#/lib/hooks/useDebouncedValue'
import { useShortcut, useShortcutScreen } from '#/lib/shortcuts/useShortcut'
import type { PatientListItem, StatusFilter } from '#/features/patients/types'

type PendingIntent = 'invoice' | 'payment'

interface ListSearch {
  status?: StatusFilter
  page?: number
  /** A create-shortcut's pending action, carried here until a file is opened. */
  intent?: PendingIntent
}

const DEFAULT_SEARCH = { status: 'active', page: 1 } as const

const INTENT_LABELS: Record<PendingIntent, string> = {
  invoice: 'Pick a patient to invoice.',
  payment: 'Pick a patient to record a payment for.',
}

export const Route = createFileRoute('/_app/patients/')({
  // Only the filter and page live in the URL; the search text may be a
  // name or ID number, so it stays in memory (features/patients/listQuery).
  validateSearch: (s: Record<string, unknown>): ListSearch => ({
    status:
      s.status === 'inactive' || s.status === 'all' ? s.status : undefined,
    page: Number(s.page) > 1 ? Math.floor(Number(s.page)) : undefined,
    intent:
      s.intent === 'invoice' || s.intent === 'payment' ? s.intent : undefined,
  }),
  // Keep URLs clean: defaults aren't written to the address bar.
  search: { middlewares: [stripSearchParams(DEFAULT_SEARCH)] },
  head: () => ({ meta: [{ title: 'Patients · doctr8' }] }),
  component: PatientList,
})

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'all', label: 'All' },
]

function PatientList() {
  const {
    status = DEFAULT_SEARCH.status,
    page = DEFAULT_SEARCH.page,
    intent,
  } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const [query, setQuery] = useListQuery()
  const canCreate = useCan('patients.manage')
  const canMerge = useCan('people.merge')
  const debounced = useDebouncedValue(query.trim(), 300)
  const list = usePatientList({ query: debounced, status, page })
  const session = useSession()
  const powerModeOn = session.status === 'signed_in' && session.user.power_mode
  const searchRef = useRef<HTMLInputElement>(null)

  useShortcutScreen('patients.list')
  useShortcut(
    {
      id: 'patients.focus-filter',
      keys: '/',
      label: 'Focus the filter',
      group: 'This screen',
      scope: { screen: 'patients.list' },
      powerModeOnly: true,
    },
    () => searchRef.current?.focus(),
  )

  const setSearch = (next: Partial<ListSearch>) =>
    void navigate({ search: (prev) => ({ ...prev, ...next }), replace: true })

  const openFile = (row: PatientListItem) =>
    void navigate({
      to: '/patients/file/$accountId',
      params: { accountId: row.account_id },
      search: intent
        ? { patient: row.patient_id, tab: 'billing', intent }
        : { patient: row.patient_id },
    })

  const clearIntent = () =>
    void navigate({
      search: (prev) => ({ ...prev, intent: undefined }),
      replace: true,
    })

  const data = list.data
  const pages = data ? pageCount(data.page_size, data.total) : 1

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-text">
          Patients
        </h1>
        <div className="flex gap-3">
          {canMerge && (
            <Link
              to="/patients/duplicates"
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-text hover:border-border-strong hover:bg-raised"
            >
              <Copy className="size-4" aria-hidden="true" />
              Find duplicates
            </Link>
          )}
          {canCreate && (
            <Link
              to="/patients/new"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent-solid px-4 text-sm font-semibold text-on-accent hover:bg-accent-solid-hover"
            >
              <Plus className="size-4" aria-hidden="true" />
              New file
              {powerModeOn && <Kbd keys="n p" tone="on-accent" />}
            </Link>
          )}
        </div>
      </header>

      {intent && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-panel px-4 py-3 text-sm"
        >
          <span className="text-text">{INTENT_LABELS[intent]}</span>
          <button
            type="button"
            onClick={clearIntent}
            className="font-medium text-muted hover:text-text"
          >
            Cancel
          </button>
        </div>
      )}

      <div className="flex flex-col gap-4 md:flex-row md:items-end">
        <TextField
          ref={searchRef}
          className="flex-1 [&_input]:min-h-14 [&_input]:rounded-full [&_input]:text-base"
          label="Search patients"
          hint="Name, file number, ID or passport number, or membership number"
          type="search"
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value)
            if (page !== 1) setSearch({ page: 1 })
          }}
          trailing={
            <Search className="mr-3 size-4 text-subtle" aria-hidden="true" />
          }
        />
        <div className="md:mb-7">
          <SegmentedControl
            legend="Show"
            name="status"
            options={STATUS_OPTIONS}
            value={status}
            onChange={(next) => setSearch({ status: next, page: 1 })}
          />
        </div>
      </div>

      {list.isError ? (
        <div className="flex flex-col items-start gap-3">
          <Alert>{errorMessage(list.error)}</Alert>
          <Button variant="secondary" onClick={() => void list.refetch()}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <p className="py-12 text-center text-sm text-muted">
          Loading patients…
        </p>
      ) : data.total === 0 ? (
        <EmptyList
          query={debounced}
          status={status}
          canCreate={canCreate}
          powerModeOn={powerModeOn}
        />
      ) : (
        <>
          <div className={list.isPlaceholderData ? 'opacity-60' : undefined}>
            <PatientTable
              rows={data.items}
              onOpen={openFile}
              caption="Patients"
              powerModeOn={powerModeOn}
            />
          </div>
          <nav
            aria-label="Pages"
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <p role="status" className="text-sm text-muted">
              {pageSummary(data.page, data.page_size, data.total)}
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setSearch({ page: page - 1 })}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={page >= pages}
                onClick={() => setSearch({ page: page + 1 })}
              >
                Next
              </Button>
            </div>
          </nav>
        </>
      )}
    </div>
  )
}

function EmptyList({
  query,
  status,
  canCreate,
  powerModeOn,
}: {
  query: string
  status: StatusFilter
  canCreate: boolean
  powerModeOn: boolean
}) {
  if (query) {
    return (
      <div className="rounded-2xl border border-border bg-panel px-6 py-10 text-center">
        <p className="font-semibold text-text">No patients match that search</p>
        <p className="mt-1 text-sm text-muted">
          Check the spelling, or search by file number, ID number or membership
          number instead.
        </p>
      </div>
    )
  }
  if (status === 'inactive') {
    return (
      <div className="rounded-2xl border border-border bg-panel px-6 py-10 text-center">
        <p className="font-semibold text-text">No inactive patients</p>
      </div>
    )
  }
  return (
    <div className="rounded-2xl border border-border bg-panel px-6 py-10">
      <p className="text-lg font-semibold text-text">No patients yet</p>
      <p className="mt-2 max-w-prose text-sm text-muted">
        Patients live on files. A file is the billing account: who pays, the
        medical aid if there is one, and everyone on it with their dependant
        code. Create the first file with New file: you'll enter the patient's
        details, who pays, and their medical aid or private billing.
      </p>
      {canCreate ? (
        <div className="mt-4">
          <Link
            to="/patients/new"
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent-solid px-4 text-sm font-semibold text-on-accent hover:bg-accent-solid-hover"
          >
            <Plus className="size-4" aria-hidden="true" />
            New file
            {powerModeOn && <Kbd keys="n p" tone="on-accent" />}
          </Link>
        </div>
      ) : (
        <p className="mt-2 max-w-prose text-sm text-subtle">
          You need permission to manage patients to create files. Ask a practice
          owner.
        </p>
      )}
    </div>
  )
}
