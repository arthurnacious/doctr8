import { Monitor, Moon, Sun } from 'lucide-react'

import { useSetThemePreference } from '#/lib/auth/theme-preference'
import { useThemePreference } from '#/lib/theme'
import type { ThemePreference } from '#/lib/theme'

const OPTIONS: ReadonlyArray<{
  value: ThemePreference
  label: string
  icon: typeof Sun
}> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
]

/** A compact Light / Dark / System picker: the user menu and settings use it. */
export function ThemeToggle() {
  const preference = useThemePreference()
  const { setTheme } = useSetThemePreference()

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className="inline-flex items-center gap-0.5 rounded-full border border-border bg-card p-0.5"
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = preference === value
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => setTheme(value)}
            className={`inline-flex size-8 items-center justify-center rounded-full transition-colors ${
              active
                ? 'glow-active bg-surface text-navy-text'
                : 'text-muted hover:text-text'
            }`}
          >
            <Icon className="size-4" aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )
}
