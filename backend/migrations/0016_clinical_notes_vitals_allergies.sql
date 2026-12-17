-- =============================================================================
-- Clinical: consultation notes, vitals, allergies and chronic conditions
--
-- Notes and vitals belong to one encounter. Allergies and chronic conditions
-- belong to the person (not one account or visit), since they matter on
-- every future visit regardless of which account's file it's billed under.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Note templates (practice-defined SOAP defaults)
-- -----------------------------------------------------------------------------

CREATE TABLE note_templates (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL DEFAULT app.current_tenant_id()
                          REFERENCES tenants (id) ON DELETE RESTRICT,
  name        text        NOT NULL CHECK (length(btrim(name)) > 0 AND length(name) <= 100),
  subjective  text,
  objective   text,
  assessment  text,
  plan        text,
  is_active   boolean     NOT NULL DEFAULT true,
  created_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX note_templates_name_uq ON note_templates (tenant_id, lower(name));

CREATE TRIGGER note_templates_touch BEFORE UPDATE ON note_templates
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE note_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE note_templates FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON note_templates
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON note_templates TO doctr8_app;
GRANT UPDATE (name, subjective, objective, assessment, plan, is_active, updated_at) ON note_templates TO doctr8_app;

-- -----------------------------------------------------------------------------
-- Consultation notes (one per encounter) and their addenda
-- -----------------------------------------------------------------------------

CREATE TABLE clinical_notes (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL DEFAULT app.current_tenant_id()
                           REFERENCES tenants (id) ON DELETE RESTRICT,
  encounter_id uuid        NOT NULL,
  template_id  uuid,
  subjective   text,
  objective    text,
  assessment   text,
  plan         text,
  status       text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'signed')),
  signed_at    timestamptz,
  signed_by    uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_by   uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'signed') = (signed_at IS NOT NULL)),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, encounter_id),
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id),
  FOREIGN KEY (tenant_id, template_id)  REFERENCES note_templates (tenant_id, id)
);

CREATE TRIGGER clinical_notes_touch BEFORE UPDATE ON clinical_notes
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- Defence in depth: once signed, nothing about the row changes, ever —
-- corrections are a new addendum row, never an edit to the note itself.
CREATE FUNCTION app.clinical_notes_lock_signed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'signed' THEN
    RAISE EXCEPTION 'a signed note cannot be edited; add an addendum instead';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER clinical_notes_lock_signed BEFORE UPDATE ON clinical_notes
  FOR EACH ROW EXECUTE FUNCTION app.clinical_notes_lock_signed();

ALTER TABLE clinical_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_notes FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON clinical_notes
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON clinical_notes TO doctr8_app;
GRANT UPDATE (template_id, subjective, objective, assessment, plan, status, signed_at, signed_by, updated_at)
  ON clinical_notes TO doctr8_app;

CREATE TABLE clinical_note_addenda (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid        NOT NULL DEFAULT app.current_tenant_id()
                         REFERENCES tenants (id) ON DELETE RESTRICT,
  note_id    uuid        NOT NULL,
  body       text        NOT NULL CHECK (length(btrim(body)) > 0 AND length(body) <= 5000),
  created_by uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, note_id) REFERENCES clinical_notes (tenant_id, id)
);

CREATE INDEX clinical_note_addenda_note_idx ON clinical_note_addenda (tenant_id, note_id, created_at);

ALTER TABLE clinical_note_addenda ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_note_addenda FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON clinical_note_addenda
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

-- Append-only: never updated or deleted.
GRANT SELECT, INSERT ON clinical_note_addenda TO doctr8_app;

-- -----------------------------------------------------------------------------
-- Vitals (one reading per encounter)
--
-- Bounds below are sanity checks against fat-finger entry, not clinical
-- "normal range" flags — those are computed, not enforced, so a genuinely
-- abnormal reading can still be recorded.
-- -----------------------------------------------------------------------------

