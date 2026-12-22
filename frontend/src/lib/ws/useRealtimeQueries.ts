import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { getRealtime } from './useRealtime'
import type { QueryClient } from '@tanstack/react-query'
import type { RealtimeMessage } from './realtime'

/**
 * Turn realtime events into query invalidations. Events carry ids only;
 * the refetch goes through the API, so permissions are always checked.
 */
const BILLING_EVENTS = new Set([
  'account.balance_changed',
  'invoice.created',
  'invoice.credited',
  'claim.status_changed',
  'remittance.received',
  'remittance.allocated',
])

export function invalidateFor(qc: QueryClient, msg: RealtimeMessage): void {
  if (msg.type === 'resync') {
    void qc.invalidateQueries()
    return
  }
  if (msg.type !== 'event') return
  if (BILLING_EVENTS.has(msg.event)) {
    // Payments, remittances, claims, credits, liability moves and journals
    // change statements, invoices and invoice lists. Only queries on screen
    // refetch, so being broad is cheap.
    if (msg.account_id) {
      void qc.invalidateQueries({
        queryKey: ['billing', 'statement', msg.account_id],
      })
    }
    void qc.invalidateQueries({ queryKey: ['billing', 'invoice'] })
    void qc.invalidateQueries({ queryKey: ['billing', 'invoices'] })
    void qc.invalidateQueries({ queryKey: ['claims'] })
    void qc.invalidateQueries({ queryKey: ['finance'] })
  }
  if (msg.event === 'patient_file.changed') {
    void qc.invalidateQueries({ queryKey: ['patients', 'list'] })
    if (msg.account_id) {
      void qc.invalidateQueries({
        queryKey: ['patients', 'file', msg.account_id],
      })
      void qc.invalidateQueries({
        queryKey: ['patients', 'membership-history', msg.account_id],
      })
    }
    // A person's details may have changed; refetch whichever are on screen.
    void qc.invalidateQueries({ queryKey: ['patients', 'person'] })
    // So does the medical aid (plan, number) shown in an edit form.
    void qc.invalidateQueries({ queryKey: ['patients', 'membership'] })
    // A document may have been uploaded, deleted, or moved by a merge.
    void qc.invalidateQueries({ queryKey: ['patients', 'documents'] })
  }
  if (msg.event === 'dashboard.changed') {
    void qc.invalidateQueries({ queryKey: ['reports'] })
  }
  if (msg.event === 'encounter.status_changed') {
    void qc.invalidateQueries({ queryKey: ['clinical', 'encounter', msg.id] })
    void qc.invalidateQueries({ queryKey: ['clinical', 'visits'] })
  }
  if (msg.event === 'appointment.changed') {
    // Every open diary (any date range, any practitioner) refetches, so a
    // booking, move, cancellation or status change made by someone else
    // shows up without a reload.
    void qc.invalidateQueries({ queryKey: ['booking', 'appointments'] })
    void qc.invalidateQueries({ queryKey: ['booking', 'free-slots'] })
  }
}

export function useRealtimeQueries(): void {
  const qc = useQueryClient()
  useEffect(() => getRealtime().subscribe((m) => invalidateFor(qc, m)), [qc])
}
