-- =============================================================================
-- doctr8 — Find and merge duplicate people
--
-- Merging never deletes a row (nothing is removed from the file): the
-- duplicate's `persons` row stays, pointing at the record it was merged
-- into via `merged_into_person_id`, so the audit trail and anything that
-- still cites it by id stay intact. Every live reference to the duplicate
-- — patient rows, the accounts it guarantees, the memberships it's the
-- main member of — is repointed to the kept record.
-- =============================================================================

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Run migrations as a superuser or a BYPASSRLS role';
  END IF;
END
$$;

ALTER TABLE persons ADD COLUMN merged_into_person_id uuid;
ALTER TABLE persons ADD CONSTRAINT persons_not_self_merged
  CHECK (merged_into_person_id IS NULL OR merged_into_person_id <> id);
ALTER TABLE persons ADD CONSTRAINT persons_merge_fk
  FOREIGN KEY (tenant_id, merged_into_person_id) REFERENCES persons (tenant_id, id);

CREATE INDEX persons_merged_into_idx ON persons (tenant_id, merged_into_person_id)
  WHERE merged_into_person_id IS NOT NULL;

GRANT UPDATE (merged_into_person_id) ON persons TO doctr8_app;
GRANT UPDATE (person_id) ON patients TO doctr8_app;

INSERT INTO permissions (key, description) VALUES
  ('people.merge', 'Find duplicate people and merge their records');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key = 'people.merge'
ON CONFLICT DO NOTHING;
