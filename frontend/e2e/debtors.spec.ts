// Practice B, with its own fresh accounts: never touches a count another
// spec checks on Practice A, and never reuses finance.spec's own fixtures.
import { expect, test } from '@playwright/test'

import { apiAs, signInAs } from './helpers'

/** Today's date in SA time: the backend rejects a `next_action_date`
 * before today, and SA (UTC+2) can be a calendar day ahead of UTC, so a
 * plain `new Date().toISOString()` sometimes submits "yesterday". */
function saTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg',
  }).format(new Date())
}

/** A private (no medical aid) account with one invoice for `cents`. */
async function privateDebtor(first: string, cents: number): Promise<string> {
  const { api, headers } = await apiAs('owner@e2e.test', 'Practice B')
  const providers = (await (
    await api.get('/providers', { headers })
  ).json()) as Array<{ id: string; last_name: string }>
  let doctor = providers.find((p) => p.last_name === 'Finance')
  if (!doctor) {
    const created = await api.post('/providers', {
      headers,
      data: {
        kind: 'practice',
        title: 'Dr',
        first_name: 'Finance',
        last_name: 'Finance',
        practice_number: '9988776',
        hpcsa_number: 'MP9988776',
      },
    })
    doctor = (await created.json()) as { id: string; last_name: string }
  }
  const centres = (await (
    await api.get('/service-centres', { headers })
  ).json()) as Array<{ id: string; name: string }>
  const rooms = centres.find((c) => c.name === 'Rooms')!
  const file = await api.post('/patient-files', {
    headers,
    data: {
      patients: [{ person: { new: { first_name: first, last_name: 'Debtline' } } }],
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
      lines: [{ tariff_code: '0190', unit_price_cents: cents, icd10_codes: ['J06.9'] }],
    },
  })
  if (!inv.ok()) throw new Error(`invoice: ${inv.status()} ${await inv.text()}`)
  await api.dispose()
  return f.id
}

test.describe('debtors', () => {
  test('list, bulk write-off, send statements and a follow-up', async ({ page }) => {
    await privateDebtor('Thulani', 3000)
    await privateDebtor('Zodwa', 60000)

    await signInAs(page, 'owner@e2e.test', '/finance?tab=debtors', 'Practice B')
    await expect(
      page.getByRole('tab', { name: 'Debtors' }),
    ).toHaveAttribute('aria-selected', 'true')

    const table = page.getByRole('table', { name: 'Debtors' })
    const rows = table.locator('tbody tr')
    const smallRow = rows.filter({ hasText: 'Thulani' })
    const largeRow = rows.filter({ hasText: 'Zodwa' })
    await expect(smallRow).toContainText(/R\s30\.00/)
    await expect(largeRow).toContainText(/R\s600\.00/)
    await expect(largeRow).toContainText('Never')

    await smallRow.getByRole('checkbox').check()
    await largeRow.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Write off small balances' }).click()
    await page.getByLabel('Reason').fill('Small balance clean-up')
    await page.getByRole('button', { name: 'Confirm write-off' }).click()
    await expect(
      page.getByText(
        "Wrote off 1; skipped 1: over the practice's write-off threshold.",
      ),
    ).toBeVisible()
    await expect(rows.filter({ hasText: 'Thulani' })).toHaveCount(0)

    await largeRow.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Send statements' }).click()
    await page
      .getByRole('button', { name: /Send statements to \d+ account/ })
      .click()
    await expect(page.getByText('Sent 1; failed 0.')).toBeVisible()
    await expect(largeRow).not.toContainText('Never')

    await largeRow.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Add follow-up' }).click()
    await page.getByLabel('Note').fill('Call about the outstanding balance')
    await page
      .getByLabel('Next action date')
      .fill(saTodayIso())
    await page
      .getByRole('button', { name: /Add follow-up to \d+ account/ })
      .click()

    const today = page.getByRole('heading', { name: /My follow-ups today/ })
    await expect(today).toBeVisible()
    await expect(
      page.getByText('Call about the outstanding balance'),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Mark done' }).click()
    await expect(today).toHaveCount(0)
  })
})
