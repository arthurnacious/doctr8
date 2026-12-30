import { useRovingRows } from '#/lib/hooks/useRovingRows'
import { formatDate, listName, medicalAidLabel } from './format'
import type { PatientListItem } from './types'

interface Props {
  rows: ReadonlyArray<PatientListItem>
  onOpen: (row: PatientListItem) => void
  /** Accessible description, e.g. "Patients, 25 of 132". */
  caption: string
  powerModeOn?: boolean
}

/**
 * The patient table. One row is in the tab order at a time: Up/Down (and
 * Home/End) move between rows, Enter opens the file. Clicking a row opens
 * it too. With power mode on, j/k are synonyms for Down/Up.
 */
export function PatientTable({ rows, onOpen, caption, powerModeOn }: Props) {
  const { current, registerRow, onKeyDown, setActive } = useRovingRows<
    PatientListItem,
    HTMLTableRowElement
  >(rows, onOpen, powerModeOn)

  return (
    <div className="overflow-x-auto rounded-2xl border border-border">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-panel text-xs font-semibold text-muted">
          <tr>
            <th scope="col" className="px-4 py-3">
              File
            </th>
            <th scope="col" className="px-4 py-3">
              Name
            </th>
            <th scope="col" className="px-4 py-3">
              Dep.
            </th>
            <th scope="col" className="hidden px-4 py-3 sm:table-cell">
              Date of birth
            </th>
            <th scope="col" className="hidden px-4 py-3 lg:table-cell">
              ID number
            </th>
            <th scope="col" className="px-4 py-3">
              Medical aid
            </th>
            <th scope="col" className="hidden px-4 py-3 md:table-cell">
              Main member
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={r.patient_id}
              ref={registerRow(i)}
              tabIndex={i === current ? 0 : -1}
              onKeyDown={(e) => onKeyDown(e, i)}
              onFocus={() => setActive(i)}
              onClick={() => onOpen(r)}
              aria-label={`Open file ${r.account_no} for ${listName(r)}`}
              className={`h-12 cursor-pointer border-t border-border bg-page text-text transition-colors hover:bg-card focus-visible:outline-none ${i === current ? 'glow-active relative z-10 bg-card' : ''}`}
            >
              <td className="px-4 font-semibold tabular-nums">
                {r.account_no}
              </td>
              <td className="px-4">
                <span className="font-medium">{listName(r)}</span>
                {r.status === 'inactive' && (
                  <span className="ml-2 rounded-full border border-border-strong px-1.5 py-0.5 text-xs text-muted">
                    Inactive
                  </span>
                )}
              </td>
              <td className="px-4 tabular-nums">
                <span className="rounded-full bg-mint px-2 py-0.5 text-xs font-medium text-navy-text">
                  {r.dependant_code}
                </span>
              </td>
              <td className="hidden px-4 tabular-nums text-muted sm:table-cell">
                {formatDate(r.date_of_birth)}
              </td>
              <td className="hidden px-4 font-mono text-xs text-muted lg:table-cell">
                {r.id_number_masked ?? '—'}
              </td>
              <td className="px-4 text-muted">
                {medicalAidLabel(r.scheme_name, r.plan_name)}
              </td>
              <td className="hidden px-4 text-muted md:table-cell">
                {r.main_member ? listName(r.main_member) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
