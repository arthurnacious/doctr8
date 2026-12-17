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

async function startConsultation(page: Page, first: string) {
  const { accountId } = await patientFile(first)
  await signInAs(page, 'owner@e2e.test', '/patients')
  await openFromList(page, `Consult, ${first}`)
  await page.getByRole('button', { name: 'Start consultation' }).click()
  await page.getByLabel('Practitioner').selectOption({ label: 'Dr T Doctor' })
  await page.getByLabel('Location').selectOption({ index: 1 })
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page).toHaveURL(/\/consultations\//)
  return accountId
}

test.describe('clinical: consultation notes, vitals and allergies', () => {
  test('notes autosave, survive a reload, lock after signing, and allow an addendum', async ({
    page,
  }) => {
    await startConsultation(page, 'Thuli')

    await page.getByLabel('Subjective').fill('Sore throat for 2 days')
    await page.getByLabel('Plan').fill('Fluids and rest')
    await page.waitForTimeout(3000)
    await page.reload()
    await expect(page.getByLabel('Subjective')).toHaveValue(
      'Sore throat for 2 days',
    )

    await page.getByRole('button', { name: 'Sign note' }).click()
    await page.getByRole('button', { name: 'Sign', exact: true }).click()
    await expect(page.getByText(/Signed by/)).toBeVisible()
    // Signed: the sections render as read-only text, not editable textareas.
    await expect(page.getByLabel('Subjective')).toHaveCount(0)
    await expect(page.getByText('Sore throat for 2 days')).toBeVisible()

    await page.getByRole('button', { name: 'Add addendum' }).click()
    await page.getByRole('textbox').last().fill('Called back: feeling better')
    await page.getByRole('button', { name: 'Save addendum' }).click()
    await expect(page.getByText('Called back: feeling better')).toBeVisible()
  })

  test('vitals autosave, survive a reload, flag an out-of-range reading and show the BMI', async ({
    page,
  }) => {
    await startConsultation(page, 'Palesa')

    await page.getByLabel('Systolic BP').fill('180')
    await page.getByLabel('Weight').fill('70')
    await page.getByLabel('Height').fill('170')
    await page.waitForTimeout(3000)
    await page.reload()

    await expect(page.getByLabel('Systolic BP')).toHaveValue('180')
    await expect(page.getByLabel('Systolic BP')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    await expect(page.getByText('24.2')).toBeVisible()
  })

  test('record an allergy and a chronic condition from the consultation banner', async ({
    page,
  }) => {
    await startConsultation(page, 'Zanele')

    await page.getByRole('button', { name: 'Add' }).first().click()
    await page.getByLabel('Substance').fill('Penicillin')
    await page.getByLabel('Severity').selectOption('severe')
    await page.getByRole('button', { name: 'Save' }).first().click()
    await expect(page.getByText('Penicillin')).toBeVisible()
    await expect(page.getByText('Severe')).toBeVisible()

    // The second "Add" button left on the page is Chronic conditions'.
    await page.getByRole('button', { name: 'Add' }).nth(1).click()
    await page.getByLabel('Condition').fill('Asthma')
    await page.getByRole('button', { name: 'Save' }).first().click()
    await expect(page.getByText('Asthma')).toBeVisible()
  })

  test("reception (no clinical_notes.view) can't see notes or vitals", async ({
    page,
  }) => {
    const { api, headers } = await apiAs('owner@e2e.test', 'Practice A')
    const location = await (
      await api.post('/locations', { headers, data: { name: 'Sipho Branch' } })
    ).json()
    const doctors = await (await api.get('/providers', { headers })).json()
    const doc = (doctors as Array<{ id: string; last_name: string }>).find(
      (d) => d.last_name === 'Doctor',
    )!
    const file = await (
      await api.post('/patient-files', {
        headers,
        data: {
          patients: [
            { person: { new: { first_name: 'Sipho', last_name: 'Consult' } } },
          ],
          guarantor: { patient: 0 },
        },
      })
    ).json()
    const encounter = await (
      await api.post(`/patients/${file.patients[0].patient_id}/encounters`, {
        headers,
        data: { practitioner_id: doc.id, location_id: location.id },
      })
    ).json()
    await api.dispose()

    await signInAs(page, 'reception@e2e.test', `/consultations/${encounter.id}`)
    await expect(
      page.getByText(
        "You don't have access to clinical notes in this practice.",
      ),
    ).toBeVisible()
    await expect(
      page.getByText("You don't have access to vitals in this practice."),
    ).toBeVisible()
  })
})
