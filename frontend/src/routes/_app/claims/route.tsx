import { Outlet, createFileRoute } from '@tanstack/react-router'

import { requirePermission } from '#/lib/auth/guards'
import { navRule } from '#/lib/nav'

/** Everything under /claims needs billing.view. */
export const Route = createFileRoute('/_app/claims')({
  beforeLoad: () => requirePermission(navRule('/claims')),
  component: Outlet,
})
