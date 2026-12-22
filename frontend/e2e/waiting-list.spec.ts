import { expect, test } from '@playwright/test'

import { apiAs, signInAs } from './helpers'

test.describe('reminders and the waiting list', () => {
  test('a cancellation offers the waiting list, and booking removes the entry', async ({
    page,
  }) => {
    const { api, headers } = await apiAs('owner@e2e.test', 'Practice A')
    const providers = await (await api.get('/providers', { headers })).json()
    const doc = (
      providers as Array<{ id: string; last_name: string }>
    ).find((p) => p.last_name === 'Mabaso')!
    const locations = await (await api.get('/locations', { headers })).json()
    const location = (
      locations as Array<{ id: string; name: string }>
    ).find((l) => l.name === 'Diary Clinic')!
    const types = await (
      await api.get('/appointment-types', { headers })
    ).json()
    const type = (types as Array<{ id: string; name: string }>).find(
      (t) => t.name === 'Diary Consult',
    )!
    const created = await (
      await api.post('/patient-files', {
        headers,
        data: {
          patients: [
            { person: { new: { first_name: 'Keitu', last_name: 'Waitlisttest' } } },
          ],
          guarantor: { patient: 0 },
        },
      })
    ).json()
    const bookedPatientId = created.patients[0].patient_id as string

    // Well clear of other specs' bookings on this practitioner today.
    const starts = new Date()
    starts.setHours(17, 0, 0, 0)
    const ends = new Date(starts)
    ends.setMinutes(ends.getMinutes() + 45)
    const booked = await api.post('/appointments', {
      headers,
      data: {
        patient_id: bookedPatientId,
        practitioner_id: doc.id,
        location_id: location.id,
        appointment_type_id: type.id,
        starts_at: starts.toISOString(),
        ends_at: ends.toISOString(),
      },
    })
    expect(booked.ok()).toBe(true)
    await api.dispose()

    await signInAs(page, 'owner@e2e.test', '/diary')

    // Add the waiting patient for the same practitioner. Scoped to the form
    // itself: the diary grid may already show other blocks with this name.
    await page.getByRole('button', { name: 'Add' }).click()
    const addForm = page.locator('form')
    await addForm.getByLabel('Patient').fill('Dibakwane')
    await addForm.getByText('Dibakwane, Boipelo').click()
    await addForm.getByLabel('Practitioner').selectOption({ label: 'Dr K Mabaso' })
    await page.getByRole('button', { name: 'Add to waiting list' }).click()
    await expect(
      page.getByText("Nobody's waiting for an earlier slot."),
    ).toHaveCount(0)

    // Cancel the booked appointment.
    await page
      .getByRole('button', { name: /Keitu Waitlisttest, 17:00/ })
      .click()
    await page
      .getByLabel('Change status')
      .selectOption({ label: 'Cancelled' })
    await page.getByLabel('Reason').fill('Patient asked to move')
    await page.getByRole('button', { name: 'Save' }).click()

    // The waiting-list match is offered.
    const matchesDialog = page.getByRole('dialog', {
      name: 'Patients waiting for this slot',
    })
    await expect(matchesDialog).toBeVisible()
    await expect(matchesDialog.getByText('Dibakwane, Boipelo')).toBeVisible()
    await matchesDialog.getByRole('button', { name: 'Book' }).click()

    // The booking dialog opens pre-filled with the freed slot and patient.
    const bookDialog = page.getByRole('dialog', { name: 'Book an appointment' })
    await expect(bookDialog).toBeVisible()
    await expect(bookDialog.getByText('Dibakwane, Boipelo')).toBeVisible()
    await page
      .getByLabel('Appointment type')
      .selectOption({ label: 'Diary Consult (45 min)' })
    await page.getByRole('button', { name: 'Book appointment' }).click()

    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(
      page.getByText("Nobody's waiting for an earlier slot."),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: /Boipelo Dibakwane, 17:00/ }),
    ).toBeVisible()
  })
})
