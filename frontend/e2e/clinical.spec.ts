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

async function createEncounterFor(
  first: string,
  personExtra: Record<string, string> = {},
  appointmentTypeId?: string,
) {
  const { api, headers } = await apiAs('owner@e2e.test', 'Practice A')
  const location = await (
    await api.post('/locations', { headers, data: { name: `${first} Branch` } })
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
          {
            person: {
              new: { first_name: first, last_name: 'Consult', ...personExtra },
            },
          },
        ],
        guarantor: { patient: 0 },
      },
    })
  ).json()
  const patientId = file.patients[0].patient_id as string
  const personId = file.patients[0].person_id as string
  const encounter = await (
    await api.post(`/patients/${patientId}/encounters`, {
      headers,
      data: {
        practitioner_id: doc.id,
        location_id: location.id,
        appointment_type_id: appointmentTypeId,
      },
    })
  ).json()

  return {
    api,
    headers,
    accountId: file.id as string,
    encounterId: encounter.id as string,
    patientId,
    personId,
    doctorId: doc.id,
    locationId: location.id as string,
  }
}

async function startConsultationFor(
  page: Page,
  first: string,
  personExtra: Record<string, string> = {},
) {
  const created = await createEncounterFor(first, personExtra)
  await signInAs(page, 'owner@e2e.test', `/consultations/${created.encounterId}`)
  return created
}

test.describe('clinical: diagnoses and prescriptions', () => {
  test('search and add a diagnosis, mark it primary, and see a primary-validity warning', async ({
    page,
  }) => {
    const { api } = await startConsultationFor(page, 'Dineo')

    await page
      .getByRole('region', { name: 'Diagnoses' })
      .getByRole('button', { name: 'Add' })
      .click()
    await page.getByLabel('Search ICD-10 codes').fill('respiratory')
    await page.getByRole('button', { name: /J06.9/ }).click()
    await expect(page.getByText('J06.9 — Acute upper')).toBeVisible()

    await page.getByLabel('Search ICD-10 codes').fill('penicillin')
    await page.getByRole('button', { name: /Y40.0/ }).click()
    await expect(page.getByText('Y40.0 — Adverse effect')).toBeVisible()

    await page
      .locator('li', { hasText: 'Y40.0' })
      .getByRole('button', { name: 'Make primary' })
      .click()
    await expect(
      page.getByText("isn't usually valid as a primary diagnosis"),
    ).toBeVisible()
    await api.dispose()
  })

  test('removing a diagnosis, and PMB showing false with no authoritative list loaded', async ({
    page,
  }) => {
    const { api } = await startConsultationFor(page, 'Katlego')

    await page
      .getByRole('region', { name: 'Diagnoses' })
      .getByRole('button', { name: 'Add' })
      .click()
    await page.getByLabel('Search ICD-10 codes').fill('respiratory')
    await page.getByRole('button', { name: /J06.9/ }).click()
    await expect(page.getByText('J06.9 — Acute upper')).toBeVisible()
    await expect(page.getByText('PMB')).toHaveCount(0)

    await page.getByRole('button', { name: /Remove J06.9/ }).click()
    await expect(page.getByText('J06.9 — Acute upper')).toHaveCount(0)
    await expect(page.getByText('None recorded.').first()).toBeVisible()
    await api.dispose()
  })

  test('prescribing and an allergy warning, then repeating chronic medicines on the next visit', async ({
    page,
  }) => {
    const { api, headers, encounterId, patientId, personId, doctorId, locationId } =
      await startConsultationFor(page, 'Mpho')
    await api.post(`/persons/${personId}/allergies`, {
      headers,
      data: { substance: 'Penicillin', severity: 'severe' },
    })
    await page.reload()

    const prescription = page.getByRole('region', { name: 'Prescription' })
    await prescription.getByRole('button', { name: 'Add' }).click()
    await page.getByLabel('Search NAPPI products').fill('amoxicillin')
    await page.getByRole('button', { name: /Amoxicillin/ }).click()
    await page.getByLabel('Dose').fill('500mg')
    await page.getByLabel('Frequency').fill('TDS')
    await page.getByLabel('Duration').fill('7 days')
    await page.getByLabel('Quantity').fill('21')
    await page.getByLabel('Chronic').check()
    await page.getByRole('button', { name: 'Save' }).click()

    await expect(page.getByText(/Amoxicillin/)).toBeVisible()
    await expect(
      page.getByText('Matches a recorded allergy to Penicillin.'),
    ).toBeVisible()
    await expect(page.getByText('Chronic', { exact: true })).toBeVisible()

    // Close this visit and start a new one for the same patient.
    await api.post(`/encounters/${encounterId}/complete`, { headers })
    const nextEncounter = await (
      await api.post(`/patients/${patientId}/encounters`, {
        headers,
        data: { practitioner_id: doctorId, location_id: locationId },
      })
    ).json()
    await api.dispose()

    await page.goto(`/consultations/${nextEncounter.id}`)
    await page
      .getByRole('region', { name: 'Prescription' })
      .getByRole('button', { name: 'Repeat chronic medicines' })
      .click()
    await expect(page.getByText(/Amoxicillin/)).toBeVisible()
    await expect(page.getByText('Chronic', { exact: true })).toBeVisible()
  })

  test("reception (no clinical_notes.view) can't see diagnoses or the prescription", async ({
    page,
  }) => {
    const { api, encounterId } = await createEncounterFor('Bongani')
    await signInAs(page, 'reception@e2e.test', `/consultations/${encounterId}`)
    await expect(
      page.getByText("You don't have access to diagnoses in this practice."),
    ).toBeVisible()
    await expect(
      page.getByText(
        "You don't have access to the prescription in this practice.",
      ),
    ).toBeVisible()
    await api.dispose()
  })
})

