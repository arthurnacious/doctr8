-- =============================================================================
-- doctr8 — POPIA consent and deceased patients
--
-- consent_records is an append-only history of what a person has consented
-- to and when: never overwritten, a withdrawal is a new row, same as
-- account_memberships. The current state for a consent type is just its
-- latest row.
--
-- A deceased patient is still just an inactive one (nothing new to teach
-- every place that already reads patients.status): patients.inactive_reason
-- records why, and persons.date_of_death records the fact against the
-- person, since it's true everywhere they appear, not just on one file.
-- =============================================================================

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Run migrations as a superuser or a BYPASSRLS role';
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- Deceased patients
-- -----------------------------------------------------------------------------

ALTER TABLE patients
  ADD COLUMN inactive_reason text
             CONSTRAINT patients_inactive_reason_check CHECK (inactive_reason IN ('moved', 'deceased', 'other')),
  ADD CONSTRAINT patients_inactive_reason_status_check
    CHECK (inactive_reason IS NULL OR status = 'inactive');

ALTER TABLE persons
  ADD COLUMN date_of_death date CHECK (date_of_death >= DATE '1900-01-01' AND date_of_death <= current_date),
  ADD CONSTRAINT persons_death_after_birth_check
    CHECK (date_of_death IS NULL OR date_of_birth IS NULL OR date_of_death >= date_of_birth);

GRANT UPDATE (inactive_reason) ON patients TO doctr8_app;
GRANT UPDATE (date_of_death) ON persons TO doctr8_app;

-- -----------------------------------------------------------------------------
-- consent_records
-- -----------------------------------------------------------------------------

CREATE TABLE consent_records (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL DEFAULT app.current_tenant_id()
                           REFERENCES tenants (id) ON DELETE RESTRICT,
  person_id    uuid        NOT NULL,
  consent_type text        NOT NULL CHECK (consent_type IN ('processing', 'share_with_medical_aid', 'marketing')),
  status       text        NOT NULL CHECK (status IN ('given', 'withdrawn')),
  note         text        CHECK (length(note) <= 500),
  recorded_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  recorded_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES persons (tenant_id, id)
);

CREATE INDEX consent_records_person_idx ON consent_records (tenant_id, person_id, consent_type, recorded_at DESC);

ALTER TABLE consent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_records FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON consent_records
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

-- Append-only: withdrawing consent is a new row, never an edit to an old one.
GRANT SELECT, INSERT ON consent_records TO doctr8_app;
-- A merged person's consent history moves to the record they were merged
-- into, same as their patient rows and documents.
GRANT UPDATE (person_id) ON consent_records TO doctr8_app;

INSERT INTO permissions (key, description) VALUES
  ('consent.view',   'View a patient''s POPIA consent history'),
  ('consent.manage', 'Record a patient''s consent or its withdrawal');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN ('consent.view', 'consent.manage')
ON CONFLICT DO NOTHING;
