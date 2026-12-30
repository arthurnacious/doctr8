import { expect, test } from '@playwright/test'

import { signInAs } from './helpers'

test.describe('booking settings', () => {
  test('owner manages appointment types, locations and working hours', async ({
    page,
  }) => {
    await signInAs(page, 'owner@e2e.test', '/settings')
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(
      page.getByRole('tab', { name: 'Appointment types' }),
    ).toBeVisible()

    // Appointment types
    await page.getByRole('button', { name: 'New appointment type' }).click()
    await page.getByLabel('Name').fill('Consult')
    await page.getByLabel('Duration (minutes)').fill('30')
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await expect(page.getByRole('main').getByText('Consult')).toBeVisible()
    await expect(page.getByText('30 minutes')).toBeVisible()

    // Locations & rooms
    await page.getByRole('tab', { name: 'Locations & rooms' }).click()
    await page.getByRole('button', { name: 'New location' }).click()
    await page.getByLabel('Location name').fill('Main branch')
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await expect(page.getByText('Main branch')).toBeVisible()
    await page.getByRole('button', { name: 'Main branch' }).click()
    await page.getByRole('button', { name: 'New room' }).click()
    await page.getByLabel('Room name').fill('Room 1')
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await expect(page.getByText('Room 1')).toBeVisible()

    // Working hours
    await page.getByRole('tab', { name: 'Working hours' }).click()
    await page
      .getByLabel('Practitioner')
      .selectOption({ label: 'Dr Thandi Doctor' })
    await page.getByRole('button', { name: 'Add a shift' }).click()
    await page.getByLabel('Location').selectOption({ label: 'Main branch' })
    await page.getByLabel('Day').selectOption('0')
    await page.getByLabel('Starts').fill('08:00')
    await page.getByLabel('Ends').fill('12:00')
    await page.getByRole('button', { name: 'Add shift' }).click()
    await expect(page.getByText('Monday')).toBeVisible()
    await expect(page.getByText('08:00–12:00 · Main branch')).toBeVisible()

    await page.getByRole('button', { name: 'Add an exception' }).click()
    const today = new Date().toISOString().slice(0, 10)
    await page.getByLabel('Date').fill(today)
    await page.getByLabel('Kind').selectOption('public_holiday')
    await page
      .getByLabel('The whole location (e.g. a public holiday)')
      .check()
    await page.getByRole('button', { name: 'Add exception' }).click()
    await expect(page.getByText('whole location')).toBeVisible()

    await page.getByRole('button', { name: 'Remove' }).first().click()
    await expect(page.getByText('08:00–12:00 · Main branch')).toHaveCount(0)

    // Reminders
    await page.getByRole('tab', { name: 'Reminders' }).click()
    await page.getByRole('button', { name: 'New reminder' }).click()
    await page.getByLabel('Channel').selectOption('whatsapp')
    await page.getByLabel('Minutes before the appointment').fill('60')
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await expect(page.getByText('WhatsApp')).toBeVisible()
    await expect(page.getByText('1 hour before')).toBeVisible()
    await page.getByRole('button', { name: 'Deactivate' }).click()
    await expect(page.getByRole('button', { name: 'Reactivate' })).toBeVisible()
    await page.getByRole('button', { name: 'Delete WhatsApp reminder' }).click()
    await expect(page.getByText('WhatsApp')).toHaveCount(0)
  })

  test("reception (no booking settings permission) can't reach settings", async ({
    page,
  }) => {
    await signInAs(page, 'reception@e2e.test', '/')
    await expect(
      page.getByRole('link', { name: 'Settings' }),
    ).toHaveCount(0)
  })
})
