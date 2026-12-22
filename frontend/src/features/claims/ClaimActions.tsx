/**
 * What staff can do to a claim: validate (shows every problem at once),
 * submit (only once ready), resubmit after a fix (only once rejected),
 * reverse with a reason (any non-terminal status), and the two invoice-level
 * corrections that end a claim's story without the switch: moving the
 * unpaid amount to the patient, and writing it off. One form at a time.
 */
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'

import { Button } from '#/components/ui/Button'
import { Alert, TextField } from '#/components/ui/Field'
import {
  JournalForm,
  TransferForm,
} from '../billing/corrections/CorrectionForms'
import { errorMessage } from '#/lib/api/errors'
import { useCan } from '#/lib/auth/session'
import {
  useResubmitClaim,
  useReverseClaim,
  useSubmitClaim,
  useValidateClaim,
} from './api'
import type { ClaimDetail, ValidationResult } from './types'
import type { Invoice } from '../billing/types'

type Action = 'reverse' | 'transfer' | 'journal'

export function ClaimActions({
  claim,
  invoice,
}: {
  claim: ClaimDetail
  invoice: Invoice
}) {
  const canManage = useCan('billing.manage')
  const canJournal = useCan('journals.manage')
  const navigate = useNavigate()
  const [open, setOpen] = useState<Action | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [validation, setValidation] = useState<ValidationResult | null>(null)

  const validate = useValidateClaim()
  const submit = useSubmitClaim()
  const resubmit = useResubmitClaim()

  if (!canManage && !canJournal) return null

  const terminal = ['paid', 'rejected', 'reversed'].includes(claim.status)
  const creditable = invoice.lines.some(
    (l) => l.amount_cents - l.credited_cents > 0,
  )

  const show = (a: Action) => {
    setDone(null)
    setOpen(a)
  }
  const close = (message: string | null) => {
    setOpen(null)
    if (message) setDone(message)
  }

  return (
    <section
      aria-label="Claim actions"
      className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        {canManage &&
          (claim.status === 'draft' || claim.status === 'ready') && (
            <Button
              variant="secondary"
              busy={validate.isPending}
              onClick={() => {
                setDone(null)
                validate.mutate(claim.id, {
                  onSuccess: (r) => setValidation(r),
                })
              }}
            >
              Validate
            </Button>
          )}
        {canManage && claim.status === 'ready' && (
          <Button
            busy={submit.isPending}
            onClick={() => {
              setDone(null)
              submit.mutate(claim.id, {
                onSuccess: () => setDone('Claim submitted.'),
              })
            }}
          >
            Submit
          </Button>
        )}
        {canManage && claim.status === 'rejected' && (
          <Button
            busy={resubmit.isPending}
            onClick={() => {
              resubmit.mutate(claim.id, {
                onSuccess: (r) =>
                  void navigate({
                    to: '/claims/$claimId',
                    params: { claimId: r.id },
                  }),
              })
            }}
          >
            Fix and resubmit
          </Button>
        )}
        {canManage && !terminal && (
          <Button
            variant="danger"
            onClick={() => show('reverse')}
            aria-expanded={open === 'reverse'}
          >
            Reverse
          </Button>
        )}
        {canJournal && invoice.medical_aid && (
          <Button
            variant="secondary"
            onClick={() => show('transfer')}
            aria-expanded={open === 'transfer'}
          >
            Move liability
          </Button>
        )}
        {canJournal && (
          <Button
            variant="secondary"
            disabled={!creditable}
            onClick={() => show('journal')}
            aria-expanded={open === 'journal'}
          >
            Write off
          </Button>
        )}
        {done && (
          <p role="status" className="text-sm text-muted">
            {done}
          </p>
        )}
      </div>

      {(validate.isError || submit.isError || resubmit.isError) && (
        <Alert>
          {errorMessage(validate.error ?? submit.error ?? resubmit.error)}
        </Alert>
      )}

      {validation && (
        <div role="status" className="text-sm">
          {validation.ok ? (
            <p className="text-success">
              No problems found. This claim is ready to submit.
            </p>
          ) : (
            <>
              <p className="mb-1 font-semibold text-danger">
                {validation.issues.length} problem
                {validation.issues.length === 1 ? '' : 's'} found:
              </p>
              <ul className="list-inside list-disc text-danger">
                {validation.issues.map((i, idx) => (
                  <li key={idx}>
                    {i.message}
                    {i.line_no !== null ? ` (line ${i.line_no})` : ''}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {open === 'reverse' && (
        <ReverseClaimForm claimId={claim.id} onDone={(m) => close(m)} />
      )}
      {open === 'transfer' && (
        <TransferForm invoice={invoice} onDone={(m) => close(m)} />
      )}
      {open === 'journal' && (
        <JournalForm invoice={invoice} onDone={(m) => close(m)} />
      )}
    </section>
  )
}

function ReverseClaimForm({
  claimId,
  onDone,
}: {
  claimId: string
  onDone: (message: string | null) => void
}) {
  const reverse = useReverseClaim()
  const [reason, setReason] = useState('')
  const trimmed = reason.trim()

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!trimmed) return
        reverse.mutate(
          { id: claimId, reason: trimmed },
          { onSuccess: () => onDone('Claim reversed.') },
        )
      }}
    >
      <TextField
        label="Reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        autoFocus
      />
      {reverse.isError && <Alert>{errorMessage(reverse.error)}</Alert>}
      <div className="flex gap-2">
        <Button
          type="submit"
          variant="danger"
          busy={reverse.isPending}
          disabled={!trimmed}
        >
          Reverse claim
        </Button>
        <Button type="button" variant="secondary" onClick={() => onDone(null)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
