/** Practice-wide debtors: ageing list, bulk send/write-off/follow-up, a
 * "my follow-ups today" queue, and the practice's write-off threshold. */
import { useId, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Printer } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import { num, td, th } from '#/features/billing/tables'
import { formatRand } from '#/features/billing/money'
import { formatDate } from '#/features/patients/format'
import { useCan, useSession } from '#/lib/auth/session'
import { useRovingRows } from '#/lib/hooks/useRovingRows'
import {
  useBillingSettings,
  useBulkCreateFollowUps,
  useBulkSendStatements,
  useBulkWriteOff,
  useDebtors,
  useFollowUpsToday,
  useMarkFollowUpDone,
  useUpdateWriteOffThreshold,
} from './api'
import { errorMessage } from '#/lib/api/errors'
import type { DebtorRow, DebtorsFilter } from './types'

export interface DebtorsSearch {
  bucket?: number
  scheme?: string
  patientOnly?: boolean
}

function agedLabel(row: DebtorRow): string {
  for (let i = row.bands.length - 1; i >= 0; i -= 1) {
    if (row.medical_aid_bands[i] !== 0 || row.patient_bands[i] !== 0) {
      return row.bands[i]
    }
  }
  return row.bands[0]
}

function ThresholdSetting() {
  const settings = useBillingSettings()
  const update = useUpdateWriteOffThreshold()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const canManage = useCan('practice.manage')

  if (!settings.data) return null
  if (!canManage) {
    return (
      <p className="text-sm text-muted">
        Small balances up to{' '}
        {formatRand(settings.data.small_balance_write_off_threshold_cents)}{' '}
        qualify for bulk write-off.
      </p>
    )
  }
  return editing ? (
    <div className="flex flex-wrap items-end gap-3">
      <TextField
        label="Write-off threshold (R)"
        inputMode="decimal"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button
        busy={update.isPending}
        onClick={() => {
          const cents = Math.round(Number(value) * 100)
          if (!Number.isFinite(cents) || cents < 0) return
          update.mutate(cents, { onSuccess: () => setEditing(false) })
        }}
      >
        Save
      </Button>
      <Button variant="secondary" onClick={() => setEditing(false)}>
        Cancel
      </Button>
      {update.error && <Alert>{errorMessage(update.error)}</Alert>}
    </div>
  ) : (
    <p className="text-sm text-muted">
      Small balances up to{' '}
      <span className="font-semibold text-text">
        {formatRand(settings.data.small_balance_write_off_threshold_cents)}
      </span>{' '}
      qualify for bulk write-off.{' '}
      <button
        type="button"
        onClick={() => {
          setValue(
            (settings.data.small_balance_write_off_threshold_cents / 100).toFixed(2),
          )
          setEditing(true)
        }}
        className="font-medium text-accent-text underline underline-offset-4"
      >
        Change
      </button>
    </p>
  )
}