CREATE TABLE vital_signs (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid        NOT NULL DEFAULT app.current_tenant_id()
                                    REFERENCES tenants (id) ON DELETE RESTRICT,
  encounter_id          uuid        NOT NULL,
  systolic_bp           smallint    CHECK (systolic_bp BETWEEN 40 AND 300),
  diastolic_bp          smallint    CHECK (diastolic_bp BETWEEN 20 AND 200),
  pulse_bpm             smallint    CHECK (pulse_bpm BETWEEN 20 AND 250),
  temperature_celsius   numeric(4,1) CHECK (temperature_celsius BETWEEN 30.0 AND 45.0),
  weight_kg             numeric(5,1) CHECK (weight_kg BETWEEN 0.5 AND 500.0),
  height_cm             numeric(5,1) CHECK (height_cm BETWEEN 30.0 AND 250.0),
  oxygen_saturation_pct smallint    CHECK (oxygen_saturation_pct BETWEEN 50 AND 100),
  glucose_mmol_l        numeric(4,1) CHECK (glucose_mmol_l BETWEEN 1.0 AND 40.0),
  recorded_by           uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, encounter_id),
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id)
);

CREATE TRIGGER vital_signs_touch BEFORE UPDATE ON vital_signs
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE vital_signs ENABLE ROW LEVEL SECURITY;
ALTER TABLE vital_signs FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON vital_signs
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON vital_signs TO doctr8_app;
GRANT UPDATE (
  systolic_bp, diastolic_bp, pulse_bpm, temperature_celsius, weight_kg, height_cm,
  oxygen_saturation_pct, glucose_mmol_l, updated_at
) ON vital_signs TO doctr8_app;

-- -----------------------------------------------------------------------------
-- Allergies and chronic conditions (patient-level: the person, not the
-- account, since a debtor-per-visit patient's history spans many accounts)
-- -----------------------------------------------------------------------------

CREATE TABLE patient_allergies (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL DEFAULT app.current_tenant_id()
                          REFERENCES tenants (id) ON DELETE RESTRICT,
  person_id   uuid        NOT NULL,
  substance   text        NOT NULL CHECK (length(btrim(substance)) > 0 AND length(substance) <= 200),
  severity    text        NOT NULL CHECK (severity IN ('mild', 'moderate', 'severe')),
  onset_date  date,
  is_active   boolean     NOT NULL DEFAULT true,
  created_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES persons (tenant_id, id)
);

CREATE INDEX patient_allergies_person_idx ON patient_allergies (tenant_id, person_id) WHERE is_active;

CREATE TRIGGER patient_allergies_touch BEFORE UPDATE ON patient_allergies
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE patient_allergies ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_allergies FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON patient_allergies
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON patient_allergies TO doctr8_app;
GRANT UPDATE (substance, severity, onset_date, is_active, updated_at) ON patient_allergies TO doctr8_app;

CREATE TABLE patient_chronic_conditions (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL DEFAULT app.current_tenant_id()
                          REFERENCES tenants (id) ON DELETE RESTRICT,
  person_id   uuid        NOT NULL,
  condition   text        NOT NULL CHECK (length(btrim(condition)) > 0 AND length(condition) <= 200),
  severity    text        CHECK (severity IN ('mild', 'moderate', 'severe')),
  onset_date  date,
  is_active   boolean     NOT NULL DEFAULT true,
  created_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES persons (tenant_id, id)
);

CREATE INDEX patient_chronic_conditions_person_idx ON patient_chronic_conditions (tenant_id, person_id) WHERE is_active;

CREATE TRIGGER patient_chronic_conditions_touch BEFORE UPDATE ON patient_chronic_conditions
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE patient_chronic_conditions ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_chronic_conditions FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON patient_chronic_conditions
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON patient_chronic_conditions TO doctr8_app;
GRANT UPDATE (condition, severity, onset_date, is_active, updated_at) ON patient_chronic_conditions TO doctr8_app;

-- =============================================================================
-- Permissions
-- =============================================================================

INSERT INTO permissions (key, description) VALUES
  ('clinical_notes.view',  'View consultation notes, vitals, allergies and chronic conditions'),
  ('clinical_notes.write', 'Write and sign consultation notes, record vitals, manage allergies and chronic conditions');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN ('clinical_notes.view', 'clinical_notes.write')
ON CONFLICT DO NOTHING;
