-- =============================================================================
-- doctr8 — Patient documents
--
-- Scanned or uploaded files that belong to a person: an ID copy, a medical
-- aid card, a referral letter, a report. The file itself lives in object
-- storage (MinIO locally, any S3-compatible store in production); this table
-- only holds metadata and never the bytes. Removing a document never
-- deletes the row or the stored object, only marks it deleted, so the audit
-- trail and the object stay recoverable.
-- =============================================================================

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Run migrations as a superuser or a BYPASSRLS role';
  END IF;
END
$$;

CREATE TABLE documents (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid        NOT NULL DEFAULT app.current_tenant_id()
                                REFERENCES tenants (id) ON DELETE RESTRICT,
  person_id         uuid        NOT NULL,
  doc_type          text        NOT NULL CHECK (doc_type IN (
                                  'id_document', 'proof_of_address', 'medical_aid_card',
                                  'referral_letter', 'report', 'consent_form', 'other'
                                )),
  -- The key the file was stored under; never guessable (a random name, not
  -- the original filename), so a leaked key alone doesn't name the patient.
  object_key        text        NOT NULL,
  original_filename text        NOT NULL,
  content_type      text        NOT NULL,
  size_bytes        bigint      NOT NULL CHECK (size_bytes > 0),
  note              text,
  status            text        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  deleted_at        timestamptz,
  uploaded_by       uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT documents_deleted_at_check CHECK ((status = 'deleted') = (deleted_at IS NOT NULL)),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, object_key),
  FOREIGN KEY (tenant_id, person_id) REFERENCES persons (tenant_id, id)
);

CREATE INDEX documents_person_idx ON documents (tenant_id, person_id);

CREATE TRIGGER documents_touch BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON documents
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

-- No DELETE: a removed document is marked deleted, never dropped.
GRANT SELECT, INSERT ON documents TO doctr8_app;
GRANT UPDATE (status, deleted_at) ON documents TO doctr8_app;

-- A merged person's documents move to the record they were merged into,
-- same as their patient rows, guaranteed accounts and memberships.
GRANT UPDATE (person_id) ON documents TO doctr8_app;

INSERT INTO permissions (key, description) VALUES
  ('documents.view', 'View patient documents'),
  ('documents.manage', 'Upload and remove patient documents');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN ('documents.view', 'documents.manage')
ON CONFLICT DO NOTHING;
