import { expect, test } from '@playwright/test'

import { signInAs } from './helpers'

test.describe('dashboard', () => {
  test('owner sees the real dashboard, with working filters and a table view per chart', async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/')
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()

    const kpis = page.getByRole('group', { name: 'Key metrics' })
    for (const label of [
      'Billed',
      'Collected',
      'Collection rate',
      'Debtors over 90 days',
      'Claim rejection rate',
    ]) {
      await expect(kpis.getByText(label, { exact: true })).toBeVisible()
    }

    // reports.financial: the owner has it, so this section is shown.
    await expect(
      page.getByRole('heading', { name: 'Revenue by practitioner' }),
    ).toBeVisible()

    // Switching the date range re-fetches without an error anywhere on the page.
    await page.getByText('Last 7 days', { exact: true }).click()
    await expect(page.getByRole('alert')).toHaveCount(0)

    // Every chart has an accessible table twin.
    const cashflow = page.locator('section', {
      has: page.getByRole('heading', { name: 'Cashflow' }),
    })
    await expect(cashflow.getByRole('table')).toHaveCount(0)
    await cashflow.getByRole('button', { name: 'Table' }).click()
    await expect(cashflow.getByRole('table')).toBeVisible()
    await cashflow.getByRole('button', { name: 'Chart' }).click()
    await expect(cashflow.getByRole('table')).toHaveCount(0)
  })

  test('a role without reports.view sees the plain welcome page, not the dashboard', async ({
    page,
  }) => {
    await signInAs(page, 'reception@e2e.test', '/')
    await expect(page.getByRole('heading', { name: /^Welcome/ })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toHaveCount(
      0,
    )
  })
})
