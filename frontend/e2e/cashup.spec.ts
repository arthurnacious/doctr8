// Practice B, with its own fresh account and location: never touches a
// count another spec checks on Practice A, and never reuses finance.spec's
// or debtors.spec's own fixtures.
import { expect, test } from '@playwright/test'

import { apiAs, signInAs } from './helpers'

async function ensureLocation(): Promise<{ id: string; name: string }> {
  const { api, headers } = await apiAs('owner@e2e.test', 'Practice B')
  const existing = (await (
    await api.get('/locations', { headers })
  ).json()) as Array<{ id: string; name: string }>
  const found = existing.find((l) => l.name === 'Cashup Spec Rooms')
  const location =
    found ??
    ((await (
      await api.post('/locations', {
        headers,
        data: { name: 'Cashup Spec Rooms' },
      })
    ).json()) as { id: string; name: string })
  await api.dispose()
  return location
}

/** A private account with one cash payment at `locationId`, today. */
async function cashPaymentAt(
  first: string,
  locationId: string,
  cents: number,
  reference: string,
): Promise<void> {
  const { api, headers } = await apiAs('owner@e2e.test', 'Practice B')
  const file = await api.post('/patient-files', {
    headers,
    data: {
      patients: [{ person: { new: { first_name: first, last_name: 'Tillman' } } }],
      guarantor: { patient: 0 },
    },
  })
  const f = (await file.json()) as { id: string }
  const pay = await api.post('/payments', {
    headers,
    data: {
      account_id: f.id,
      method: 'cash',
      amount_cents: cents,
      reference,
      location_id: locationId,
    },
  })
  if (!pay.ok()) throw new Error(`payment: ${pay.status()} ${await pay.text()}`)
  await api.dispose()
}

test.describe('cash-up and banking', () => {
  test('expected totals, closing the till, and a bank import', async ({ page }) => {
    const location = await ensureLocation()
    const reference = `CASHUP-SPEC-${Date.now()}`
    await cashPaymentAt('Nomvula', location.id, 18000, reference)

    await signInAs(page, 'owner@e2e.test', '/finance?tab=cashup', 'Practice B')
    await expect(
      page.getByRole('tab', { name: 'Cash-up & Banking' }),
    ).toHaveAttribute('aria-selected', 'true')

    await page.getByLabel('Location').selectOption({ label: location.name })
    await expect(page.getByText('Expected cash')).toBeVisible()
    await expect(page.getByText(/R\s180\.00/)).toBeVisible()

    await page.getByLabel('Counted cash (R)').fill('180.00')
    await page.getByLabel('Counted card (R)').fill('0.00')
    await page.getByLabel('Counted EFT (R)').fill('0.00')
    await page.getByRole('button', { name: 'Close cash-up' }).click()
    await expect(page.getByText(/variance R\s0\.00/)).toBeVisible()
    await expect(page.getByLabel('Counted cash (R)')).toHaveCount(0)

    await page.getByRole('button', { name: 'Import bank statement' }).click()
    await expect(page.getByText(/Imported \d+, matched \d+/)).toBeVisible()
    const unmatched = page.getByRole('table', {
      name: 'Unmatched bank statement lines',
    })
    await expect(unmatched).toContainText('Unknown deposit')
    await expect(unmatched).not.toContainText(reference)
  })
})
