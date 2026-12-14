-- =============================================================================
-- doctr8 — booking, stage 1: setup data
--
-- Appointment types, locations and rooms, and practitioner working hours
-- (a weekly pattern plus day-specific exceptions for leave, half days and
-- public holidays). Practitioners are the practice's own `providers`
-- (kind = 'practice'); no new identity concept is introduced.
--
-- Working-hours times are local wall-clock times, interpreted in the
-- practice's time zone (tenants.time_zone, added here, defaulting to
-- Africa/Johannesburg); appointments themselves (stage 2) will be
-- timestamptz, which carries its zone by construction.
-- =============================================================================

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Run migrations as a superuser or a BYPASSRLS role';
  END IF;
END
$$;

ALTER TABLE tenants ADD COLUMN time_zone text NOT NULL DEFAULT 'Africa/Johannesburg';
GRANT UPDATE (time_zone) ON tenants TO doctr8_app;

-- =============================================================================
-- Appointment types
-- =============================================================================

CREATE TABLE appointment_types (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid        NOT NULL DEFAULT app.current_tenant_id()
                                   REFERENCES tenants (id) ON DELETE RESTRICT,
  name                 text        NOT NULL CHECK (length(btrim(name)) > 0 AND length(name) <= 100),
  default_duration_mins smallint   NOT NULL CHECK (default_duration_mins > 0 AND default_duration_mins <= 480),
  color                text        NOT NULL CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  is_active            boolean     NOT NULL DEFAULT true,
  created_by           uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX appointment_types_name_uq ON appointment_types (tenant_id, lower(name));

CREATE TRIGGER touch_updated_at BEFORE UPDATE ON appointment_types
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE appointment_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_types FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON appointment_types
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON appointment_types TO doctr8_app;
GRANT UPDATE (name, default_duration_mins, color, is_active) ON appointment_types TO doctr8_app;

-- The tariff codes an appointment type pre-fills onto a new invoice, in order.
CREATE TABLE appointment_type_tariffs (
  tenant_id           uuid     NOT NULL DEFAULT app.current_tenant_id()
                               REFERENCES tenants (id) ON DELETE RESTRICT,
  appointment_type_id uuid     NOT NULL,
  tariff_code_id      uuid     NOT NULL REFERENCES tariff_codes (id) ON DELETE RESTRICT,
  position            smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, appointment_type_id, tariff_code_id),
  FOREIGN KEY (tenant_id, appointment_type_id) REFERENCES appointment_types (tenant_id, id) ON DELETE CASCADE
);

ALTER TABLE appointment_type_tariffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_type_tariffs FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON appointment_type_tariffs
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, DELETE ON appointment_type_tariffs TO doctr8_app;

-- =============================================================================
-- Locations and rooms
-- =============================================================================

CREATE TABLE locations (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid        NOT NULL DEFAULT app.current_tenant_id()
                         REFERENCES tenants (id) ON DELETE RESTRICT,
  name       text        NOT NULL CHECK (length(btrim(name)) > 0 AND length(name) <= 100),
  is_active  boolean     NOT NULL DEFAULT true,
  created_by uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX locations_name_uq ON locations (tenant_id, lower(name));

CREATE TRIGGER touch_updated_at BEFORE UPDATE ON locations
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE locations FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON locations
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON locations TO doctr8_app;
GRANT UPDATE (name, is_active) ON locations TO doctr8_app;

CREATE TABLE rooms (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL DEFAULT app.current_tenant_id()
                          REFERENCES tenants (id) ON DELETE RESTRICT,
  location_id uuid        NOT NULL,
  name        text        NOT NULL CHECK (length(btrim(name)) > 0 AND length(name) <= 100),
  is_active   boolean     NOT NULL DEFAULT true,
  created_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX rooms_name_uq ON rooms (tenant_id, location_id, lower(name));

CREATE TRIGGER touch_updated_at BEFORE UPDATE ON rooms
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON rooms
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON rooms TO doctr8_app;
GRANT UPDATE (name, is_active) ON rooms TO doctr8_app;

-- =============================================================================
-- Practitioner working hours: a weekly pattern, plus day-specific exceptions
-- =============================================================================

-- One row per recurring shift. Multiple rows per (provider, location,
-- weekday) are how a lunch break shows up: e.g. 08:00-12:00 and 13:00-17:00.
CREATE TABLE working_hours (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL DEFAULT app.current_tenant_id()
                          REFERENCES tenants (id) ON DELETE RESTRICT,
  provider_id uuid        NOT NULL,
  location_id uuid        NOT NULL,
  -- 0 = Monday .. 6 = Sunday (chrono::Weekday::num_days_from_monday).
  weekday     smallint    NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  starts_at   time        NOT NULL,
  ends_at     time        NOT NULL CHECK (ends_at > starts_at),
  created_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, provider_id) REFERENCES providers (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX working_hours_lookup_idx ON working_hours (tenant_id, provider_id, weekday);

CREATE TRIGGER touch_updated_at BEFORE UPDATE ON working_hours
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE working_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE working_hours FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON working_hours
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, DELETE ON working_hours TO doctr8_app;
GRANT UPDATE (starts_at, ends_at) ON working_hours TO doctr8_app;

-- A single day's departure from the weekly pattern. provider_id NULL means
-- it applies to everyone at that location (a public holiday closing the
-- practice); otherwise it's just that practitioner (leave, a half day).
-- starts_at/ends_at are NULL for a day closed outright, and set for a half
-- day or a one-off extra session.
CREATE TABLE working_hour_exceptions (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL DEFAULT app.current_tenant_id()
                          REFERENCES tenants (id) ON DELETE RESTRICT,
  provider_id uuid,
  location_id uuid        NOT NULL,
  date        date        NOT NULL,
  kind        text        NOT NULL CHECK (kind IN ('leave', 'half_day', 'public_holiday', 'extra_hours')),
  starts_at   time,
  ends_at     time,
  note        text        CHECK (length(note) <= 500),
  created_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, provider_id) REFERENCES providers (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT working_hour_exceptions_hours_check
    CHECK ((kind IN ('half_day', 'extra_hours')) = (starts_at IS NOT NULL AND ends_at IS NOT NULL)),
  CONSTRAINT working_hour_exceptions_order_check
    CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);

CREATE INDEX working_hour_exceptions_lookup_idx ON working_hour_exceptions (tenant_id, provider_id, date);
CREATE INDEX working_hour_exceptions_location_idx ON working_hour_exceptions (tenant_id, location_id, date) WHERE provider_id IS NULL;

ALTER TABLE working_hour_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE working_hour_exceptions FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON working_hour_exceptions
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, DELETE ON working_hour_exceptions TO doctr8_app;
GRANT UPDATE (kind, starts_at, ends_at, note) ON working_hour_exceptions TO doctr8_app;

-- =============================================================================
-- Permissions
-- =============================================================================

INSERT INTO permissions (key, description) VALUES
  ('diary.view',             'View the appointment diary'),
  ('appointments.book',      'Book appointments'),
  ('appointments.manage',    'Move or cancel any appointment, not just the ones you booked'),
  ('appointments.overbook',  'Book an appointment over an already-booked slot'),
  ('booking.manage_settings', 'Manage appointment types, locations, rooms and working hours');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN (
   'diary.view', 'appointments.book', 'appointments.manage',
   'appointments.overbook', 'booking.manage_settings'
 )
ON CONFLICT DO NOTHING;
