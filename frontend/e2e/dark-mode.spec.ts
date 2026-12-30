/**
 * Stage 7 of the Clinical D8 rebrand: an automated accessibility check and
 * screenshot baselines for the main screens, in both themes. Screenshot
 * diffs are the whole point here, so update the baselines deliberately
 * (`npx playwright test dark-mode --update-snapshots`, via e2e/run.sh) and
 * review the diff like any other change, rather than regenerating blindly.
 */
import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { signInAs } from './helpers'

const SCHEMES = ['light', 'dark'] as const

async function openPatientFile(page: Page) {
  await signInAs(page, 'reception@e2e.test', '/patients')
  await page.getByLabel('Search patients').fill('dube')
  await page
    .getByRole('table')
    .locator('tbody tr', { hasText: 'Dube, Ayanda' })
    .click()
  await expect(page).toHaveURL(/\/patients\/file\/[0-9a-f-]+/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/File \d+/)
}

const SCREENS: Record<string, (page: Page) => Promise<void>> = {
  'sign-in': async (page) => {
    await page.goto('/sign-in')
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  },
  dashboard: async (page) => {
    await signInAs(page, 'owner@e2e.test', '/')
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  },
  patients: async (page) => {
    await signInAs(page, 'reception@e2e.test', '/patients')
    await expect(page.getByRole('heading', { name: 'Patients' })).toBeVisible()
  },
  'patient-file': openPatientFile,
}

/** The live "now HH:MM" marker on the dashboard: masked out, it's never the same twice. */
function dynamicMasks(page: Page, name: string) {
  return name === 'dashboard' ? [page.getByText(/^now \d/)] : []
}

for (const scheme of SCHEMES) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme })

    for (const [name, visit] of Object.entries(SCREENS)) {
      test(`${name}: no serious accessibility violations`, async ({
        page,
      }) => {
        await visit(page)
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme)
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa'])
          .analyze()
        const serious = violations.filter(
          (v) => v.impact === 'serious' || v.impact === 'critical',
        )
        expect(serious, JSON.stringify(serious, null, 2)).toEqual([])
      })

      test(`${name}: looks right`, async ({ page }) => {
        await visit(page)
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme)
        await page.waitForTimeout(1600) // count-up numbers and ring draw-ins settle
        await expect(page).toHaveScreenshot(`${name}-${scheme}.png`, {
          fullPage: true,
          animations: 'disabled',
          mask: dynamicMasks(page, name),
        })
      })
    }
  })
}
