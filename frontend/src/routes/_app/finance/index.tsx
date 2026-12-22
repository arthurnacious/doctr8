import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { CashupTab } from '#/features/finance/CashupTab'
import { DebtorsTab } from '#/features/finance/DebtorsTab'
import { LedgerTab } from '#/features/finance/LedgerTab'
import { PaymentsTab } from '#/features/finance/PaymentsTab'
import { RefundsTab } from '#/features/finance/RefundsTab'
import { RemittancesTab } from '#/features/finance/RemittancesTab'
import type { DebtorsSearch } from '#/features/finance/DebtorsTab'

type Tab =
  | 'remittances'
  | 'payments'
  | 'refunds'
  | 'debtors'
  | 'cashup'
  | 'ledger'
const TAB_IDS: Array<Tab> = [
  'remittances',
  'payments',
  'refunds',
  'debtors',
  'cashup',
  'ledger',
]

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'remittances', label: 'Remittances' },
  { id: 'payments', label: 'Payments' },
  { id: 'refunds', label: 'Refunds' },
  { id: 'debtors', label: 'Debtors' },
  { id: 'cashup', label: 'Cash-up & Banking' },
  { id: 'ledger', label: 'Ledger' },
]

interface FinanceSearch extends DebtorsSearch {
  tab?: Tab
}

export const Route = createFileRoute('/_app/finance/')({
  validateSearch: (s: Record<string, unknown>): FinanceSearch => ({
    tab: TAB_IDS.find((x) => x === s.tab),
    bucket:
      typeof s.bucket === 'number' && s.bucket >= 0 && s.bucket <= 6
        ? s.bucket
        : undefined,
    scheme: typeof s.scheme === 'string' ? s.scheme : undefined,
    patientOnly: s.patientOnly === true ? true : undefined,
  }),
  head: () => ({ meta: [{ title: 'Finance · doctr8' }] }),
  component: FinancePage,
})

function FinancePage() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const activeTab = search.tab ?? 'remittances'

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight text-text">
        Finance
      </h1>

      <div role="tablist" aria-label="Finance sections" className="flex gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={activeTab === t.id}
            onClick={() =>
              void navigate({ search: { tab: t.id }, replace: true })
            }
            className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
              activeTab === t.id
                ? 'bg-accent-solid text-on-accent'
                : 'bg-card text-text hover:bg-raised'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'remittances' && <RemittancesTab />}
      {activeTab === 'payments' && <PaymentsTab />}
      {activeTab === 'refunds' && <RefundsTab />}
      {activeTab === 'debtors' && (
        <DebtorsTab
          search={{
            bucket: search.bucket,
            scheme: search.scheme,
            patientOnly: search.patientOnly,
          }}
          onSearchChange={(next) =>
            void navigate({ search: { ...search, ...next }, replace: true })
          }
        />
      )}
      {activeTab === 'cashup' && <CashupTab />}
      {activeTab === 'ledger' && <LedgerTab />}
    </div>
  )
}
