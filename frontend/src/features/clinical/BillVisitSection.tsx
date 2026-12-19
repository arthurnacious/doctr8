import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/Button'
import { Alert } from '#/components/ui/Field'
import {
  fetchTariffPrice,
  useBillingContext,
  useCreateDraft,
} from '#/features/billing/draft/api'
import { emptyLine, randInput, toContent } from '#/features/billing/draft/model'
import type {
  DraftValues,
  Icd10Ref,
  LineValues,
} from '#/features/billing/draft/model'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import { clinicalKeys, useDiagnoses } from './api'
import type { Encounter } from './types'

const today = () => new Date().toISOString().slice(0, 10)

export function BillVisitSection({ encounter }: { encounter: Encounter }) {
  const canBill = useCan('billing.manage')
  if (!canBill) return null

  if (encounter.billing.status === 'draft')
    return (
      <Banner label="Draft invoice saved for this visit.">
        <Link
          to="/billing/drafts/$draftId"
          params={{ draftId: encounter.billing.id! }}
          className="text-sm font-medium text-accent hover:underline"
        >
          Open draft
        </Link>
      </Banner>
    )

  if (encounter.billing.status === 'invoiced')
    return (
      <Banner label="This visit has been invoiced.">
        <Link
          to="/billing/invoices/$invoiceId"
          params={{ invoiceId: encounter.billing.id! }}
          className="text-sm font-medium text-accent hover:underline"
        >
          View invoice
        </Link>
      </Banner>
    )

  return <BillVisitButton encounter={encounter} />
}

function Banner({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <section
      aria-label="Billing"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-panel p-5"
    >
      <p className="text-sm text-text">{label}</p>
      {children}
    </section>
  )
}

function BillVisitButton({ encounter }: { encounter: Encounter }) {
  const navigate = useNavigate()
  const accountId = encounter.patient.account_id
  const context = useBillingContext(accountId)
  const diagnoses = useDiagnoses(encounter.id)
  const create = useCreateDraft()
  const qc = useQueryClient()
  const [billing, setBilling] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function billVisit() {
    setError(null)
    setBilling(true)
    try {
      const date = today()
      const icd10: Array<Icd10Ref> = (diagnoses.data ?? []).map((d) => ({
        code: d.icd10_code,
        description: d.description,
        valid_as_primary: d.valid_as_primary,
        sex: d.sex,
        min_age_years: d.min_age_years,
        max_age_years: d.max_age_years,
      }))
      const planId = context.data?.medical_aid?.plan_id

      const tariffs = encounter.default_tariff_codes
      const lines: Array<LineValues> =
        tariffs.length > 0
          ? await Promise.all(
              tariffs.map(async (t) => {
                const line = emptyLine(date)
                line.item = { kind: 'tariff', code: t.code, description: t.description }
                line.icd10 = icd10
                const price = await fetchTariffPrice(t.code, planId, date)
                if (price) {
                  line.tariff_price = price
                  line.unit_price = randInput(price.cents)
                }
                return line
              }),
            )
          : [{ ...emptyLine(date), icd10 }]

      const values: DraftValues = {
        patient_id: encounter.patient.patient_id,
        invoice_date: date,
        treating_provider_id: encounter.practitioner_id,
        referring_provider_id: '',
        service_centre_id: '',
        place_of_service: '',
        authorisation_number: '',
        lines,
      }

      const draft = await create.mutateAsync({
        account_id: accountId,
        encounter_id: encounter.id,
        content: toContent(values),
      })
      await qc.invalidateQueries({ queryKey: clinicalKeys.encounter(encounter.id) })
      void qc.invalidateQueries({ queryKey: ['clinical', 'visits'] })
      await navigate({
        to: '/billing/drafts/$draftId',
        params: { draftId: draft.id },
      })
    } catch (e) {
      setError(e)
    } finally {
      setBilling(false)
    }
  }

  return (
    <section
      aria-label="Billing"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-panel p-5"
    >
      <p className="text-sm text-muted">This visit hasn't been billed yet.</p>
      <div className="flex flex-col items-end gap-2">
        <Button busy={billing} onClick={() => void billVisit()}>
          Bill this visit
        </Button>
        {error ? <Alert>{errorMessage(error)}</Alert> : null}
      </div>
    </section>
  )
}
