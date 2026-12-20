/**
 * The last patients a user opened from the command palette or the patient
 * list, kept per user per practice (so switching practice doesn't surface
 * someone else's patients) and capped at 10. Browser storage only — it's
 * just a shortcut, never the record of truth.
 */
const MAX_RECENT = 10

export interface RecentPatient {
  accountId: string
  patientId: string
  label: string
  description?: string
  at: number
}

function storageKey(userId: string, practiceId: string): string {
  return `doctr8.recent-patients.${userId}.${practiceId}`
}

function read(key: string): Array<RecentPatient> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as Array<RecentPatient>) : []
  } catch {
    return []
  }
}

function write(key: string, items: Array<RecentPatient>): void {
  try {
    localStorage.setItem(key, JSON.stringify(items))
  } catch {
    // Private mode or blocked storage: recent items just won't persist.
  }
}

export function listRecentPatients(
  userId: string,
  practiceId: string,
): Array<RecentPatient> {
  return read(storageKey(userId, practiceId))
}

export function recordRecentPatient(
  userId: string,
  practiceId: string,
  entry: Omit<RecentPatient, 'at'>,
): void {
  const key = storageKey(userId, practiceId)
  const rest = read(key).filter(
    (r) => r.accountId !== entry.accountId || r.patientId !== entry.patientId,
  )
  write(key, [{ ...entry, at: Date.now() }, ...rest].slice(0, MAX_RECENT))
}
