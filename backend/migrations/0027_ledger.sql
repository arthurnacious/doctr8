-- Ledger reports and month-end close.
--
-- `ledger_closes` is an append-only history of closed periods (one row per
-- month-end), each carrying the snapshot totals as of that close. Closing
-- a period is itself a kind of posted record: never edited or deleted.
-- Enforcement that nothing posts into a closed period lives in app code
-- (transactions::service::post, the one function every transaction kind
-- goes through), not a trigger, since it needs a clear validation message
-- rather than a bare constraint violation.

INSERT INTO permissions (key, description) VALUES
  ('ledger.manage', 'Close an accounting period, locking it against new postings');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN ('ledger.manage')
ON CONFLICT DO NOTHING;

CREATE TABLE ledger_closes (
  id                             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                      uuid        NOT NULL DEFAULT app.current_tenant_id()
                                             REFERENCES tenants (id) ON DELETE RESTRICT,
  -- The last calendar day of the closed month.
  period_end                     date        NOT NULL
                                             CHECK (period_end = (date_trunc('month', period_end) + interval '1 month - 1 day')::date),
  invoiced_cents                 bigint      NOT NULL,
  collected_cents                bigint      NOT NULL,
  written_off_cents              bigint      NOT NULL,
  outstanding_medical_aid_cents  bigint      NOT NULL,
  outstanding_patient_cents      bigint      NOT NULL,
  closed_by                      uuid        REFERENCES users (id) ON DELETE SET NULL,
  closed_at                      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CONSTRAINT ledger_closes_period_uq UNIQUE (tenant_id, period_end)
);

CREATE INDEX ledger_closes_period_idx ON ledger_closes (tenant_id, period_end DESC);

ALTER TABLE ledger_closes ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_closes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ledger_closes
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON ledger_closes TO doctr8_app;
