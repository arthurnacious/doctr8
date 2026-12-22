import { expect, test } from '@playwright/test'

import { signInAs } from './helpers'
import type { Page } from '@playwright/test'

const rows = (page: Page) =>
  page.getByRole('table', { name: 'Claims' }).locator('tbody tr')

test.describe('claims', () => {
  test('defaults to Needs attention; the Paid tab shows the one settled claim', async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/claims')
    await expect(
      page.getByRole('tab', { name: 'Needs attention' }),
    ).toHaveAttribute('aria-selected', 'true')
    await expect(rows(page).filter({ hasText: 'Dube' }).first()).toBeVisible()
    await expect(
      rows(page).filter({ hasText: 'Rejected' }).first(),
    ).toBeVisible()

    await page.getByRole('tab', { name: 'Paid' }).click()
    await expect(page).toHaveURL(/tab=paid/)
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page)).toContainText('Statement')
  })

  test('the Status filter narrows the queue to exactly that status', async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/claims')
    await page.getByLabel('Status').selectOption('partly_paid')
    await expect(page).toHaveURL(/status=partly_paid/)
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page)).toContainText('Statement')

    await page.getByLabel('Status').selectOption('rejected')
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page)).toContainText('Rejected')
  })

  test('a deep link with a status filter lands straight on that view', async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/claims?status=rejected')
    await expect(page.getByLabel('Status')).toHaveValue('rejected')
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page)).toContainText('Rejected')
  })

  test("the dashboard's rejection reasons card links into the filtered queue", async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/')
    await page.getByRole('link', { name: 'View rejected claims' }).click()
    await expect(page).toHaveURL(/\/claims\?status=rejected/)
  })

  test('opening a claim shows its invoice lines and timeline', async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/claims?status=partly_paid')
    await rows(page).first().click()
    await expect(page).toHaveURL(/\/claims\/[0-9a-f-]+$/)
    await expect(
      page.getByRole('heading', { name: 'Invoice lines' }),
    ).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Status timeline' }),
    ).toBeVisible()
  })

  test('rejected: fix and resubmit creates a new claim linked to the old one', async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/claims?status=rejected')
    await rows(page).first().click()
    const header = page.locator('header')
    await expect(header.getByText('Missing authorisation')).toBeVisible()
    await page.getByRole('button', { name: 'Fix and resubmit' }).click()
    await expect(page).toHaveURL(/\/claims\/[0-9a-f-]+$/)
    await expect(header.getByText('Claim pending')).toBeVisible()
    await expect(header.getByText('Resubmission of')).toBeVisible()
  })

  test('draft: validate reports no problems, then submit sends it to the switch', async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/claims')
    await rows(page).filter({ hasText: 'Linda Draft' }).first().click()
    await page.getByRole('button', { name: 'Validate' }).click()
    await expect(page.getByRole('status').first()).toContainText(
      'No problems found',
    )
    await page.getByRole('button', { name: 'Submit' }).click()
    await expect(
      page.locator('header').getByText('Claim accepted'),
    ).toBeVisible()
  })

  test('batch submit walks every selected ready claim through /submit and reports the outcome', async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/claims?status=ready')
    await expect(rows(page)).toHaveCount(1)
    await page.getByLabel(/Select claim/).check()
    await expect(page.getByText('1 claim selected')).toBeVisible()
    await page.getByRole('button', { name: 'Submit selected' }).click()
    await expect(page.getByText('1 of 1 submitted')).toBeVisible()

    await page.getByLabel('Status').selectOption('accepted')
    await expect(rows(page).filter({ hasText: 'Ready' })).toHaveCount(1)
  })
})
