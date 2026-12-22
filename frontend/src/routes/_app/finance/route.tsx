import { Outlet, createFileRoute } from '@tanstack/react-router'

import { requirePermission } from '#/lib/auth/guards'
import { navRule } from '#/lib/nav'

/** Everything under /finance needs billing.view. */
export const Route = createFileRoute('/_app/finance')({
  beforeLoad: () => requirePermission(navRule('/finance')),
  component: Outlet,
})
