/**
 * The command palette's static sections: actions, navigation, settings and
 * recently opened patients. Patient search (the other section) is live and
 * lives in patients.ts instead.
 */
import {
  CalendarPlus,
  Clock,
  FileText,
  Landmark,
  Monitor,
  Moon,
  Printer,
  Receipt,
  Stethoscope,
  Sun,
  UserPlus,
  Users2,
} from 'lucide-react'
import type { useNavigate } from '@tanstack/react-router'

import { getPatientContext } from '#/lib/shortcuts/patientContext'
import { switchPractice } from '#/lib/auth/actions'
import { useCan, useSession } from '#/lib/auth/session'
import { useSetThemePreference } from '#/lib/auth/theme-preference'
import { visibleNav } from '#/lib/nav'
import { listRecentPatients } from './recent'
import type { PaletteItem } from './types'

type Navigate = ReturnType<typeof useNavigate>

/** "for Mokoena, Naledi (00)", or "" with no patient open right now. */
function forContext(): {
  suffix: string
  accountId?: string
  patientId?: string
  label?: string
} {
  const ctx = getPatientContext()
  return ctx
    ? {
        suffix: ` for ${ctx.label}`,
        accountId: ctx.accountId,
        patientId: ctx.patientId,
        label: ctx.label,
      }
    : { suffix: '' }
}

export function useActionItems(navigate: Navigate): Array<PaletteItem> {
  const canBook = useCan('appointments.book')
  const canCreateFile = useCan('patients.manage')
  const canInvoice = useCan('billing.manage')
  const canPay = useCan('payments.manage')
  const canStart = useCan('encounters.manage')
  const canPrint = useCan('billing.view')
  const session = useSession()

  const items: Array<PaletteItem> = []

  // Context-bound first, so they lead the section while a patient's file is open.
  if (canInvoice) {
    const { suffix, accountId, patientId } = forContext()
    items.push({
      id: 'action.new-invoice',
      section: 'actions',
      label: `New invoice${suffix}`,
      icon: Receipt,
      shortcut: 'n i',
      run: () =>
        accountId
          ? void navigate({
              to: '/patients/file/$accountId',
              params: { accountId },
              search: { patient: patientId, tab: 'billing', intent: 'invoice' },
            })
          : void navigate({ to: '/patients', search: { intent: 'invoice' } }),
    })
  }
  if (canPay) {
    const { suffix, accountId, patientId } = forContext()
    items.push({
      id: 'action.record-payment',
      section: 'actions',
      label: `Record payment${suffix}`,
      icon: Landmark,
      shortcut: 'n r',
      run: () =>
        accountId
          ? void navigate({
              to: '/patients/file/$accountId',
              params: { accountId },
              search: { patient: patientId, tab: 'billing', intent: 'payment' },
            })
          : void navigate({ to: '/patients', search: { intent: 'payment' } }),
    })
  }
  if (canStart) {
    const { suffix, accountId, patientId } = forContext()
    items.push({
      id: 'action.start-consultation',
      section: 'actions',
      label: `Start consultation${suffix}`,
      icon: Stethoscope,
      run: () =>
        accountId
          ? void navigate({
              to: '/patients/file/$accountId',
              params: { accountId },
              search: { patient: patientId },
            })
          : void navigate({ to: '/patients' }),
    })
  }
  if (canPrint) {
    const { suffix, accountId } = forContext()
    items.push({
      id: 'action.print-statement',
      section: 'actions',
      label: `Print statement${suffix}`,
      icon: Printer,
      run: () =>
        accountId
          ? void navigate({
              to: '/patients/statement/$accountId',
              params: { accountId },
              search: { autoprint: true },
            })
          : void navigate({ to: '/patients' }),
    })
  }

  if (canBook) {
    const { suffix, patientId, label } = forContext()
    items.push({
      id: 'action.new-booking',
      section: 'actions',
      label: `New booking${suffix}`,
      icon: CalendarPlus,
      shortcut: 'n b',
      run: () =>
        void navigate({
          to: '/diary',
          search: patientId ? { patient: patientId, patientLabel: label } : {},
        }),
    })
  }
  if (canCreateFile) {
    items.push({
      id: 'action.new-patient-file',
      section: 'actions',
      label: 'New patient file',
      icon: UserPlus,
      shortcut: 'n p',
      run: () => void navigate({ to: '/patients/new' }),
    })
  }

  if (session.status === 'signed_in') {
    for (const practice of session.practices) {
      if (practice.id === session.practice?.id) continue
      items.push({
        id: `action.switch-practice.${practice.id}`,
        section: 'actions',
        label: `Switch to ${practice.name}`,
        icon: Users2,
        run: () => {
          switchPractice(practice.id)
            .then(() => navigate({ to: '/' }))
            .catch(() => {
              // A failed switch leaves the current practice in place.
            })
        },
      })
    }
  }

  return items
}

export function useNavigationItems(navigate: Navigate): Array<PaletteItem> {
  const session = useSession()
  const items =
    session.status === 'signed_in' && session.practice
      ? visibleNav(session.permissions)
      : []
  return items.map((item) => ({
    id: `nav.${item.to}`,
    section: 'navigation',
    label: item.label,
    icon: item.icon,
    run: () => void navigate({ to: item.to }),
  }))
}

export function useSettingsItems(navigate: Navigate): Array<PaletteItem> {
  const canBooking = useCan('booking.manage_settings')
  if (!canBooking) return []
  const tabs = [
    { id: 'appointment-types', label: 'Appointment types' },
    { id: 'locations', label: 'Locations & rooms' },
    { id: 'working-hours', label: 'Working hours' },
  ] as const
  return tabs.map((t) => ({
    id: `settings.${t.id}`,
    section: 'settings',
    label: t.label,
    icon: FileText,
    run: () => void navigate({ to: '/settings', search: { tab: t.id } }),
  }))
}

/** Light / Dark / System, for everyone, signed in or not. */
export function useAppearanceItems(): Array<PaletteItem> {
  const { setTheme } = useSetThemePreference()
  return [
    {
      id: 'appearance.light',
      section: 'settings',
      label: 'Switch to light theme',
      icon: Sun,
      run: () => setTheme('light'),
    },
    {
      id: 'appearance.dark',
      section: 'settings',
      label: 'Switch to dark theme',
      icon: Moon,
      run: () => setTheme('dark'),
    },
    {
      id: 'appearance.system',
      section: 'settings',
      label: 'Match system theme',
      icon: Monitor,
      run: () => setTheme('system'),
    },
  ]
}

export function useRecentItems(navigate: Navigate): Array<PaletteItem> {
  const session = useSession()
  if (session.status !== 'signed_in' || !session.practice) return []
  const recent = listRecentPatients(session.user.id, session.practice.id)
  return recent.map((r) => ({
    id: `recent.${r.accountId}.${r.patientId}`,
    section: 'recent',
    label: r.label,
    description: r.description,
    icon: Clock,
    run: () =>
      void navigate({
        to: '/patients/file/$accountId',
        params: { accountId: r.accountId },
        search: { patient: r.patientId },
      }),
  }))
}
