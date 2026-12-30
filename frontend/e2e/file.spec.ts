import { expect, test } from '@playwright/test'

import { apiAs, signInAs } from './helpers'
import type { Page } from '@playwright/test'

async function openFromList(page: Page, query: string, rowText: string) {
  await page.getByLabel('Search patients').fill(query)
  await page
    .getByRole('table')
    .locator('tbody tr', { hasText: rowText })
    .click()
  await expect(page).toHaveURL(/\/patients\/file\/[0-9a-f-]+/)
}

test.describe('patient file', () => {
  test('shows the file: mode, who pays, medical aid, everyone on it', async ({
    page,
  }) => {
    await signInAs(page, 'reception@e2e.test', '/patients')
    await openFromList(page, 'dube', 'Dube, Ayanda')

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/File \d+/)
    await expect(page.getByText('Family per file')).toBeVisible()
    await expect(page.getByText('main member is 00')).toBeVisible()
    const whoPays = page.locator('section', {
      has: page.getByRole('heading', { name: 'Who pays' }),
    })
    await expect(whoPays).toContainText('Sipho Dube')
    const aid = page.locator('section', {
      has: page.getByRole('heading', { name: 'Medical aid', exact: true }),
    })
    await expect(aid).toContainText('E2E Health · Core')
    await expect(aid).toContainText('FAM-9')
    await expect(aid).toContainText('Sipho Dube')

    const people = page
      .getByRole('list', { name: 'Patients on this file' })
      .getByRole('button')
    await expect(people).toHaveText([
      /00\s*Sipho Dube\s*Main member/,
      /01\s*Ayanda Dube/,
    ])
    // Opened on the patient chosen in the list.
    await expect(
      page.getByRole('heading', { name: 'Ayanda Dube' }),
    ).toBeVisible()
    await expect(page.getByText(/dependant 01/)).toBeVisible()
    await expect(people.nth(1)).toHaveAttribute('aria-current', 'true')

    // Clicking someone else opens their details.
    await people.nth(0).click()
    await expect(
      page.getByRole('heading', { name: 'Sipho Dube' }),
    ).toBeVisible()
    await expect(page.getByText(/dependant 00/)).toBeVisible()
  })

  test('tabs: details, medical aid, and honest empty states', async ({
    page,
  }) => {
    await signInAs(page, 'reception@e2e.test', '/patients')
    await openFromList(page, 'dube', 'Dube, Ayanda')
    const tabs = page.getByRole('tab')
    await expect(tabs).toHaveText([
      'Details',
      'Medical aid',
      'Documents',
      'Consent',
      'Visits',
      'Letters',
      'Billing',
    ])
    await expect(page.getByRole('tabpanel')).toContainText('0821110000')

    await page.getByRole('tab', { name: 'Details' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(
      page.getByRole('tab', { name: 'Medical aid' }),
    ).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel')).toContainText('Dependant code')
    await expect(page.getByRole('tabpanel')).toContainText('01')

    await page.keyboard.press('ArrowRight')
    // Reception can't see documents either.
    await expect(page.getByRole('tabpanel')).toHaveText(
      "You don't have access to documents in this practice.",
    )

    await page.keyboard.press('ArrowRight')
    // Nor POPIA consent records.
    await expect(page.getByRole('tabpanel')).toHaveText(
      "You don't have access to POPIA consent records in this practice.",
    )

    await page.keyboard.press('ArrowRight')
    // Visits need no extra permission: reception can see one happened.
    await expect(page.getByRole('tabpanel')).toHaveText(
      'No visits recorded yet.',
    )
    await page.keyboard.press('End')
    await expect(page.getByRole('tab', { name: 'Billing' })).toBeFocused()
    // Reception can't see billing.
    await expect(page.getByRole('tabpanel')).toHaveText(
      "You don't have access to billing in this practice.",
    )
    await expect(page).toHaveURL(/tab=billing/)
  })

  test("the full ID number appears only on the patient's own page", async ({
    page,
  }) => {
    await signInAs(page, 'reception@e2e.test', '/patients')
    await page.getByLabel('Search patients').fill('mokoena')
    await expect(page.getByRole('table')).toContainText('800101******7')
    await expect(page.locator('body')).not.toContainText('8001015009087')
    await page.getByRole('table').locator('tbody tr').first().click()
    await expect(page.getByRole('tabpanel')).toContainText('8001015009087')
    await expect(page.getByRole('tabpanel')).toContainText('South African ID')
    await expect(page.getByRole('tabpanel')).toContainText('01 Jan 1980')
  })

  test('refreshes when someone else edits the patient', async ({ page }) => {
    await signInAs(page, 'reception@e2e.test', '/patients')
    await openFromList(page, 'dube', 'Dube, Ayanda')
    await expect(page.getByRole('tabpanel')).toContainText('0821110000')

    // Another user (the owner, via the API) changes Ayanda's mobile number.
    const { api, headers: auth } = await apiAs('owner@e2e.test', 'Practice A')
    const found = await (
      await api.post('/patients/search', {
        headers: auth,
        data: { query: 'ayanda dube' },
      })
    ).json()
    const personId = found.items[0].person_id as string
    const person = await (
      await api.get(`/persons/${personId}`, { headers: auth })
    ).json()
    const put = await api.put(`/persons/${personId}`, {
      headers: auth,
      data: {
        first_name: person.first_name,
        last_name: person.last_name,
        mobile: '0829990000',
      },
    })
    expect(put.ok()).toBe(true)

    // No reload: the WebSocket event refreshes the open file.
    await expect(page.getByRole('tabpanel')).toContainText('0829990000')
    await api.dispose()
  })

  test("a file that doesn't exist says so", async ({ page }) => {
    await signInAs(page, 'reception@e2e.test', '/')
    await page.goto('/patients/file/00000000-0000-0000-0000-000000000001')
    await expect(page.getByRole('alert')).toContainText("doesn't exist")
    await page.getByRole('link', { name: 'Patients' }).last().click()
    await expect(page).toHaveURL(/\/patients$/)
  })
})
