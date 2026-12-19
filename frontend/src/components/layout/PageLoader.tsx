import { Logo } from './Logo'

/**
 * Shown while a route is still resolving — chiefly the brief window on
 * landing or a hard refresh where the session check hasn't settled yet, so
 * the app shell has nothing to render. Without this the screen is blank
 * for that window.
 */
export function PageLoader() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-page">
      <div role="status" aria-label="Loading" className="animate-pulse">
        <Logo />
      </div>
    </div>
  )
}
