import { useCallback, useEffect, useState } from 'react'
import {
  Outlet,
  createFileRoute,
  useLocation,
  useNavigate,
} from '@tanstack/react-router'

import { CommandPalette } from '#/features/command-palette/CommandPalette'
import { GlobalShortcuts } from '#/components/layout/GlobalShortcuts'
import { MobileNav } from '#/components/layout/MobileNav'
import { ShortcutsOverlay } from '#/components/layout/ShortcutsOverlay'
import { Sidebar } from '#/components/layout/Sidebar'
import { TopBar } from '#/components/layout/TopBar'
import { signOut, switchPractice } from '#/lib/auth/actions'
import { requireSignedIn } from '#/lib/auth/guards'
import { useSession } from '#/lib/auth/session'
import { useSyncThemeWithSession } from '#/lib/auth/theme-preference'
import { ShortcutListener } from '#/lib/shortcuts/ShortcutListener'
import { useSystemThemeListener } from '#/lib/theme'
import { useRealtime } from '#/lib/ws/useRealtime'
import { useRealtimeQueries } from '#/lib/ws/useRealtimeQueries'

/** Signed-in app: sidebar (a menu on small screens) and a top bar. */
export const Route = createFileRoute('/_app')({
  // The session only exists in the browser, so guard and render there.
  ssr: false,
  beforeLoad: ({ location }) => requireSignedIn(location),
  component: AppLayout,
})

function AppLayout() {
  const session = useSession()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [switching, setSwitching] = useState(false)
  const closeMenu = useCallback(() => setMenuOpen(false), [])

  useRealtime(session)
  useRealtimeQueries()
  useSystemThemeListener()
  useSyncThemeWithSession(session)

  // The session ended underneath us (refresh failed, or another tab signed
  // out): back to sign in, returning here afterwards if it expired.
  useEffect(() => {
    if (session.status !== 'signed_out') return
    const expired = session.reason === 'expired'
    void navigate({
      to: '/sign-in',
      search: expired ? { redirect: location.href, expired: true } : {},
      replace: true,
    })
  }, [session, navigate, location.href])

  const onSwitchPractice = useCallback(
    (id: string) => {
      setSwitching(true)
      switchPractice(id)
        .then(() => navigate({ to: '/' }))
        .catch(() => {
          // A failed switch leaves the current practice in place; a dead
          // session is handled by the effect above.
        })
        .finally(() => setSwitching(false))
    },
    [navigate],
  )

  const onSignOut = useCallback(() => {
    void signOut()
  }, [])

  if (session.status !== 'signed_in') return null

  const sidebar = (
    <Sidebar
      session={session}
      onSwitchPractice={onSwitchPractice}
      onSignOut={onSignOut}
      switching={switching}
      onNavigate={closeMenu}
    />
  )

  return (
    <div className="app-shell min-h-dvh bg-page lg:grid lg:grid-cols-[16rem_1fr] lg:gap-[18px] lg:p-[18px]">
      <ShortcutListener powerModeOn={session.user.power_mode} />
      <GlobalShortcuts />
      <CommandPalette />
      <ShortcutsOverlay powerModeOn={session.user.power_mode} />
      <aside className="no-print on-navy sticky top-[18px] hidden h-[calc(100dvh-36px)] rounded-2xl border border-border bg-sidebar lg:block">
        {sidebar}
      </aside>
      <MobileNav open={menuOpen} onClose={closeMenu}>
        {sidebar}
      </MobileNav>
      <div className="flex min-w-0 flex-col">
        <TopBar menuOpen={menuOpen} onOpenMenu={() => setMenuOpen(true)} />
        <main className="app-main flex-1 px-4 py-6 sm:px-8 lg:px-0 lg:py-0">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
