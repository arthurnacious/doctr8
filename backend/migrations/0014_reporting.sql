-- =============================================================================
-- doctr8 — reporting, stage 2: dashboard data
--
-- `daily_metric` is a nightly rollup so the dashboard stays fast over long
-- date ranges: one row per tenant/day/practitioner with that practitioner's
-- billing, collections and claims for the day, plus one additional row per
-- tenant/day with practitioner_id NULL — the practice-wide total, and the
-- only row carrying new-patient-file and new-dependant counts (patients
-- aren't attributed to a practitioner anywhere in this schema). Today's own
-- numbers are never read from here: the API computes them live from the
-- source tables and adds them to whatever history this table holds, so a
-- missed or late rollup run never shows stale "today" figures.
--
-- Claims rows use `claim_status_history.changed_at` for accepted/rejected
-- counts (the day a claim *reached* that status), not `claims.status` (its
-- *current* status), so a historical day's counts never change underneath
-- the rollup when a claim later moves on again.
-- =============================================================================

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Run migrations as a superuser or a BYPASSRLS role';
  END IF;
END
$$;

CREATE TABLE daily_metric (
  id                       uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid        NOT NULL DEFAULT app.current_tenant_id()
                                       REFERENCES tenants (id) ON DELETE RESTRICT,
  metric_date              date        NOT NULL,
  -- NULL = every practitioner combined (the practice total).
  practitioner_id          uuid,
  billed_cents             bigint      NOT NULL DEFAULT 0,
  collected_scheme_cents   bigint      NOT NULL DEFAULT 0,
  collected_patient_cents  bigint      NOT NULL DEFAULT 0,
  credit_notes_cents       bigint      NOT NULL DEFAULT 0,
  -- Only set on the practitioner_id IS NULL row.
  new_patient_files        integer,
  new_dependants           integer,
  claims_submitted         integer     NOT NULL DEFAULT 0,
  claims_accepted          integer     NOT NULL DEFAULT 0,
  claims_rejected          integer     NOT NULL DEFAULT 0,
  rolled_up_at             timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, practitioner_id) REFERENCES providers (tenant_id, id) ON DELETE CASCADE
);

-- Two partial unique indexes stand in for one composite key, since a
-- nullable column can't sit in a PRIMARY KEY: at most one row per
-- tenant/day/practitioner, and at most one practice-total row per tenant/day.
CREATE UNIQUE INDEX daily_metric_practitioner_uq ON daily_metric (tenant_id, metric_date, practitioner_id)
  WHERE practitioner_id IS NOT NULL;
CREATE UNIQUE INDEX daily_metric_practice_uq ON daily_metric (tenant_id, metric_date)
  WHERE practitioner_id IS NULL;
CREATE INDEX daily_metric_tenant_date_idx ON daily_metric (tenant_id, metric_date);

ALTER TABLE daily_metric ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_metric FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON daily_metric
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON daily_metric TO doctr8_app;
GRANT UPDATE (
  billed_cents, collected_scheme_cents, collected_patient_cents, credit_notes_cents,
  new_patient_files, new_dependants, claims_submitted, claims_accepted, claims_rejected, rolled_up_at
) ON daily_metric TO doctr8_app;

-- =============================================================================
-- Permissions
-- =============================================================================

INSERT INTO permissions (key, description) VALUES
  ('reports.view',      'View practice reports and dashboards'),
  ('reports.financial', 'View revenue broken down by practitioner');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN ('reports.view', 'reports.financial')
ON CONFLICT DO NOTHING;
