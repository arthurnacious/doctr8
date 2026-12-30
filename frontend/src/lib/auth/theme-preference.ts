import { useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import { applyThemePreference, getThemePreference } from '#/lib/theme'
import { getSession, setSession } from './session'
import type { SessionState, UserSummary } from './session'
import type { ThemePreference } from '#/lib/theme'

/** Updates the signed-in user's theme_preference in place. */
function setSessionThemePreference(theme: ThemePreference): void {
  const session = getSession()
  if (session.status !== 'signed_in') return
  setSession({ ...session, user: { ...session.user, theme_preference: theme } })
}

/**
 * PUT /users/me/theme-preference: follows the user across devices, next to
 * power_mode. Applies instantly and locally first (no flash, no waiting on
 * the network), then persists in the background — a failed request (not
 * signed in yet, offline) just means it stays this-browser-only for now.
 */
export function useSetThemePreference() {
  const mutation = useMutation({
    mutationFn: (theme: ThemePreference) =>
      api<UserSummary>('/users/me/theme-preference', {
        method: 'PUT',
        json: { theme },
      }),
    onSuccess: (user) =>
      setSessionThemePreference(user.theme_preference as ThemePreference),
  })
  return {
    ...mutation,
    setTheme: (theme: ThemePreference) => {
      applyThemePreference(theme)
      mutation.mutate(theme)
    },
  }
}

/**
 * Once signed in, the backend's saved preference is the source of truth
 * (it follows the user across devices); reconcile this browser to it if
 * they differ, so a preference set elsewhere actually takes effect here.
 * Call once with the current session, near the app's root.
 */
export function useSyncThemeWithSession(session: SessionState): void {
  useEffect(() => {
    if (session.status !== 'signed_in') return
    const serverPref = session.user.theme_preference as ThemePreference
    if (serverPref !== getThemePreference()) applyThemePreference(serverPref)
  }, [session])
}
