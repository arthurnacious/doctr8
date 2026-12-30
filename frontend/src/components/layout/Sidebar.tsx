import { Link } from '@tanstack/react-router'
import { LogOut, Plus } from 'lucide-react'

import { IconButton } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { Logo } from './Logo'
import { PowerModeToggle } from './PowerModeToggle'
import { PracticeSwitcher } from './PracticeSwitcher'
import { ThemeToggle } from './ThemeToggle'
import { useRejectedClaimsCount } from '#/features/claims/api'
import { initials, useCan } from '#/lib/auth/session'
import { NAV_CHORDS, visibleNav } from '#/lib/nav'
import { usePatientContext } from '#/lib/shortcuts/patientContext'
import type { SessionState } from '#/lib/auth/session'

interface Props {
  session: SessionState
  onSwitchPractice: (practiceId: string) => void
  onSignOut: () => void
  switching?: boolean
  /** Called after a navigation link is followed (closes the mobile menu). */
  onNavigate?: () => void
}

/**
 * Sidebar contents, shared by the desktop column and the mobile menu.
 * Always on a navy surface (`.on-navy` in `_app.tsx`/`MobileNav.tsx`
 * wraps it), whatever the app's light/dark theme is.
 */
export function Sidebar({
  session,
  onSwitchPractice,
  onSignOut,
  switching,
  onNavigate,
}: Props) {
  const signedIn = session.status === 'signed_in' ? session : null
  const items = signedIn?.practice ? visibleNav(signedIn.permissions) : []
  const powerModeOn = Boolean(signedIn?.user.power_mode)
  const canStartConsultation = useCan('encounters.manage')
  const showsClaims = items.some((i) => i.to === '/claims')
  const rejectedClaims = useRejectedClaimsCount(showsClaims)
  const patientContext = usePatientContext()

  return (
    <div className="flex h-full flex-col gap-5 p-3">
      <div className="flex min-h-11 items-center px-2">
        <Link to="/" onClick={onNavigate} className="rounded-lg">
          <Logo />
        </Link>
      </div>

      {canStartConsultation &&
        (patientContext ? (
          <Link
            to="/patients/file/$accountId"
            params={{ accountId: patientContext.accountId }}
            search={{ patient: patientContext.patientId }}
            onClick={onNavigate}
            className="glow-live flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-teal px-4 text-sm font-semibold text-on-teal"
          >
            <Plus className="size-4" aria-hidden="true" />
            New consultation
          </Link>
        ) : (
          <Link
            to="/patients"
            onClick={onNavigate}
            className="glow-live flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-teal px-4 text-sm font-semibold text-on-teal"
          >
            <Plus className="size-4" aria-hidden="true" />
            New consultation
          </Link>
        ))}

      {signedIn && (
        <PracticeSwitcher
          current={signedIn.practice}
          practices={signedIn.practices}
          onSwitch={onSwitchPractice}
          busy={switching}
        />
      )}

      <nav aria-label="Main" className="flex-1 overflow-y-auto">
        <ul className="flex flex-col gap-0.5">
          {items.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link
                to={to}
                onClick={onNavigate}
                activeOptions={{ exact: to === '/' }}
                aria-label={
                  to === '/claims' && rejectedClaims.data
                    ? `${label}, ${rejectedClaims.data} rejected`
                    : undefined
                }
                className="flex min-h-11 items-center gap-3 rounded-full px-3 text-sm font-medium text-muted transition-colors hover:bg-card hover:text-text data-[status=active]:glow-active data-[status=active]:bg-[#f1f4f6] data-[status=active]:text-[#243858]"
              >
                <Icon className="size-5 shrink-0" aria-hidden="true" />
                <span className="flex-1">{label}</span>
                {to === '/claims' && Boolean(rejectedClaims.data) && (
                  <span
                    aria-hidden="true"
                    className="rounded-full bg-warn px-2 py-0.5 text-xs font-semibold text-on-warn"
                  >
                    {rejectedClaims.data && rejectedClaims.data > 99
                      ? '99+'
                      : rejectedClaims.data}
                  </span>
                )}
                {powerModeOn && <Kbd keys={NAV_CHORDS[to]} />}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {signedIn && (
        <div className="flex items-center gap-2 border-t border-border pt-3">
          <span
            aria-hidden="true"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-raised text-xs font-bold text-text"
          >
            {initials(signedIn.user.full_name)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-text">
              {signedIn.user.full_name}
            </span>
            <span className="block truncate text-xs text-subtle">
              {signedIn.user.email}
            </span>
          </span>
          <PowerModeToggle user={signedIn.user} />
          <ThemeToggle />
          <IconButton label="Sign out" onClick={onSignOut}>
            <LogOut className="size-5" aria-hidden="true" />
          </IconButton>
        </div>
      )}
    </div>
  )
}
