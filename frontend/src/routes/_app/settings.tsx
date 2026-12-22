import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { AppointmentTypesPanel } from '#/features/booking/AppointmentTypesPanel'
import { LocationsPanel } from '#/features/booking/LocationsPanel'
import { ReminderSettingsPanel } from '#/features/booking/ReminderSettingsPanel'
import { WorkingHoursPanel } from '#/features/booking/WorkingHoursPanel'
import { Tabs } from '#/components/ui/Tabs'
import { useCan } from '#/lib/auth/session'
import { requirePermission } from '#/lib/auth/guards'
import { navRule } from '#/lib/nav'

const TABS = [
  { id: 'appointment-types', label: 'Appointment types' },
  { id: 'locations', label: 'Locations & rooms' },
  { id: 'working-hours', label: 'Working hours' },
  { id: 'reminders', label: 'Reminders' },
] as const
type Tab = (typeof TABS)[number]['id']

interface SettingsSearch {
  tab?: Tab
}

export const Route = createFileRoute('/_app/settings')({
  validateSearch: (s: Record<string, unknown>): SettingsSearch => ({
    tab: TABS.some((t) => t.id === s.tab) ? (s.tab as Tab) : undefined,
  }),
  beforeLoad: () => requirePermission(navRule('/settings')),
  component: SettingsPage,
})

function SettingsPage() {
  const canSeeBooking = useCan('booking.manage_settings')
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const tab = search.tab ?? 'appointment-types'
  const setTab = (next: Tab) =>
    void navigate({ search: { tab: next }, replace: true })

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight text-text">
        Settings
      </h1>
      {canSeeBooking ? (
        <Tabs label="Settings" tabs={TABS} selected={tab} onSelect={setTab}>
          {tab === 'appointment-types' && <AppointmentTypesPanel />}
          {tab === 'locations' && <LocationsPanel />}
          {tab === 'working-hours' && <WorkingHoursPanel />}
          {tab === 'reminders' && <ReminderSettingsPanel />}
        </Tabs>
      ) : (
        <p className="text-base text-muted">This section isn't built yet.</p>
      )}
    </div>
  )
}
