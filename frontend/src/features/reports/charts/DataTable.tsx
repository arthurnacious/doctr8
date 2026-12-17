/** The WCAG-clean table twin every chart's "Table" view shows. */
export interface DataColumn<TRow> {
  key: string
  label: string
  align?: 'start' | 'end'
  render: (row: TRow) => string
}

export function DataTable<TRow>({
  caption,
  rowKey,
  columns,
  rows,
}: {
  caption: string
  rowKey: (row: TRow, i: number) => string
  columns: ReadonlyArray<DataColumn<TRow>>
  rows: ReadonlyArray<TRow>
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={`px-2 py-1.5 font-medium text-muted ${c.align === 'end' ? 'text-right' : 'text-left'}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr
              key={rowKey(row, i)}
              className="border-b border-border last:border-0"
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={`px-2 py-1.5 tabular-nums text-text ${c.align === 'end' ? 'text-right' : 'text-left'}`}
                >
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