function FollowUpsToday() {
  const followUps = useFollowUpsToday()
  const markDone = useMarkFollowUpDone()
  if (!followUps.data || followUps.data.length === 0) return null
  return (
    <div className="rounded-lg border border-border bg-panel p-4">
      <h2 className="mb-2 text-sm font-semibold text-text">
        My follow-ups today ({followUps.data.length})
      </h2>
      <ul className="flex flex-col gap-2">
        {followUps.data.map((f) => (
          <li
            key={f.id}
            className="flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <span className="text-text">
              {f.guarantor_name}{' '}
              <span className="tabular-nums text-muted">
                (#{f.account_no})
              </span>{' '}
              — {f.note}
            </span>
            <Button
              variant="secondary"
              busy={markDone.isPending}
              onClick={() => markDone.mutate(f.id)}
            >
              Mark done
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function DebtorsTab({
  search,
  onSearchChange,
}: {
  search: DebtorsSearch
  onSearchChange: (next: DebtorsSearch) => void
}) {
  const navigate = useNavigate()
  const session = useSession()
  const myUserId = session.status === 'signed_in' ? session.user.id : undefined
  const canWriteOff = useCan('journals.manage')
  const canManageDebtors = useCan('debtors.manage')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [panel, setPanel] = useState<'write-off' | 'statements' | 'follow-up' | null>(null)
  const [notes, setNotes] = useState('')
  const [followUpNote, setFollowUpNote] = useState('')
  const [followUpDate, setFollowUpDate] = useState('')
  const schemeId = useId()
  const bucketId = useId()

  const filter: DebtorsFilter = useMemo(
    () => ({
      ageingBucket: search.bucket,
      schemeId: search.scheme,
      patientPortionOnly: search.patientOnly,
    }),
    [search.bucket, search.scheme, search.patientOnly],
  )
  const debtors = useDebtors(filter)
  const writeOff = useBulkWriteOff()
  const sendStatements = useBulkSendStatements()
  const bulkFollowUp = useBulkCreateFollowUps()

  const rows = debtors.data?.items ?? []
  const { current, registerRow, onKeyDown, setActive } = useRovingRows<
    DebtorRow,
    HTMLTableRowElement
  >(rows, () => undefined)

  const schemes = useMemo(() => {
    const seen = new Map<string, string>()
    for (const r of rows) if (r.scheme_id && r.scheme_name) seen.set(r.scheme_id, r.scheme_name)
    return [...seen.entries()]
  }, [rows])

  function toggle(accountId: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(accountId)) next.delete(accountId)
      else next.add(accountId)
      return next
    })
  }

  function closePanel() {
    setPanel(null)
    setNotes('')
    setFollowUpNote('')
    setFollowUpDate('')
  }

  return (
    <div className="flex flex-col gap-4">
      <FollowUpsToday />
      <ThresholdSetting />

      <div
        role="group"
        aria-label="Filter debtors"
        className="grid gap-4 rounded-lg border border-border bg-panel p-4 sm:grid-cols-3"
      >
        <div>
          <label
            htmlFor={bucketId}
            className="mb-1.5 block text-sm font-medium text-text"
          >
            Ageing bucket
          </label>
          <select
            id={bucketId}
            value={search.bucket ?? ''}
            onChange={(e) =>
              onSearchChange({
                ...search,
                bucket: e.target.value ? Number(e.target.value) : undefined,
              })
            }
            className="block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text"
          >
            <option value="">Any</option>
            {(debtors.data?.items[0]?.bands ?? [
              'current',
              '30',
              '60',
              '90',
              '120',
              '150',
              '180+',
            ]).map((label, i) => (
              <option key={label} value={i}>
                {label}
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
            value={search.scheme ?? ''}
            onChange={(e) =>
              onSearchChange({ ...search, scheme: e.target.value || undefined })
            }
            className="block min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-text"
          >
            <option value="">Any</option>
            {schemes.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <label className="flex min-h-11 items-end gap-2 pb-2 text-sm text-text">
          <input
            type="checkbox"
            checked={search.patientOnly ?? false}
            onChange={(e) =>
              onSearchChange({
                ...search,
                patientOnly: e.target.checked || undefined,
              })
            }
            className="size-5 accent-[var(--color-accent)]"
          />
          Patient portion only
        </label>
      </div>

      {selected.size > 0 && (
        <div
          role="group"
          aria-label="Bulk actions"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-border-strong bg-card p-3"
        >
          <span className="text-sm font-medium text-text">
            {selected.size} selected
          </span>
          <Button
            variant="secondary"
            onClick={() =>
              void navigate({
                to: '/finance/debtors/print',
                search: { accounts: [...selected].join(',') },
              })
            }
          >
            <Printer className="size-4" aria-hidden="true" />
            Print statements
          </Button>
          {canManageDebtors && (
            <Button variant="secondary" onClick={() => setPanel('statements')}>
              Send statements
            </Button>
          )}
          {canWriteOff && (
            <Button variant="secondary" onClick={() => setPanel('write-off')}>
              Write off small balances
            </Button>
          )}
          {canManageDebtors && (
            <Button variant="secondary" onClick={() => setPanel('follow-up')}>
              Add follow-up
            </Button>
          )}
          <Button variant="secondary" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      {panel === 'write-off' && (
        <div className="flex flex-col gap-3 rounded-lg border border-border-strong bg-card p-4">
          <TextField
            label="Reason"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          {writeOff.error && <Alert>{errorMessage(writeOff.error)}</Alert>}
          {writeOff.data && (
            <p className="text-sm text-muted">
              Wrote off {writeOff.data.written_off.length}; skipped{' '}
              {writeOff.data.skipped.length}
              {writeOff.data.skipped.length > 0 &&
                `: ${writeOff.data.skipped.map((s) => s.reason).join(', ')}`}
              .
            </p>
          )}
          <div className="flex gap-3">
            <Button
              busy={writeOff.isPending}
              disabled={!notes.trim()}
              onClick={() =>
                writeOff.mutate(
                  { account_ids: [...selected], notes },
                  { onSuccess: () => setSelected(new Set()) },
                )
              }
            >
              Confirm write-off
            </Button>
            <Button variant="secondary" onClick={closePanel}>
              Close
            </Button>
          </div>
        </div>
      )}

      {panel === 'statements' && (
        <div className="flex flex-col gap-3 rounded-lg border border-border-strong bg-card p-4">
          {sendStatements.error && (
            <Alert>{errorMessage(sendStatements.error)}</Alert>
          )}
          {sendStatements.data && (
            <p className="text-sm text-muted">
              Sent {sendStatements.data.sent.length}; failed{' '}
              {sendStatements.data.failed.length}.
            </p>
          )}
          <div className="flex gap-3">
            <Button
              busy={sendStatements.isPending}
              onClick={() =>
                sendStatements.mutate([...selected], {
                  onSuccess: () => setSelected(new Set()),
                })
              }
            >
              Send statements to {selected.size} account(s)
            </Button>
            <Button variant="secondary" onClick={closePanel}>
              Close
            </Button>
          </div>
        </div>
      )}

      {panel === 'follow-up' && (
        <div className="flex flex-col gap-3 rounded-lg border border-border-strong bg-card p-4">
          <TextField
            label="Note"
            value={followUpNote}
            onChange={(e) => setFollowUpNote(e.target.value)}
          />
          <TextField
            label="Next action date"
            type="date"
            value={followUpDate}
            onChange={(e) => setFollowUpDate(e.target.value)}
          />
          <p className="text-sm text-muted">Assigned to you.</p>
          {bulkFollowUp.error && <Alert>{errorMessage(bulkFollowUp.error)}</Alert>}
          <div className="flex gap-3">
            <Button
              busy={bulkFollowUp.isPending}
              disabled={!followUpNote.trim() || !followUpDate}
              onClick={() =>
                bulkFollowUp.mutate(
                  {
                    account_ids: [...selected],
                    note: followUpNote,
                    next_action_date: followUpDate,
                    assigned_to: myUserId,
                  },
                  {
                    onSuccess: () => {
                      closePanel()
                      setSelected(new Set())
                    },
                  },
                )
              }
            >
              Add follow-up to {selected.size} account(s)
            </Button>
            <Button variant="secondary" onClick={closePanel}>
              Close
            </Button>
          </div>
        </div>
      )}

      {!debtors.data ? (
        <p className="py-12 text-center text-sm text-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-border bg-panel px-5 py-10 text-center text-sm text-muted">
          No debtors match this view.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-panel p-2 sm:p-4">
          <table className="w-full min-w-[56rem] text-sm">
            <caption className="sr-only">Debtors</caption>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={th}>
                  <span className="sr-only">Select</span>
                </th>
                <th scope="col" className={th}>
                  Account
                </th>
                <th scope="col" className={`${th} hidden md:table-cell`}>
                  Scheme
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Medical aid
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Patient
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Total
                </th>
                <th scope="col" className={th}>
                  Aged
                </th>
                <th scope="col" className={`${th} hidden lg:table-cell`}>
                  Last statement
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, index) => (
                <tr
                  key={r.account_id}
                  ref={registerRow(index)}
                  tabIndex={index === current ? 0 : -1}
                  onKeyDown={(e) => onKeyDown(e, index)}
                  onFocus={() => setActive(index)}
                  aria-label={`Debtor account ${r.account_no}`}
                  className="border-b border-border last:border-0 focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none"
                >
                  <td className={td}>
                    <input
                      type="checkbox"
                      checked={selected.has(r.account_id)}
                      onChange={() => toggle(r.account_id)}
                      aria-label={`Select account ${r.account_no}`}
                      className="size-5 accent-[var(--color-accent)]"
                    />
                  </td>
                  <td className={`${td} py-3 text-text`}>
                    {r.guarantor_name}{' '}
                    <span className="tabular-nums text-muted">
                      (#{r.account_no})
                    </span>
                  </td>
                  <td className={`${td} hidden py-3 text-muted md:table-cell`}>
                    {r.scheme_name ?? '—'}
                  </td>
                  <td className={`${td} ${num} py-3 text-text`}>
                    {formatRand(r.medical_aid_cents)}
                  </td>
                  <td className={`${td} ${num} py-3 text-text`}>
                    {formatRand(r.patient_cents)}
                  </td>
                  <td className={`${td} ${num} py-3 font-semibold text-text`}>
                    {formatRand(r.total_cents)}
                  </td>
                  <td className={`${td} py-3 text-muted`}>{agedLabel(r)}</td>
                  <td
                    className={`${td} hidden py-3 text-muted lg:table-cell`}
                  >
                    {r.last_statement_at
                      ? formatDate(r.last_statement_at)
                      : 'Never'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
