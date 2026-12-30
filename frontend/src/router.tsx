import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'

import { routeTree } from './routeTree.gen'
import { PageLoader } from './components/layout/PageLoader'
import { getContext } from './integrations/tanstack-query/root-provider'
import { initTabSync } from './lib/auth/lifecycle'
import { getSession, subscribe } from './lib/auth/session'
import { initSentry } from './lib/monitoring/sentry'

export function getRouter() {
  initSentry()
  const context = getContext()

  const router = createTanStackRouter({
    routeTree,
    context,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    // The session check on landing/hard refresh is the one beforeLoad
    // that's genuinely async; show something rather than a blank page
    // while it's in flight.
    defaultPendingComponent: PageLoader,
    defaultPendingMs: 300,
    defaultPendingMinMs: 200,
    // Lets navigation feel like pushing/popping a screen onto a stack on
    // small screens (styles.css); a media query keeps desktop instant.
    defaultViewTransition: true,
  })

  setupRouterSsrQueryIntegration({ router, queryClient: context.queryClient })

  if (typeof window !== 'undefined') {
    initTabSync()
    router.subscribe(
      'onBeforeNavigate',
      ({ fromLocation, toLocation, pathChanged }) => {
        if (!pathChanged) return
        const direction =
          fromLocation &&
          pathDepth(toLocation.pathname) < pathDepth(fromLocation.pathname)
            ? 'pop'
            : 'push'
        document.documentElement.dataset.navDirection = direction
      },
    )
    // Data belongs to one user in one practice. When either changes (sign
    // out, switching practice, another tab), drop every cached query and
    // re-run route guards so permissions apply immediately.
    let scope = scopeKey()
    subscribe(() => {
      const next = scopeKey()
      if (next === scope) return
      scope = next
      context.queryClient.clear()
      void router.invalidate()
    })
  }

  return router
}

function pathDepth(pathname: string): number {
  return pathname.split('/').filter(Boolean).length
}

function scopeKey(): string {
  const s = getSession()
  return s.status === 'signed_in'
    ? `${s.user.id}:${s.practice?.id ?? ''}`
    : s.status
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
