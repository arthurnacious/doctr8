import { useMutation } from '@tanstack/react-query'

import { api } from '#/lib/api/client'
import { setPowerMode } from './session'
import type { UserSummary } from './session'

/** PUT /users/me/power-mode: follows the user across devices. */
export function useTogglePowerMode() {
  return useMutation({
    mutationFn: (enabled: boolean) =>
      api<UserSummary>('/users/me/power-mode', {
        method: 'PUT',
        json: { enabled },
      }),
    onSuccess: (user) => setPowerMode(user.power_mode),
  })
}
