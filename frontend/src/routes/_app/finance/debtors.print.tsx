/** Print several accounts' statements as one document: stacked, each
 * starting its own page. Client-side only — no new backend endpoint; it
 * reuses the same statement the single-account print page uses. */
import { useEffect } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft, Printer } from 'lucide-react'

import { Button } from '#/components/ui/Button'
import { PrintPageSetup } from '#/features/billing/PrintPageSetup'
import { StatementView } from '#/features/billing/StatementView'
import { useStatement } from '#/features/billing/api'
import { reversedJournalIds } from '#/features/billing/statement'

interface DebtorsPrintSearch {
  /** Comma-separated account ids. */
  accounts: string
}

export const Route = createFileRoute('/_app/finance/debtors/print')({
  validateSearch: (s: Record<string, unknown>): DebtorsPrintSearch => ({
    accounts: typeof s.accounts === 'string' ? s.accounts : '',
  }),
  head: () => ({ meta: [{ title: 'Statements · doctr8' }] }),
  component: PrintPage,
})

function OneStatement({ accountId }: { accountId: string }) {
  const statement = useStatement(accountId, {})
  if (!statement.data) {
    return (
      <p className="py-6 text-center text-sm text-muted">
        Loading account {accountId}…
      </p>
    )
  }
  return (
    <div className="statement-page break-after-page">
      <StatementView
        statement={statement.data}
        hidden={reversedJournalIds(statement.data)}
      />
    </div>
  )
}

function PrintPage() {
  const search = Route.useSearch()
  const accountIds = search.accounts.split(',').filter(Boolean)
  const allLoaded = accountIds.length > 0
  useEffect(() => {
    if (!allLoaded) return
    const t = setTimeout(() => window.print(), 300)
    return () => clearTimeout(t)
  }, [allLoaded])

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="no-print flex items-center justify-between gap-3">
        <Link
          to="/finance"
          search={{ tab: 'debtors' }}
          className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted hover:text-text"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to debtors
        </Link>
        <Button variant="secondary" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Print or save as PDF
        </Button>
      </div>
      {accountIds.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted">
          No accounts chosen.
        </p>
      ) : (
        <>
          <PrintPageSetup practice="" label="Statements" />
          {accountIds.map((id) => (
            <OneStatement key={id} accountId={id} />
          ))}
        </>
      )}
    </div>
  )
}