test.describe('clinical: bill a visit from the consultation', () => {
  test("bills a visit with the appointment type's tariff and the visit's ICD-10 code pre-filled", async ({
    page,
  }) => {
    const { api, headers } = await apiAs('owner@e2e.test', 'Practice A')
    const tariffs = await (
      await api.get('/coding/tariffs?q=0190', { headers })
    ).json()
    const tariffId = (tariffs as Array<{ id: string; code: string }>).find(
      (t) => t.code === '0190',
    )!.id
    const appointmentType = await (
      await api.post('/appointment-types', {
        headers,
        data: {
          name: 'Billed Consult',
          default_duration_mins: 30,
          color: '#3ee26c',
          tariff_code_ids: [tariffId],
        },
      })
    ).json()
    await api.dispose()

    const { encounterId } = await createEncounterFor(
      'Lindiwe',
      {},
      appointmentType.id,
    )
    await signInAs(page, 'owner@e2e.test', `/consultations/${encounterId}`)

    await page
      .getByRole('region', { name: 'Diagnoses' })
      .getByRole('button', { name: 'Add' })
      .click()
    await page.getByLabel('Search ICD-10 codes').fill('respiratory')
    await page.getByRole('button', { name: /J06.9/ }).click()
    await expect(page.getByText('J06.9 — Acute upper')).toBeVisible()

    await expect(page.getByText("This visit hasn't been billed yet.")).toBeVisible()
    await page.getByRole('button', { name: 'Bill this visit' }).click()

    await expect(page).toHaveURL(/\/billing\/drafts\//)
    await expect(page.getByText(/0190/)).toBeVisible()
    await expect(page.getByLabel('Line 1 amount')).toHaveText('R 500.00')
    await expect(page.getByText(/J06.9/).first()).toBeVisible()

    await page.goBack()
    await expect(page.getByText('Draft invoice saved for this visit.')).toBeVisible()
    await page.getByRole('link', { name: 'Back to file' }).click()
    await page.getByRole('tab', { name: 'Visits' }).click()
    await expect(page.getByText('Draft saved')).toBeVisible()
  })

  test("billing the same visit twice reopens the existing draft's editor, not a second one", async ({
    page,
  }) => {
    const { api, headers, encounterId } = await createEncounterFor('Thandeka')
    await api.post(`/encounters/${encounterId}/diagnoses`, {
      headers,
      data: { icd10_code: 'J06.9' },
    })
    await signInAs(page, 'owner@e2e.test', `/consultations/${encounterId}`)

    await page.getByRole('button', { name: 'Bill this visit' }).click()
    await expect(page).toHaveURL(/\/billing\/drafts\//)
    const draftUrl = page.url()

    await page.goto(`/consultations/${encounterId}`)
    await expect(
      page.getByRole('button', { name: 'Bill this visit' }),
    ).toHaveCount(0)
    await page.getByRole('link', { name: 'Open draft' }).click()
    await expect(page).toHaveURL(draftUrl)
    await api.dispose()
  })

  test("reception (no billing.manage) doesn't see the billing section", async ({
    page,
  }) => {
    const { api, encounterId } = await createEncounterFor('Buhle')
    await signInAs(page, 'reception@e2e.test', `/consultations/${encounterId}`)
    await expect(
      page.getByRole('button', { name: 'Bill this visit' }),
    ).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Billing' })).toHaveCount(0)
    await api.dispose()
  })
})

test.describe('clinical: referral letters and sick notes', () => {
  test('generates a referral letter from a template and prints it', async ({
    page,
  }) => {
    const { api, headers, encounterId } = await createEncounterFor('Karabo')
    await api.post('/letter-templates', {
      headers,
      data: {
        name: 'Specialist referral',
        kind: 'referral',
        body: 'Dear colleague, please see this patient regarding...',
      },
    })
    await api.dispose()
    await signInAs(page, 'owner@e2e.test', `/consultations/${encounterId}`)

    const letters = page.getByRole('region', { name: 'Letters' })
    await letters.getByRole('button', { name: 'Generate letter' }).click()
    await page
      .getByLabel('Template')
      .selectOption({ label: 'Specialist referral' })
    await expect(page.getByLabel('Letter text')).toHaveValue(
      'Dear colleague, please see this patient regarding...',
    )
    await page.getByRole('button', { name: 'Generate' }).click()

    await expect(letters.getByText('Referral letter')).toBeVisible()
    await letters.getByRole('link', { name: 'Print' }).click()
    await expect(page).toHaveURL(/\/letters\//)
    await expect(
      page.getByRole('heading', { name: 'Referral letter' }),
    ).toBeVisible()
    await expect(
      page.getByText('Dear colleague, please see this patient regarding...'),
    ).toBeVisible()
  })

  test('a sick note records the leave period and shows on the patient file', async ({
    page,
  }) => {
    const { api, encounterId } = await createEncounterFor('Refilwe')
    await api.dispose()
    await signInAs(page, 'owner@e2e.test', `/consultations/${encounterId}`)

    const letters = page.getByRole('region', { name: 'Letters' })
    await letters.getByRole('button', { name: 'Generate letter' }).click()
    await page.getByLabel('Kind').selectOption('sick_note')
    await page.getByLabel('First day off').fill('2026-02-02')
    await page.getByLabel('Last day off').fill('2026-02-04')
    await page
      .getByLabel('Letter text')
      .fill('Unfit for work for the period indicated.')
    await page.getByRole('button', { name: 'Generate' }).click()

    await expect(letters.getByText('Sick note')).toBeVisible()
    await expect(letters.getByText(/4 Feb 2026/)).toBeVisible()

    await page.getByRole('link', { name: 'Back to file' }).click()
    await page.getByRole('tab', { name: 'Letters' }).click()
    await expect(page.getByText('Sick note')).toBeVisible()
  })

  test("reception (no clinical_notes.write) can't generate a letter", async ({
    page,
  }) => {
    const { api, encounterId } = await createEncounterFor('Tumelo')
    await signInAs(page, 'reception@e2e.test', `/consultations/${encounterId}`)
    await expect(
      page
        .getByRole('region', { name: 'Letters' })
        .getByRole('button', { name: 'Generate letter' }),
    ).toHaveCount(0)
    await api.dispose()
  })
})
