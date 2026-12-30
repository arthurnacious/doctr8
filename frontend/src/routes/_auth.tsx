import { Outlet, createFileRoute, useLocation } from '@tanstack/react-router'

import { Logo } from '#/components/layout/Logo'
import { ThemeToggle } from '#/components/layout/ThemeToggle'
import { useSystemThemeListener } from '#/lib/theme'

/** Sign-in screens: centred content, no sidebar, the mark in the corner. */
export const Route = createFileRoute('/_auth')({
  // Auth state only exists in the browser (the token is in memory).
  ssr: false,
  component: AuthLayout,
})

function AuthLayout() {
  useSystemThemeListener()
  const location = useLocation()

  // Sign-in gets the brand's full split layout; every other auth screen
  // (two-step, choose-practice) keeps the plain centred-card chrome.
  if (location.pathname === '/sign-in') {
    return (
      <div className="grid min-h-dvh lg:grid-cols-2">
        <div className="on-navy hidden flex-col justify-between border-border bg-sidebar p-10 lg:flex lg:border-r">
          <Logo withWordmark={false} size="lg" />
          <p className="max-w-sm text-2xl font-light leading-snug text-on-navy">
            Patient files, bookings and medical aid claims, in one calm place.
          </p>
          <span />
        </div>
        <div className="flex min-h-dvh flex-col bg-page">
          <header className="flex items-center justify-between p-4 sm:p-6 lg:justify-end">
            <span className="lg:hidden">
              <Logo />
            </span>
            <ThemeToggle />
          </header>
          <main className="flex flex-1 items-center justify-center px-4 pb-24">
            <Outlet />
          </main>
        </div>
      </div>
    )
  }

  return (
    <div className="relative min-h-dvh bg-page">
      <header className="absolute inset-x-0 top-0 flex items-center justify-between p-4 sm:p-6">
        <Logo />
        <ThemeToggle />
      </header>
      <main className="flex min-h-dvh items-center justify-center px-4 py-24">
        <div className="w-full max-w-4xl">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
