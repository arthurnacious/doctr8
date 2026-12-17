import { expect, test } from '@playwright/test'

import { apiAs, signInAs } from './helpers'
import type { Page } from '@playwright/test'

async function patientFile(first: string) {
  const { api, headers } = await apiAs('owner@e2e.test', 'Practice A')
  const location = await (
    await api.post('/locations', { headers, data: { name: `${first} Branch` } })
  ).json()
  const file = await (
    await api.post('/patient-files', {
      headers,
      data: {
        patients: [
          { person: { new: { first_name: first, last_name: 'Consult' } } },
        ],
        guarantor: { patient: 0 },
      },
    })
  ).json()
  await api.dispose()
  return { accountId: file.id as string, locationName: location.name as string }
}

async function openFromList(page: Page, name: string) {
  await page.getByLabel('Search patients').fill('Consult')
  await page.getByRole('table').locator('tbody tr', { hasText: name }).click()
}

test.describe('clinical: encounters', () => {
  test('start a consultation from the patient file, complete it, and see it in Visits', async ({
    page,
  }) => {
    const { accountId, locationName } = await patientFile('Nomsa')
    await signInAs(page, 'owner@e2e.test', '/patients')
    await openFromList(page, 'Consult, Nomsa')
    await expect(page).toHaveURL(new RegExp(`/patients/file/${accountId}`))

    await page.getByRole('button', { name: 'Start consultation' }).click()
    await page.getByLabel('Practitioner').selectOption({ label: 'Dr T Doctor' })
    await page.getByLabel('Location').selectOption({ label: locationName })
    await page.getByRole('button', { name: 'Start', exact: true }).click()

    await expect(page).toHaveURL(/\/consultations\//)
    await expect(
      page.getByRole('heading', { name: 'Nomsa Consult' }),
    ).toBeVisible()
    await expect(page.getByText('Open', { exact: true })).toBeVisible()
    await expect(page.getByText('Dr T Doctor')).toBeVisible()

    await page.getByRole('button', { name: 'Complete consultation' }).click()
    await expect(page.getByText('Completed', { exact: true })).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Complete consultation' }),
    ).toHaveCount(0)

    await page.getByRole('link', { name: 'Back to file' }).click()
    await page.getByRole('tab', { name: 'Visits' }).click()
    await expect(page.getByText('Dr T Doctor')).toBeVisible()
    await expect(page.getByText('Completed', { exact: true })).toBeVisible()
  })

  test("reception (no encounters.manage) can't start a consultation, but can see the Visits tab", async ({
    page,
  }) => {
    await patientFile('Zodwa')
    await signInAs(page, 'reception@e2e.test', '/patients')
    await openFromList(page, 'Consult, Zodwa')

    await expect(
      page.getByRole('button', { name: 'Start consultation' }),
    ).toHaveCount(0)
    await page.getByRole('tab', { name: 'Visits' }).click()
    await expect(page.getByText('No visits recorded yet.')).toBeVisible()
  })
})
