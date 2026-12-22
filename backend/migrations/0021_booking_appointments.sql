-- =============================================================================
-- doctr8 — booking, stage 2: appointments
--
-- An appointment books a patient with a practitioner, at a location and
-- (optionally) a room, for an appointment type, within a time range. Double
-- booking a practitioner or room is prevented by the database itself via a
-- GiST exclusion constraint on the time range — not just a service check —
-- so it holds even under concurrent requests. Overbooking is a deliberate,
-- permissioned escape hatch: an overbooked row is excluded from the
-- constraint entirely, so it can coexist with whatever it overlaps.
--
-- Every encounter so far has been a walk-in (0015's note: "there is no
-- appointments table yet ... a later migration will add the link once
-- appointments exist"). This migration adds that link.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE appointments (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid        NOT NULL DEFAULT app.current_tenant_id()
                                  REFERENCES tenants (id) ON DELETE RESTRICT,
  patient_id          uuid        NOT NULL,
  practitioner_id     uuid        NOT NULL,
  location_id         uuid        NOT NULL,
  room_id             uuid,
  appointment_type_id uuid        NOT NULL,
  starts_at           timestamptz NOT NULL,
  ends_at             timestamptz NOT NULL CHECK (ends_at > starts_at),
  status              text        NOT NULL DEFAULT 'booked'
                                  CHECK (status IN ('booked', 'confirmed', 'arrived', 'in_consultation', 'completed', 'no_show', 'cancelled')),
  cancel_reason       text        CHECK (length(cancel_reason) <= 500),
  notes               text        CHECK (length(notes) <= 2000),
  -- Deliberately placed over an already-booked slot (appointments.overbook).
  -- Excluded from the no-overlap constraints below.
  overbooked          boolean     NOT NULL DEFAULT false,
  status_changed_by   uuid        REFERENCES users (id) ON DELETE SET NULL,
  status_changed_at   timestamptz NOT NULL DEFAULT now(),
  created_by          uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'cancelled') = (cancel_reason IS NOT NULL)),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id)          REFERENCES patients          (tenant_id, id),
  FOREIGN KEY (tenant_id, practitioner_id)     REFERENCES providers         (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id)         REFERENCES locations         (tenant_id, id),
  FOREIGN KEY (tenant_id, room_id)             REFERENCES rooms            (tenant_id, id),
  FOREIGN KEY (tenant_id, appointment_type_id) REFERENCES appointment_types (tenant_id, id)
);

-- A practitioner can't be double booked — except two (or more) appointments
-- both deliberately marked overbooked, or ones that are cancelled/no-show
-- and so no longer hold the slot.
ALTER TABLE appointments ADD CONSTRAINT appointments_practitioner_no_overlap
  EXCLUDE USING gist (
    tenant_id WITH =,
    practitioner_id WITH =,
    tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (NOT overbooked AND status NOT IN ('cancelled', 'no_show'));

-- Same rule for a room, when one is assigned.
ALTER TABLE appointments ADD CONSTRAINT appointments_room_no_overlap
  EXCLUDE USING gist (
    tenant_id WITH =,
    room_id WITH =,
    tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (NOT overbooked AND status NOT IN ('cancelled', 'no_show') AND room_id IS NOT NULL);

CREATE INDEX appointments_practitioner_range_idx ON appointments USING gist (tenant_id, practitioner_id, tstzrange(starts_at, ends_at));
CREATE INDEX appointments_patient_idx ON appointments (tenant_id, patient_id, starts_at DESC);
CREATE INDEX appointments_location_date_idx ON appointments (tenant_id, location_id, starts_at);

CREATE TRIGGER appointments_touch BEFORE UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON appointments
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON appointments TO doctr8_app;
GRANT UPDATE (practitioner_id, room_id, starts_at, ends_at, status, cancel_reason, notes, overbooked, status_changed_by, status_changed_at) ON appointments TO doctr8_app;

-- An encounter usually comes from a booked appointment now.
ALTER TABLE encounters ADD COLUMN appointment_id uuid;
ALTER TABLE encounters ADD CONSTRAINT encounters_appointment_fkey
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, id);
CREATE UNIQUE INDEX encounters_appointment_uq ON encounters (tenant_id, appointment_id) WHERE appointment_id IS NOT NULL;
