// Practice B, with its own fresh account: never touches a count another
// spec checks on Practice A, and the write-off amount is unique enough
// (R120.00) to stand out in the period's reports regardless of what else
// has posted in Practice B before it.
import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'

import { apiAs, signInAs } from './helpers'

async function ensureDoctor(
  api: APIRequestContext,
  headers: Record<string, string>,
): Promise<{ id: string }> {
  const existing = (await (
    await api.get('/providers', { headers })
  ).json()) as Array<{ id: string; last_name: string }>
  const found = existing.find((p) => p.last_name === 'Ledger')
  if (found) return found
  const created = await api.post('/providers', {
    headers,
    data: {
      kind: 'practice',
      title: 'Dr',
      first_name: 'Ledger',
      last_name: 'Ledger',
      practice_number: '9988001',
      hpcsa_number: 'MP9988001',
    },
  })
  return (await created.json()) as { id: string }
}

/** A private invoice for R520.00, paid R400.00, with the remaining R120.00
 * written off -- so the ledger's reports have an invoice, a payment and a
 * journal to show, and the account nets to zero owed. */
async function invoicedPaidAndWrittenOff(first: string): Promise<void> {
  const { api, headers } = await apiAs('owner@e2e.test', 'Practice B')
  const get = async <T>(path: string) =>
    (await (await api.get(path, { headers })).json()) as T
  const doctor = await ensureDoctor(api, headers)
  const rooms = (
    await get<Array<{ id: string; name: string }>>('/service-centres')
  ).find((c) => c.name === 'Rooms')!
  const file = await api.post('/patient-files', {
    headers,
    data: {
      patients: [{ person: { new: { first_name: first, last_name: 'Ledgerline' } } }],
      guarantor: { patient: 0 },
    },
  })
  const f = (await file.json()) as {
    id: string
    patients: Array<{ patient_id: string }>
  }
  const inv = await api.post('/invoices', {
    headers,
    data: {
      account_id: f.id,
      patient_id: f.patients[0].patient_id,
      treating_provider_id: doctor.id,
      service_centre_id: rooms.id,
      lines: [
        { tariff_code: '0190', unit_price_cents: 52000, icd10_codes: ['J06.9'] },
      ],
    },
  })
  if (!inv.ok()) throw new Error(`invoice: ${inv.status()} ${await inv.text()}`)
  const pay = await api.post('/payments', {
    headers,
    data: { account_id: f.id, method: 'cash', amount_cents: 40000 },
  })
  if (!pay.ok()) throw new Error(`payment: ${pay.status()} ${await pay.text()}`)
  const reasons = await get<Array<{ id: string; code: string }>>(
    '/journal-reason-types',
  )
  const writeOff = reasons.find((r) => r.code === 'small_balance_write_off')!
  const journal = await api.post('/journals', {
    headers,
    data: {
      account_id: f.id,
      reason_type_id: writeOff.id,
      notes: 'Ledger spec write-off',
      entries: [{ bucket: 'patient', amount_cents: -12000 }],
    },
  })
  if (!journal.ok()) throw new Error(`journal: ${journal.status()} ${await journal.text()}`)
  await api.dispose()
}

/** The last day of the month before this one: always a real, already-past
 * period, so closing it in the test never collides with "closing today". */
function priorMonthEndIso(): string {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), 0).toLocaleDateString('en-CA')
}

test.describe('ledger', () => {
  test('balance check, reports and month-end close', async ({ page }) => {
    await invoicedPaidAndWrittenOff('Palesa')

    await signInAs(page, 'owner@e2e.test', '/finance?tab=ledger', 'Practice B')
    await expect(page.getByRole('tab', { name: 'Ledger' })).toHaveAttribute(
      'aria-selected',
      'true',
    )

    await expect(page.getByText(/All balanced/)).toBeVisible()

    const kinds = page.getByRole('table', { name: 'Transaction totals by kind' })
    await expect(kinds).toContainText('invoice')
    await expect(kinds).toContainText('patient_payment')
    await expect(kinds).toContainText('journal')

    await expect(page.getByText('Owed by patients')).toBeVisible()

    const adjustments = page.getByRole('table', {
      name: 'Adjustments in this period',
    })
    await expect(adjustments).toContainText('Small balance write-off')
    await expect(adjustments).toContainText(/R\s120\.00/)

    const journal = page.getByRole('table', {
      name: 'Every transaction posted in this period',
    })
    await expect(journal).toContainText(/R\s520\.00/)
    await expect(journal).toContainText(/R\s400\.00/)

    const periodEnd = priorMonthEndIso()
    const periodEndLabel = new Intl.DateTimeFormat('en-ZA', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${periodEnd}T00:00:00Z`))
    await page.getByLabel('Close through (last day of month)').fill(periodEnd)
    await page.getByRole('button', { name: 'Close period' }).click()
    await expect(
      page.getByText(new RegExp(`Closed through ${periodEndLabel}`)),
    ).toBeVisible()

    // Closing the same period again is rejected (it's already closed).
    await page.getByLabel('Close through (last day of month)').fill(periodEnd)
    await page.getByRole('button', { name: 'Close period' }).click()
    await expect(page.getByText(/already closed/)).toBeVisible()
  })
})
