import { expect, test } from '@playwright/test'

import { apiAs, signInAs } from './helpers'

const DOCTOR_COLUMN = '[aria-label="Dr K Mabaso column"]'

test.describe('the diary', () => {
  test('books an appointment by clicking an empty slot', async ({ page }) => {
    await signInAs(page, 'owner@e2e.test', '/diary')
    await expect(page.getByRole('heading', { name: 'Diary' })).toBeVisible()

    await page.locator(DOCTOR_COLUMN).click({ position: { x: 20, y: 40 } })
    const bookDialog = page.getByRole('dialog', { name: 'Book an appointment' })
    await expect(bookDialog).toBeVisible()

    await page.getByLabel('Patient').fill('Dibakwane')
    await bookDialog.getByText('Dibakwane, Boipelo').click()
    await page
      .getByLabel('Appointment type')
      .selectOption({ label: 'Diary Consult (45 min)' })
    await page.getByLabel('Location').selectOption({ label: 'Diary Clinic' })
    await page.getByRole('button', { name: 'Book appointment' }).click()

    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByText('Dibakwane, Boipelo')).toBeVisible()
  })

  test('books via a ?patient= deep link, with a pre-fill banner', async ({
    page,
  }) => {
    const { api, headers } = await apiAs('owner@e2e.test', 'Practice A')
    const found = await (
      await api.post('/patients/search', {
        headers,
        data: { query: 'Dibakwane', status: 'all', page: 1, page_size: 5 },
      })
    ).json()
    const patientId = found.items[0].patient_id as string
    await api.dispose()

    const label = 'Dibakwane, Boipelo (deep link)'
    await signInAs(
      page,
      'owner@e2e.test',
      `/diary?patient=${patientId}&patientLabel=${encodeURIComponent(label)}`,
    )
    await expect(page.getByText(`Pick a slot to book ${label}`)).toBeVisible()

    // Far from the first test's slot (y=40), so the click never lands on an
    // appointment block booked earlier in this file.
    await page.locator(DOCTOR_COLUMN).click({ position: { x: 20, y: 500 } })
    const dialog = page.getByRole('dialog', { name: 'Book an appointment' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(label)).toBeVisible()

    await page
      .getByLabel('Appointment type')
      .selectOption({ label: 'Diary Consult (45 min)' })
    await page.getByLabel('Location').selectOption({ label: 'Diary Clinic' })
    await page.getByRole('button', { name: 'Book appointment' }).click()

    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByText(/Pick a slot to book/)).toHaveCount(0)
  })

  test('a double-booking conflict shows a clear error', async ({ page }) => {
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
    const existing = await (
      await api.post('/patients/search', {
        headers,
        data: { query: 'Listtest', status: 'all', page: 1, page_size: 1 },
      })
    ).json()
    const existingPatientId = existing.items[0].patient_id as string

    const starts = new Date()
    starts.setHours(10, 0, 0, 0)
    const ends = new Date(starts)
    ends.setMinutes(ends.getMinutes() + 30)
    const booked = await api.post('/appointments', {
      headers,
      data: {
        patient_id: existingPatientId,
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
    // An empty spot, well clear of the other tests' slots and of the
    // conflicting appointment itself (so the click can't land on its block).
    await page.locator(DOCTOR_COLUMN).click({ position: { x: 20, y: 700 } })
    const bookDialog = page.getByRole('dialog', { name: 'Book an appointment' })
    await page.getByLabel('Patient').fill('Dibakwane')
    await bookDialog.getByText('Dibakwane, Boipelo').click()
    await page
      .getByLabel('Appointment type')
      .selectOption({ label: 'Diary Consult (45 min)' })
    await page.getByLabel('Location').selectOption({ label: 'Diary Clinic' })
    // Force the clash regardless of the slot clicked, by setting the same
    // start time as the appointment booked directly via the API above.
    const pad = (n: number) => String(n).padStart(2, '0')
    const localValue = `${starts.getFullYear()}-${pad(starts.getMonth() + 1)}-${pad(starts.getDate())}T${pad(starts.getHours())}:${pad(starts.getMinutes())}`
    await page.getByLabel('Starts at').fill(localValue)
    await page.getByRole('button', { name: 'Book appointment' }).click()

    await expect(page.getByRole('alert')).toContainText(
      /already has an appointment/i,
    )
  })

  test('a booking made elsewhere appears live, with no reload', async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/diary')
    await expect(page.getByRole('heading', { name: 'Diary' })).toBeVisible()
    await expect(page.getByText('Listtest, Pat15')).toHaveCount(0)

    // Someone else — via the API, as this session's own WebSocket user —
    // books an appointment while the diary stays open.
    const { api, headers } = await apiAs('owner@e2e.test', 'Practice A')
    const providers = await (await api.get('/providers', { headers })).json()
    const doc = (providers as Array<{ id: string; last_name: string }>).find(
      (p) => p.last_name === 'Mabaso',
    )!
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
    const found = await (
      await api.post('/patients/search', {
        headers,
        data: { query: 'Pat15 Listtest', status: 'all', page: 1, page_size: 1 },
      })
    ).json()
    const patientId = found.items[0].patient_id as string

    const starts = new Date()
    starts.setHours(9, 0, 0, 0)
    const ends = new Date(starts)
    ends.setMinutes(ends.getMinutes() + 45)
    const booked = await api.post('/appointments', {
      headers,
      data: {
        patient_id: patientId,
        practitioner_id: doc.id,
        location_id: location.id,
        appointment_type_id: type.id,
        starts_at: starts.toISOString(),
        ends_at: ends.toISOString(),
      },
    })
    expect(booked.ok()).toBe(true)
    await api.dispose()

    // No reload: the WebSocket event refreshes the open diary.
    await expect(page.getByText('Listtest, Pat15')).toBeVisible({
      timeout: 10_000,
    })
  })
})
