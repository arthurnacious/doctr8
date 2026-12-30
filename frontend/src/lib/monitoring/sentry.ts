import * as Sentry from '@sentry/react'

// 13-digit runs (South African ID numbers) and anything email-shaped. Same
// shapes backend/tests/e2e/run.sh's "privacy" check looks for in the API's
// own logs — kept in sync deliberately, see docs/DECISIONS.md.
const ID_NUMBER_RE = /\b\d{13}\b/g
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g

function scrub(value: string): string {
  return value
    .replace(ID_NUMBER_RE, '[redacted]')
    .replace(EMAIL_RE, '[redacted]')
}

function scrubEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  if (event.message) event.message = scrub(event.message)

  for (const value of event.exception?.values ?? []) {
    if (value.value) value.value = scrub(value.value)
  }

  // Cookies carry the refresh token; headers can carry the access token.
  // Neither is patient data, but neither belongs in an error tracker either.
  if (event.request) {
    delete event.request.cookies
    delete event.request.headers
  }

  for (const breadcrumb of event.breadcrumbs ?? []) {
    if (breadcrumb.message) breadcrumb.message = scrub(breadcrumb.message)
    for (const key of Object.keys(breadcrumb.data ?? {})) {
      const value = breadcrumb.data![key]
      if (typeof value === 'string') breadcrumb.data![key] = scrub(value)
    }
  }

  return event
}

let initialized = false

/** Client-only: call once, as early as possible (see src/router.tsx). A
 * no-op without VITE_SENTRY_DSN, which is the normal case locally and in CI. */
export function initSentry() {
  if (initialized || typeof window === 'undefined') return
  const dsn = import.meta.env.VITE_SENTRY_DSN
  if (!dsn) return
  initialized = true

  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    // Every event — including request cookies/headers, which beforeSend
    // strips entirely — goes through scrubEvent before it's sent.
    beforeSend: scrubEvent,
  })
}
