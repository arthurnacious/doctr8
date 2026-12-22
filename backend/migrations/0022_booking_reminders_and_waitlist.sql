-- =============================================================================
-- doctr8 — booking, stage 5: reminders and waiting list
--
-- Reminders: a practice chooses which channels (SMS/WhatsApp/email) to send,
-- and how long before the appointment. Booking or rescheduling an
-- appointment (re)computes its pending reminders from the practice's
-- settings; cancelling one, or the patient being marked deceased, skips
-- them. Sending itself goes through a provider trait (a logging stub for
-- now, see src/modules/booking/reminders/provider.rs) driven by a
-- background loop (main.rs).
--
-- Waiting list: a patient who wants an earlier slot with a practitioner.
-- Cancelling an appointment surfaces matching entries to the receptionist
-- (same practitioner, and the same appointment type when the entry names
-- one) — read-only matching, no automatic notification.
-- =============================================================================

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Run migrations as a superuser or a BYPASSRLS role';
  END IF;
END
$$;

UPDATE permissions SET description = 'Manage appointment types, locations, rooms, working hours and reminder settings'
  WHERE key = 'booking.manage_settings';

-- Lists every tenant, for a background job that must look across all of
-- them (the reminder dispatch loop). `tenants` is RLS-protected per caller,
-- with no policy for "every tenant" from an unscoped background
-- connection, so this runs SECURITY DEFINER as this migration's own
-- (superuser/BYPASSRLS) role rather than the RLS-restricted application
-- role that calls it.
CREATE FUNCTION app.all_tenant_ids() RETURNS SETOF uuid
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT id FROM tenants;
  $$;
GRANT EXECUTE ON FUNCTION app.all_tenant_ids() TO doctr8_app;

CREATE TABLE reminder_settings (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL DEFAULT app.current_tenant_id()
                           REFERENCES tenants (id) ON DELETE RESTRICT,
  channel      text        NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'email')),
  lead_minutes integer     NOT NULL CHECK (lead_minutes > 0 AND lead_minutes <= 10080),
  is_active    boolean     NOT NULL DEFAULT true,
  created_by   uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, channel, lead_minutes)
);

CREATE TRIGGER touch_updated_at BEFORE UPDATE ON reminder_settings
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE reminder_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminder_settings FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON reminder_settings
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, DELETE ON reminder_settings TO doctr8_app;
GRANT UPDATE (channel, lead_minutes, is_active) ON reminder_settings TO doctr8_app;

-- One row per reminder due for a given appointment, snapshotting the
-- channel and lead time at booking time (a later change to the practice's
-- settings doesn't retroactively change an appointment already scheduled).
CREATE TABLE appointment_reminders (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid        NOT NULL DEFAULT app.current_tenant_id()
                             REFERENCES tenants (id) ON DELETE RESTRICT,
  appointment_id uuid        NOT NULL,
  channel        text        NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'email')),
  send_at        timestamptz NOT NULL,
  status         text        NOT NULL DEFAULT 'pending'
                             CHECK (status IN ('pending', 'sent', 'skipped', 'failed')),
  skip_reason    text,
  sent_at        timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX appointment_reminders_due_idx ON appointment_reminders (send_at) WHERE status = 'pending';
CREATE INDEX appointment_reminders_appointment_idx ON appointment_reminders (tenant_id, appointment_id);

ALTER TABLE appointment_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_reminders FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON appointment_reminders
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, DELETE ON appointment_reminders TO doctr8_app;
GRANT UPDATE (status, skip_reason, sent_at) ON appointment_reminders TO doctr8_app;

-- A patient wanting an earlier slot with a practitioner (optionally for a
-- specific appointment type). Matched against on cancellation. No status of
-- its own: being on the list at all means still waiting; removed or booked
-- means deleted.
CREATE TABLE waiting_list_entries (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid        NOT NULL DEFAULT app.current_tenant_id()
                                  REFERENCES tenants (id) ON DELETE RESTRICT,
  patient_id          uuid        NOT NULL,
  practitioner_id     uuid        NOT NULL,
  appointment_type_id uuid,
  notes               text        CHECK (length(notes) <= 500),
  created_by          uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id)          REFERENCES patients          (tenant_id, id),
  FOREIGN KEY (tenant_id, practitioner_id)     REFERENCES providers         (tenant_id, id),
  FOREIGN KEY (tenant_id, appointment_type_id) REFERENCES appointment_types (tenant_id, id)
);

CREATE INDEX waiting_list_lookup_idx ON waiting_list_entries (tenant_id, practitioner_id);

ALTER TABLE waiting_list_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE waiting_list_entries FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON waiting_list_entries
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, DELETE ON waiting_list_entries TO doctr8_app;
