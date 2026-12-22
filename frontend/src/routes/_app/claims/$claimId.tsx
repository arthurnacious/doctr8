import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'

import { Alert } from '#/components/ui/Field'
import { useInvoice } from '#/features/billing/api'
import { ClaimDetailView } from '#/features/claims/ClaimDetailView'
import { useClaim } from '#/features/claims/api'
import { ApiError, errorMessage } from '#/lib/api/errors'
import { useFollowAccount } from '#/lib/ws/useRealtime'
import type { ClaimDetail } from '#/features/claims/types'

export const Route = createFileRoute('/_app/claims/$claimId')({
  head: () => ({ meta: [{ title: 'Claim · doctr8' }] }),
  component: ClaimPage,
})

function ClaimPage() {
  const { claimId } = Route.useParams()
  const claim = useClaim(claimId)

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <Link
        to="/claims"
        className="inline-flex w-fit items-center gap-1 text-sm font-medium text-muted hover:text-text"
      >
        <ArrowLeft className="size-4" aria-hidden /> Back to claims
      </Link>

      {claim.isError ? (
        <Alert>
          {claim.error instanceof ApiError && claim.error.status === 404
            ? 'This claim could not be found.'
            : errorMessage(claim.error)}
        </Alert>
      ) : !claim.data ? (
        <p className="py-12 text-center text-sm text-muted">Loading claim…</p>
      ) : (
        <ClaimWithInvoice claim={claim.data} />
      )}
    </div>
  )
}

function ClaimWithInvoice({ claim }: { claim: ClaimDetail }) {
  const invoice = useInvoice(claim.invoice_id)
  useFollowAccount(claim.account_id)

  if (invoice.isError) return <Alert>{errorMessage(invoice.error)}</Alert>
  if (!invoice.data) {
    return (
      <p className="py-12 text-center text-sm text-muted">Loading invoice…</p>
    )
  }
  return <ClaimDetailView claim={claim} invoice={invoice.data} />
}
