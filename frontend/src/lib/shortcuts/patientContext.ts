/**
 * Which patient's file the user is currently looking at, if any. Set by the
 * file page while it's mounted. The command palette uses this to put that
 * patient's own actions first ("context actions").
 */
import { useEffect, useSyncExternalStore } from 'react'

export interface PatientContext {
  accountId: string
  patientId: string
  /** "Mokoena, Naledi (00)" — enough to tell the palette's entries apart. */
  label: string
}

let current: PatientContext | null = null
const listeners = new Set<() => void>()

function notify(): void {
  for (const l of listeners) l()
}

export function setPatientContext(ctx: PatientContext | null): void {
  current = ctx
  notify()
}

export function getPatientContext(): PatientContext | null {
  return current
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePatientContext(): PatientContext | null {
  return useSyncExternalStore(subscribe, getPatientContext, () => null)
}

/** Call from the patient file page: sets the context while mounted, clears it on leaving. */
export function useProvidePatientContext(ctx: PatientContext | undefined): void {
  const { accountId, patientId, label } = ctx ?? {}
  useEffect(() => {
    if (!accountId || !patientId) return
    setPatientContext({ accountId, patientId, label: label ?? '' })
    return () => setPatientContext(null)
  }, [accountId, patientId, label])
}
