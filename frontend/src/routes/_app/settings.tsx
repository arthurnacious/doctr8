import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { AppointmentTypesPanel } from '#/features/booking/AppointmentTypesPanel'
import { LocationsPanel } from '#/features/booking/LocationsPanel'
import { WorkingHoursPanel } from '#/features/booking/WorkingHoursPanel'
import { Tabs } from '#/components/ui/Tabs'
import { useCan } from '#/lib/auth/session'
import { requirePermission } from '#/lib/auth/guards'
import { navRule } from '#/lib/nav'

export const Route = createFileRoute('/_app/settings')({
  beforeLoad: () => requirePermission(navRule('/settings')),
  component: SettingsPage,
})

const TABS = [
  { id: 'appointment-types', label: 'Appointment types' },
  { id: 'locations', label: 'Locations & rooms' },
  { id: 'working-hours', label: 'Working hours' },
] as const
type Tab = (typeof TABS)[number]['id']

function SettingsPage() {
  const canSeeBooking = useCan('booking.manage_settings')
  const [tab, setTab] = useState<Tab>('appointment-types')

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
        </Tabs>
      ) : (
        <p className="text-base text-muted">This section isn't built yet.</p>
      )}
    </div>
  )
}
