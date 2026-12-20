import { Zap } from 'lucide-react'

import { IconButton } from '../ui/Button'
import { useTogglePowerMode } from '#/lib/auth/power-mode'
import type { UserSummary } from '#/lib/auth/session'

export function PowerModeToggle({ user }: { user: UserSummary }) {
  const toggle = useTogglePowerMode()
  const on = user.power_mode

  return (
    <IconButton
      label={on ? 'Turn off power mode' : 'Turn on power mode'}
      aria-pressed={on}
      onClick={() => toggle.mutate(!on)}
      className={on ? 'text-accent' : undefined}
    >
      <Zap className="size-5" aria-hidden="true" fill={on ? 'currentColor' : 'none'} />
    </IconButton>
  )
}
