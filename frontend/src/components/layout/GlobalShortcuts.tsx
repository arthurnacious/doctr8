/**
 * Shortcuts that work from anywhere in the app, not tied to one screen.
 * Mounted once in the app layout. Ctrl/Cmd+K works for everyone; every
 * chord below only fires with power mode on (gated by `powerModeOnly`,
 * checked in the registry — not by whether this component runs).
 */
import { useNavigate } from '@tanstack/react-router'

import { openCommandPalette } from '#/lib/command-palette'
import { navRule } from '#/lib/nav'
import { getPatientContext } from '#/lib/shortcuts/patientContext'
import { useShortcut } from '#/lib/shortcuts/useShortcut'
import { openShortcutsOverlay } from '#/lib/shortcuts/overlay'

export function GlobalShortcuts() {
  const navigate = useNavigate()

  useShortcut(
    {
      id: 'global.open-palette',
      keys: 'mod+k',
      label: 'Search patients, actions and pages',
      group: 'General',
      scope: 'global',
    },
    openCommandPalette,
  )

  useShortcut(
    {
      id: 'global.shortcuts-overlay',
      keys: '?',
      label: 'Show shortcuts for this screen',
      group: 'General',
      scope: 'global',
      powerModeOnly: true,
    },
    openShortcutsOverlay,
  )

  // Navigation chords: G then a letter.
  useShortcut(
    {
      id: 'nav.dashboard',
      keys: 'g d',
      label: 'Go to dashboard',
      group: 'Navigation',
      scope: 'global',
      powerModeOnly: true,
      permission: navRule('/'),
    },
    () => void navigate({ to: '/' }),
  )
  useShortcut(
    {
      id: 'nav.diary',
      keys: 'g a',
      label: 'Go to diary',
      group: 'Navigation',
      scope: 'global',
      powerModeOnly: true,
      permission: navRule('/diary'),
    },
    () => void navigate({ to: '/diary' }),
  )
  useShortcut(
    {
      id: 'nav.patients',
      keys: 'g p',
      label: 'Go to patients',
      group: 'Navigation',
      scope: 'global',
      powerModeOnly: true,
      permission: navRule('/patients'),
    },
    () => void navigate({ to: '/patients' }),
  )
  useShortcut(
    {
      id: 'nav.billing',
      keys: 'g b',
      label: 'Go to billing',
      group: 'Navigation',
      scope: 'global',
      powerModeOnly: true,
      permission: navRule('/billing'),
    },
    () => void navigate({ to: '/billing' }),
  )
  useShortcut(
    {
      id: 'nav.claims',
      keys: 'g c',
      label: 'Go to claims',
      group: 'Navigation',
      scope: 'global',
      powerModeOnly: true,
      permission: navRule('/claims'),
    },
    () => void navigate({ to: '/claims' }),
  )
  useShortcut(
    {
      id: 'nav.finance',
      keys: 'g f',
      label: 'Go to finance',
      group: 'Navigation',
      scope: 'global',
      powerModeOnly: true,
      permission: navRule('/finance'),
    },
    () => void navigate({ to: '/finance' }),
  )
  useShortcut(
    {
      id: 'nav.settings',
      keys: 'g s',
      label: 'Go to settings',
      group: 'Navigation',
      scope: 'global',
      powerModeOnly: true,
      permission: navRule('/settings'),
    },
    () => void navigate({ to: '/settings' }),
  )

  // Create chords: N then a letter. With a patient's file open, these act on
  // that patient directly; otherwise they go to a sensible starting point.
  useShortcut(
    {
      id: 'create.booking',
      keys: 'n b',
      label: 'New booking',
      group: 'Create',
      scope: 'global',
      powerModeOnly: true,
      permission: 'appointments.book',
    },
    () => {
      const ctx = getPatientContext()
      void navigate({
        to: '/diary',
        search: ctx ? { patient: ctx.patientId, patientLabel: ctx.label } : {},
      })
    },
  )
  useShortcut(
    {
      id: 'create.patient-file',
      keys: 'n p',
      label: 'New patient file',
      group: 'Create',
      scope: 'global',
      powerModeOnly: true,
      permission: 'patients.manage',
    },
    () => void navigate({ to: '/patients/new' }),
  )
  useShortcut(
    {
      id: 'create.invoice',
      keys: 'n i',
      label: 'New invoice',
      group: 'Create',
      scope: 'global',
      powerModeOnly: true,
      permission: 'billing.manage',
    },
    () => {
      const ctx = getPatientContext()
      void (ctx
        ? navigate({
            to: '/patients/file/$accountId',
            params: { accountId: ctx.accountId },
            search: { patient: ctx.patientId, tab: 'billing', intent: 'invoice' },
          })
        : navigate({ to: '/patients', search: { intent: 'invoice' } }))
    },
  )
  useShortcut(
    {
      id: 'create.payment',
      keys: 'n r',
      label: 'Record payment',
      group: 'Create',
      scope: 'global',
      powerModeOnly: true,
      permission: 'payments.manage',
    },
    () => {
      const ctx = getPatientContext()
      void (ctx
        ? navigate({
            to: '/patients/file/$accountId',
            params: { accountId: ctx.accountId },
            search: { patient: ctx.patientId, tab: 'billing', intent: 'payment' },
          })
        : navigate({ to: '/patients', search: { intent: 'payment' } }))
    },
  )

  return null
}
