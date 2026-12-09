-- =============================================================================
-- doctr8 — Audit log
--
-- Append-only record of who changed what, for every change that touches
-- another person's file (medical aid, moving patients, merges, documents,
-- consent, deceased status, and so on). `details` holds ids, codes and
-- enum values only — never names, ID numbers or anything else a person
-- typed, so the log itself is never something that needs protecting the
-- way the records it describes do.
-- =============================================================================

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Run migrations as a superuser or a BYPASSRLS role';
  END IF;
END
$$;

CREATE TABLE audit_log (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL DEFAULT app.current_tenant_id()
                            REFERENCES tenants (id) ON DELETE RESTRICT,
  actor_user_id uuid        REFERENCES users (id) ON DELETE SET NULL,
  action        text        NOT NULL CHECK (length(btrim(action)) > 0),
  entity_type   text        NOT NULL CHECK (length(btrim(entity_type)) > 0),
  entity_id     uuid        NOT NULL,
  details       jsonb       NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_log_entity_idx ON audit_log (tenant_id, entity_type, entity_id, created_at);
CREATE INDEX audit_log_actor_idx  ON audit_log (tenant_id, actor_user_id, created_at);

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON audit_log
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

-- No UPDATE or DELETE grant anywhere: an entry can't be changed or removed
-- once written.
GRANT SELECT, INSERT ON audit_log TO doctr8_app;
