-- =============================================================================
-- Clinical: referrals, sick notes and visit documents
--
-- A letter template is practice-authored starting text for a referral or a
-- sick note (the same "starting point, not a merge-field engine" model as
-- note_templates — the doctor edits it before generating). Generating a
-- letter snapshots that text plus the visit's practice/prescriber/patient
-- details at generation time, so a later edit to the template never
-- changes a letter already given to a patient.
--
-- There's no PDF renderer in this codebase (every other "printable" screen
-- — prescriptions, invoices, statements — prints from the browser), so a
-- letter is its own clinical record, not a row in `documents`: it's listed
-- and printed the same way a prescription is, not uploaded as a file.
--
-- Lab results and scans are different: they're real files the practice
-- receives, so they reuse the existing patient documents storage, just
-- optionally tagged with the encounter they belong to.
-- =============================================================================

CREATE TABLE letter_templates (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL DEFAULT app.current_tenant_id()
                          REFERENCES tenants (id) ON DELETE RESTRICT,
  name        text        NOT NULL CHECK (length(btrim(name)) > 0 AND length(name) <= 100),
  kind        text        NOT NULL CHECK (kind IN ('referral', 'sick_note')),
  body        text        NOT NULL CHECK (length(body) <= 20000),
  is_active   boolean     NOT NULL DEFAULT true,
  created_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX letter_templates_name_uq ON letter_templates (tenant_id, lower(name));

CREATE TRIGGER letter_templates_touch BEFORE UPDATE ON letter_templates
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE letter_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE letter_templates FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON letter_templates
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON letter_templates TO doctr8_app;
GRANT UPDATE (name, kind, body, is_active, updated_at) ON letter_templates TO doctr8_app;

CREATE TABLE clinical_letters (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL DEFAULT app.current_tenant_id()
                           REFERENCES tenants (id) ON DELETE RESTRICT,
  encounter_id uuid        NOT NULL,
  template_id  uuid,
  kind         text        NOT NULL CHECK (kind IN ('referral', 'sick_note')),
  body         text        NOT NULL CHECK (length(body) <= 20000),
  -- Sick notes carry a leave period; referrals don't.
  sick_from    date,
  sick_to      date,
  created_by   uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clinical_letters_sick_dates_check CHECK (
    (kind = 'sick_note' AND sick_from IS NOT NULL AND sick_to IS NOT NULL AND sick_to >= sick_from)
    OR (kind = 'referral' AND sick_from IS NULL AND sick_to IS NULL)
  ),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id),
  FOREIGN KEY (tenant_id, template_id) REFERENCES letter_templates (tenant_id, id)
);

CREATE INDEX clinical_letters_encounter_idx ON clinical_letters (tenant_id, encounter_id, created_at);

ALTER TABLE clinical_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_letters FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON clinical_letters
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON clinical_letters TO doctr8_app;

-- Lab results and scans: a document optionally tied to the visit it was
-- taken for. Set once at upload, never changed.
ALTER TABLE documents ADD COLUMN encounter_id uuid;
ALTER TABLE documents ADD CONSTRAINT documents_encounter_fkey
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id);
CREATE INDEX documents_encounter_idx ON documents (tenant_id, encounter_id) WHERE encounter_id IS NOT NULL;
