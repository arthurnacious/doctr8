-- =============================================================================
-- Clinical: encounters (visits)
--
-- An encounter belongs to one patient (a row in `patients`, i.e. one person
-- on one account) and one practitioner, at one location. It usually comes
-- from an appointment, but there is no appointments table yet (booking's
-- diary stage hasn't been built) — every encounter here is effectively a
-- walk-in; a later migration will add the link once appointments exist.
-- =============================================================================

CREATE TABLE encounters (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid        NOT NULL DEFAULT app.current_tenant_id()
                              REFERENCES tenants (id) ON DELETE RESTRICT,
  patient_id      uuid        NOT NULL,
  practitioner_id uuid        NOT NULL,
  location_id     uuid        NOT NULL,
  status          text        NOT NULL DEFAULT 'open'
                              CHECK (status IN ('open', 'completed', 'cancelled')),
  start_time      timestamptz NOT NULL DEFAULT now(),
  end_time        timestamptz CHECK ((status = 'completed') = (end_time IS NOT NULL)),
  created_by      uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (end_time IS NULL OR end_time >= start_time),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id)      REFERENCES patients   (tenant_id, id),
  FOREIGN KEY (tenant_id, practitioner_id) REFERENCES providers  (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id)     REFERENCES locations  (tenant_id, id)
);

-- A patient can't have two consultations open at once.
CREATE UNIQUE INDEX encounters_open_per_patient_uq ON encounters (tenant_id, patient_id) WHERE status = 'open';
CREATE INDEX encounters_patient_idx ON encounters (tenant_id, patient_id, start_time DESC);

CREATE TRIGGER encounters_touch BEFORE UPDATE ON encounters
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE encounters FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON encounters
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON encounters TO doctr8_app;
GRANT UPDATE (status, end_time, updated_at) ON encounters TO doctr8_app;

-- =============================================================================
-- Permissions
-- =============================================================================

INSERT INTO permissions (key, description) VALUES
  ('encounters.manage', 'Start, complete or cancel a patient consultation');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN ('encounters.manage')
ON CONFLICT DO NOTHING;
