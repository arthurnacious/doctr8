// Practice B, not Practice A: a fresh invoice or patient here never changes
// a count that invoices.spec or patients.spec checks on Practice A.
import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'

import { apiAs, signInAs } from './helpers'

interface Fixture {
  schemeId: string
  accountId: string
  invoiceId: string
}

/** The one practice-B doctor, created the first time this runs. */
async function ensureDoctor(
  api: APIRequestContext,
  headers: Record<string, string>,
): Promise<{ id: string }> {
  const existing = (await (
    await api.get('/providers', { headers })
  ).json()) as Array<{ id: string; last_name: string }>
  const found = existing.find((p) => p.last_name === 'Finance')
  if (found) return found
  const created = await api.post('/providers', {
    headers,
    data: {
      kind: 'practice',
      title: 'Dr',
      first_name: 'Finance',
      last_name: 'Finance',
      practice_number: '9988776',
      hpcsa_number: 'MP9988776',
    },
  })
  return (await created.json()) as { id: string }
}

/** A medical-aid claim walked straight to accepted (claimed cents end .00,
 * so the stub switch accepts it in full): awaiting a remittance. */
async function claimAwaitingPayment(
  first: string,
  memberNo: string,
): Promise<Fixture & { api: APIRequestContext; headers: Record<string, string> }> {
  const { api, headers } = await apiAs('owner@e2e.test', 'Practice B')
  const get = async <T>(path: string) =>
    (await (await api.get(path, { headers })).json()) as T
  const schemes =
    await get<
      Array<{ id: string; name: string; plans: Array<{ id: string }> }>
    >('/medical-schemes')
  const s = schemes.find((x) => x.name === 'Finance Health')!
  const doctor = await ensureDoctor(api, headers)
  const rooms = (
    await get<Array<{ id: string; name: string }>>('/service-centres')
  ).find((c) => c.name === 'Rooms')!
  const file = await api.post('/patient-files', {
    headers,
    data: {
      patients: [{ person: { new: { first_name: first, last_name: 'Finline' } } }],
      guarantor: { patient: 0 },
      medical_aid: {
        new: {
          scheme_id: s.id,
          plan_id: s.plans[0].id,
          membership_number: memberNo,
          main_member: { patient: 0 },
        },
      },
    },
  })
  const f = (await file.json()) as {
    id: string
    patients: Array<{ patient_id: string }>
  }
  const inv = await api.post('/invoices', {
    headers,
    data: {
      account_id: f.id,
      patient_id: f.patients[0].patient_id,
      treating_provider_id: doctor.id,
      service_centre_id: rooms.id,
      lines: [
        { tariff_code: '0190', unit_price_cents: 52000, icd10_codes: ['J06.9'] },
      ],
    },
  })
  if (!inv.ok()) throw new Error(`invoice: ${inv.status()} ${await inv.text()}`)
  const invoiceId = ((await inv.json()) as { id: string; claims: Array<{ id: string }> })
    .id
  const posted = (await (
    await api.get(`/invoices/${invoiceId}`, { headers })
  ).json()) as { claims: Array<{ id: string }> }
  const claimId = posted.claims[0].id
  await api.post(`/claims/${claimId}/validate`, { headers })
  const submit = await api.post(`/claims/${claimId}/submit`, { headers })
  const claim = (await submit.json()) as { status: string }
  if (claim.status !== 'accepted') {
    throw new Error(`fixture claim did not accept in full: ${claim.status}`)
  }
  return { api, headers, schemeId: s.id, accountId: f.id, invoiceId }
}

/** A private (no medical aid) account overpaid by R50: a credit balance. */
async function overpaidAccount(first: string): Promise<string> {
  const { api, headers } = await apiAs('owner@e2e.test', 'Practice B')
  const doctor = await ensureDoctor(api, headers)
  const centres = (await (
    await api.get('/service-centres', { headers })
  ).json()) as Array<{ id: string; name: string }>
  const rooms = centres.find((c) => c.name === 'Rooms')!
  const file = await api.post('/patient-files', {
    headers,
    data: {
      patients: [{ person: { new: { first_name: first, last_name: 'Finline' } } }],
      guarantor: { patient: 0 },
    },
  })
  const f = (await file.json()) as {
    id: string
    patients: Array<{ patient_id: string }>
  }
  await api.post('/invoices', {
    headers,
    data: {
      account_id: f.id,
      patient_id: f.patients[0].patient_id,
      treating_provider_id: doctor.id,
      service_centre_id: rooms.id,
      lines: [
        { tariff_code: '0190', unit_price_cents: 52000, icd10_codes: ['J06.9'] },
      ],
    },
  })
  const pay = await api.post('/payments', {
    headers,
    data: { account_id: f.id, method: 'eft', amount_cents: 57000, reference: 'FIN-OVER' },
  })
  if (!pay.ok()) throw new Error(`payment: ${pay.status()} ${await pay.text()}`)
  await api.dispose()
  return f.id
}

