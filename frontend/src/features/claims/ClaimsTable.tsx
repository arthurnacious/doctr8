/**
 * The practice-wide claims queue. One row is in the tab order at a time:
 * Up/Down (and, with power mode on, j/k) move between rows, Enter opens the
 * claim. A checkbox per row feeds batch submit when it's offered.
 */
import { claimLabel } from '../billing/invoice'
import { formatRand } from '../billing/money'
import { num, td, th } from '../billing/tables'
import { formatDate } from '../patients/format'
import { useRovingRows } from '#/lib/hooks/useRovingRows'
import type { ClaimListItem } from './types'

function age(dateOfBirth: string | null): string {
  if (!dateOfBirth) return '—'
  const dob = new Date(dateOfBirth)
  const today = new Date()
  let years = today.getFullYear() - dob.getFullYear()
  const beforeBirthday =
    today.getMonth() < dob.getMonth() ||
    (today.getMonth() === dob.getMonth() && today.getDate() < dob.getDate())
  if (beforeBirthday) years -= 1
  return String(years)
}

export function ClaimsTable({
  items,
  caption,
  onOpen,
  powerModeOn,
  selected,
  onToggle,
}: {
  items: ReadonlyArray<ClaimListItem>
  caption: string
  onOpen: (item: ClaimListItem) => void
  powerModeOn?: boolean
  /** Checkboxes shown, for batch submit, when given. */
  selected?: ReadonlySet<string>
  onToggle?: (id: string) => void
}) {
  const { current, registerRow, onKeyDown, setActive } = useRovingRows<
    ClaimListItem,
    HTMLTableRowElement
  >(items, onOpen, powerModeOn)
  const selectable = !!selected && !!onToggle

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[50rem] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-border">
          <tr>
            {selectable && (
              <th scope="col" className={th}>
                <span className="sr-only">Select</span>
              </th>
            )}
            <th scope="col" className={th}>
              Invoice
            </th>
            <th scope="col" className={th}>
              Patient
            </th>
            <th scope="col" className={`${th} hidden sm:table-cell`}>
              Age
            </th>
            <th scope="col" className={`${th} hidden md:table-cell`}>
              Doctor
            </th>
            <th scope="col" className={`${th} hidden md:table-cell`}>
              Scheme
            </th>
            <th scope="col" className={th}>
              Status
            </th>
            <th scope="col" className={`${th} hidden lg:table-cell`}>
              Date
            </th>
            <th scope="col" className={`${th} text-right`}>
              Claimed
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((c, index) => (
            <tr
              key={c.id}
              ref={registerRow(index)}
              tabIndex={index === current ? 0 : -1}
              onKeyDown={(e) => onKeyDown(e, index)}
              onFocus={() => setActive(index)}
              onClick={() => onOpen(c)}
              aria-label={`Open claim on invoice ${c.invoice_no}`}
              className="cursor-pointer border-b border-border last:border-0 hover:bg-raised focus-visible:bg-raised focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus)] focus-visible:outline-none"
            >
              {selectable && (
                <td className={td} onClick={(e) => e.stopPropagation()}>
                  {c.status === 'ready' && (
                    <input
                      type="checkbox"
                      aria-label={`Select claim on invoice ${c.invoice_no}`}
                      checked={selected.has(c.id)}
                      onChange={() => onToggle(c.id)}
                      className="size-4"
                    />
                  )}
                </td>
              )}
              <td className={`${td} py-3 font-semibold tabular-nums text-text`}>
                {c.invoice_no}
              </td>
              <td className={`${td} py-3 text-text`}>
                {c.patient.first_name} {c.patient.last_name}{' '}
                <span className="tabular-nums text-muted">
                  ({c.patient.dependant_code})
                </span>
              </td>
              <td
                className={`${td} hidden py-3 tabular-nums text-muted sm:table-cell`}
              >
                {age(c.patient.date_of_birth)}
              </td>
              <td className={`${td} hidden py-3 text-muted md:table-cell`}>
                {c.treating_provider}
              </td>
              <td className={`${td} hidden py-3 text-muted md:table-cell`}>
                {c.scheme_name ?? '—'}
              </td>
              <td className={`${td} py-3 text-text`}>{claimLabel(c.status)}</td>
              <td
                className={`${td} hidden whitespace-nowrap py-3 tabular-nums text-muted lg:table-cell`}
              >
                {formatDate(c.submitted_date ?? c.invoice_date)}
              </td>
              <td className={`${td} ${num} py-3 text-text`}>
                {formatRand(c.claimed_cents)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
