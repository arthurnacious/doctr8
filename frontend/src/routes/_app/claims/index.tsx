import { useId, useMemo, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { Alert, TextField } from '#/components/ui/Field'
import { Button } from '#/components/ui/Button'
import { useProviders } from '#/features/billing/api'
import type { ClaimStatus } from '#/features/billing/types'
import { providerName } from '#/features/billing/invoice'
import { BatchSubmit } from '#/features/claims/BatchSubmit'
import { ClaimsTable } from '#/features/claims/ClaimsTable'
import { useClaimsSearch } from '#/features/claims/api'
import { useSchemes } from '#/features/patients/api'
import { errorMessage } from '#/lib/api/errors'
import { useSession } from '#/lib/auth/session'

type Tab = 'needs_attention' | 'in_progress' | 'paid'

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'needs_attention', label: 'Needs attention' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'paid', label: 'Paid' },
]

/** Tabs group the lifecycle into three questions staff actually ask; the
 * Status filter still offers every value, including 'reversed', which no
 * tab shows by default. */
const TAB_STATUSES: Record<Tab, ReadonlyArray<ClaimStatus>> = {
  needs_attention: ['draft', 'rejected', 'partly_paid'],
  in_progress: ['ready', 'submitted', 'acknowledged', 'accepted'],
  paid: ['paid'],
}

const STATUSES: Array<ClaimStatus> = [
  'draft',
  'ready',
  'submitted',
  'acknowledged',
  'accepted',
  'partly_paid',
  'paid',
  'rejected',
  'reversed',
]

interface ClaimsSearch {
  tab?: Tab
  status?: ClaimStatus
  scheme?: string
  practitioner?: string
  from?: string
  to?: string
  minAge?: number
  maxAge?: number
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TABS_IDS: Array<Tab> = ['needs_attention', 'in_progress', 'paid']

export const Route = createFileRoute('/_app/claims/')({
  validateSearch: (s: Record<string, unknown>): ClaimsSearch => {
    const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
    const int = (v: unknown) =>
      typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined
    return {
      tab: TABS_IDS.find((x) => x === s.tab),
      status: STATUSES.find((x) => x === s.status),
      scheme: str(s.scheme),
      practitioner: str(s.practitioner),
      from:
        str(s.from) && DATE.test(String(s.from)) ? String(s.from) : undefined,
      to: str(s.to) && DATE.test(String(s.to)) ? String(s.to) : undefined,
      minAge: int(s.minAge),
      maxAge: int(s.maxAge),
    }
  },
  head: () => ({ meta: [{ title: 'Claims · doctr8' }] }),
  component: ClaimsPage,
})

function ClaimsPage() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const session = useSession()
  const powerModeOn = session.status === 'signed_in' && session.user.power_mode
  const providers = useProviders()
  const schemes = useSchemes()
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const set = (next: Partial<ClaimsSearch>) =>
    void navigate({ search: (prev) => ({ ...prev, ...next }), replace: true })

  const activeTab: Tab = search.status
    ? inferTab(search.status)
    : (search.tab ?? 'needs_attention')

  const result = useClaimsSearch({
    status: search.status,
    schemeId: search.scheme,
    practitionerId: search.practitioner,
    from: search.from,
    to: search.to,
    minAge: search.minAge,
    maxAge: search.maxAge,
  })

  const items = useMemo(() => {
    const all = result.data ?? []
    if (search.status) return all
    return all.filter((c) => TAB_STATUSES[activeTab].includes(c.status))
  }, [result.data, search.status, activeTab])

  const schemeId = useId()
  const practitionerId = useId()
  const statusId = useId()
  const select =
    'block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text hover:border-border-strong'

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight text-text">
        Claims
      </h1>

      <div role="tablist" aria-label="Claim groups" className="flex gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={!search.status && activeTab === t.id}
            onClick={() => set({ tab: t.id, status: undefined })}
            className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
              !search.status && activeTab === t.id
                ? 'bg-accent-solid text-on-accent'
                : 'bg-card text-text hover:bg-raised'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        role="group"
        aria-label="Filter claims"
        className="grid gap-4 rounded-lg border border-border bg-panel p-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div>
          <label
            htmlFor={statusId}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Status
          </label>
          <select
            id={statusId}
            className={select}
            value={search.status ?? ''}
            onChange={(e) =>
              set({
                status: (e.target.value || undefined) as
                  ClaimStatus | undefined,
              })
            }
          >
            <option value="">Any</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor={schemeId}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Scheme
          </label>
          <select
            id={schemeId}
            className={select}
            value={search.scheme ?? ''}
            onChange={(e) => set({ scheme: e.target.value || undefined })}
          >
            <option value="">All schemes</option>
            {(schemes.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor={practitionerId}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Practitioner
          </label>
          <select
            id={practitionerId}
            className={select}
            value={search.practitioner ?? ''}
            onChange={(e) => set({ practitioner: e.target.value || undefined })}
          >
            <option value="">All practitioners</option>
            {(providers.data ?? [])
              .filter((p) => p.kind === 'practice')
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {providerName(p)}
                </option>
              ))}
          </select>
        </div>
        <TextField
          label="From"
          type="date"
          value={search.from ?? ''}
          onChange={(e) => set({ from: e.target.value || undefined })}
        />
        <TextField
          label="To"
          type="date"
          value={search.to ?? ''}
          onChange={(e) => set({ to: e.target.value || undefined })}
        />
        <TextField
          label="Min age"
          type="number"
          min={0}
          value={search.minAge ?? ''}
          onChange={(e) =>
            set({
              minAge: e.target.value ? Number(e.target.value) : undefined,
            })
          }
        />
        <TextField
          label="Max age"
          type="number"
          min={0}
          value={search.maxAge ?? ''}
          onChange={(e) =>
            set({
              maxAge: e.target.value ? Number(e.target.value) : undefined,
            })
          }
        />
      </div>

      {result.data && (
        <BatchSubmit
          items={items}
          selected={selected}
          onClear={() => setSelected(new Set())}
        />
      )}

      {result.isError ? (
        <div className="flex flex-col items-start gap-4">
          <Alert>{errorMessage(result.error)}</Alert>
          <Button variant="secondary" onClick={() => void result.refetch()}>
            Try again
          </Button>
        </div>
      ) : !result.data ? (
        <p className="py-12 text-center text-sm text-muted">Loading claims…</p>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-5 py-10 text-center text-sm text-muted">
          No claims match this view.
        </p>
      ) : (
        <section
          aria-label="Claims"
          className="rounded-lg border border-border bg-panel p-2 sm:p-4"
        >
          <ClaimsTable
            items={items}
            caption="Claims"
            powerModeOn={powerModeOn}
            selected={selected}
            onToggle={(id) =>
              setSelected((prev) => {
                const next = new Set(prev)
                if (next.has(id)) next.delete(id)
                else next.add(id)
                return next
              })
            }
            onOpen={(item) =>
              void navigate({
                to: '/claims/$claimId',
                params: { claimId: item.id },
              })
            }
          />
        </section>
      )}
    </div>
  )
}

function inferTab(status: ClaimStatus): Tab {
  for (const [tab, statuses] of Object.entries(TAB_STATUSES) as Array<
    [Tab, ReadonlyArray<ClaimStatus>]
  >) {
    if (statuses.includes(status)) return tab
  }
  return 'needs_attention'
}