test.describe('finance', () => {
  test('import, manual match, payments and a refund', async ({ page }) => {
    const auto = await claimAwaitingPayment('Thandiwe', 'FIN-1')
    await auto.api.dispose()

    await signInAs(page, 'owner@e2e.test', '/finance', 'Practice B')
    await expect(
      page.getByRole('tab', { name: 'Remittances' }),
    ).toHaveAttribute('aria-selected', 'true')

    await page.getByLabel('Scheme').selectOption({ label: 'Finance Health' })
    await page.getByRole('button', { name: 'Import ERA' }).click()
    // Finance Health is this spec's own scheme: only Thandiwe's claim is
    // awaiting payment on it, plus the stub's one noise line.
    await expect(
      page.getByText('Imported 2, matched 1, 1 left for review.'),
    ).toBeVisible()

    const review = page.getByRole('region', { name: 'Needs review' })
    await expect(review).toContainText('UNKNOWN')
    await expect(review).toContainText('No matching claim on file')

    // A second claim, created only now, so the import above never touched
    // it: the manual-match target for the noise line.
    const manual = await claimAwaitingPayment('Palesa', 'FIN-2')
    await manual.api.dispose()

    await review
      .getByRole('row', { name: /UNKNOWN/ })
      .getByRole('button', { name: 'Match' })
      .click()
    const match = page.getByRole('group', { name: /Match line UNKNOWN/ })
    await match.getByLabel(/Find the account/).fill('Palesa')
    await match.getByRole('button', { name: /Palesa Finline/ }).click()
    await match.getByLabel('Invoice').selectOption(manual.invoiceId)
    await expect(match.getByLabel('Amount (R)')).toHaveValue('50.00')
    await match.getByRole('button', { name: 'Match', exact: true }).click()
    await expect(review).not.toContainText('UNKNOWN')

    await page.getByRole('tab', { name: 'Payments' }).click()
    await expect(page).toHaveURL(/tab=payments/)
    const payRows = page.getByRole('table', { name: 'Payments' }).locator('tbody tr')
    await expect(
      payRows.filter({ hasText: 'Thandiwe' }).filter({ hasText: /R\s520\.00/ }),
    ).toBeVisible()
    await expect(
      payRows.filter({ hasText: 'Palesa' }).filter({ hasText: /R\s50\.00/ }),
    ).toBeVisible()

    await overpaidAccount('Omphile')
    await page.getByRole('tab', { name: 'Refunds' }).click()
    await expect(page).toHaveURL(/tab=refunds/)
    const creditRows = page
      .getByRole('table', { name: 'Accounts with credit' })
      .locator('tbody tr')
    const row = creditRows.filter({ hasText: 'Omphile' })
    await expect(row).toContainText(/R\s50\.00/)
    await row.getByRole('button', { name: 'Refund' }).click()
    const refund = page.getByRole('group', { name: /Refund Omphile/ })
    await expect(refund.getByLabel('Amount (R)')).toHaveValue('50.00')
    await refund.getByRole('button', { name: 'Refund', exact: true }).click()
    await expect(creditRows.filter({ hasText: 'Omphile' })).toHaveCount(0)
  })

  test('staff who can only view billing see no actions', async ({ page }) => {
    await signInAs(page, 'viewer@e2e.test', '/finance?tab=refunds')
    await expect(page.getByRole('tab', { name: 'Refunds' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Refund' })).toHaveCount(0)
    await page.getByRole('tab', { name: 'Remittances' }).click()
    await expect(
      page.getByRole('button', { name: 'Import ERA' }),
    ).toHaveCount(0)
    await page.getByRole('tab', { name: 'Debtors' }).click()
    await expect(page).toHaveURL(/tab=debtors/)
    await expect(
      page.getByRole('button', { name: 'Send statements' }),
    ).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Write off small balances' }),
    ).toHaveCount(0)
    await page.getByRole('tab', { name: 'Cash-up & Banking' }).click()
    await expect(page).toHaveURL(/tab=cashup/)
    await expect(
      page.getByRole('button', { name: 'Import bank statement' }),
    ).toHaveCount(0)
  })
})
