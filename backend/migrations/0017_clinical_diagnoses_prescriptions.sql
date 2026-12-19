-- =============================================================================
-- Clinical: diagnoses and prescriptions
--
-- A diagnosis is one ICD-10 code attached to an encounter, at most one
-- marked primary; age/sex/primary-validity warnings reuse the same
-- icd10_codes columns the invoice screen already warns from (service.rs/
-- repository.rs add nothing new there — the frontend computes them the
-- same way it does for an invoice line).
--
-- PMB ("Prescribed Minimum Benefit") is a real regulatory list of around
-- 270 conditions medical schemes must cover regardless of plan — not
-- something derivable from the ICD-10 code's structure the way a chapter
-- is. No authoritative list is loaded here, so is_pmb starts false on
-- every code; the column exists so a real import can set it later.
--
-- A prescription is one script per encounter, with one or more items
-- (one line per medicine). "Chronic medicines can be repeated from the
-- last script" is a service-layer copy, not a schema feature.
-- =============================================================================

ALTER TABLE icd10_codes ADD COLUMN is_pmb boolean NOT NULL DEFAULT false;

CREATE TABLE encounter_diagnoses (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL DEFAULT app.current_tenant_id()
                           REFERENCES tenants (id) ON DELETE RESTRICT,
  encounter_id uuid        NOT NULL,
  icd10_code   text        NOT NULL,
  is_primary   boolean     NOT NULL DEFAULT false,
  created_by   uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, encounter_id, icd10_code),
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id),
  FOREIGN KEY (icd10_code) REFERENCES icd10_codes (code)
);

-- At most one primary diagnosis per encounter.
CREATE UNIQUE INDEX encounter_diagnoses_one_primary_uq ON encounter_diagnoses (tenant_id, encounter_id) WHERE is_primary;
CREATE INDEX encounter_diagnoses_encounter_idx ON encounter_diagnoses (tenant_id, encounter_id, created_at);

ALTER TABLE encounter_diagnoses ENABLE ROW LEVEL SECURITY;
ALTER TABLE encounter_diagnoses FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON encounter_diagnoses
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, DELETE ON encounter_diagnoses TO doctr8_app;
GRANT UPDATE (is_primary) ON encounter_diagnoses TO doctr8_app;

CREATE TABLE prescriptions (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL DEFAULT app.current_tenant_id()
                           REFERENCES tenants (id) ON DELETE RESTRICT,
  encounter_id uuid        NOT NULL,
  created_by   uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, encounter_id),
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id)
);

ALTER TABLE prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescriptions FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON prescriptions
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON prescriptions TO doctr8_app;

CREATE TABLE prescription_items (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid        NOT NULL DEFAULT app.current_tenant_id()
                              REFERENCES tenants (id) ON DELETE RESTRICT,
  prescription_id uuid        NOT NULL,
  nappi_code      text        NOT NULL,
  dose            text        NOT NULL CHECK (length(btrim(dose)) > 0 AND length(dose) <= 100),
  frequency       text        NOT NULL CHECK (length(btrim(frequency)) > 0 AND length(frequency) <= 100),
  duration        text        NOT NULL CHECK (length(btrim(duration)) > 0 AND length(duration) <= 100),
  quantity        integer     NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
  repeats         smallint    NOT NULL DEFAULT 0 CHECK (repeats BETWEEN 0 AND 5),
  is_chronic      boolean     NOT NULL DEFAULT false,
  created_by      uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, prescription_id) REFERENCES prescriptions (tenant_id, id),
  FOREIGN KEY (nappi_code) REFERENCES nappi_codes (code)
);

CREATE INDEX prescription_items_prescription_idx ON prescription_items (tenant_id, prescription_id, created_at);
-- Finds the patient's last chronic items to repeat onto a new script.
CREATE INDEX prescription_items_chronic_idx ON prescription_items (tenant_id, prescription_id) WHERE is_chronic;

ALTER TABLE prescription_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescription_items FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON prescription_items
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, DELETE ON prescription_items TO doctr8_app;

-- =============================================================================
-- Permissions
-- =============================================================================

INSERT INTO permissions (key, description) VALUES
  ('prescriptions.prescribe', 'Prescribe medicines and print a prescription');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN ('prescriptions.prescribe')
ON CONFLICT DO NOTHING;
