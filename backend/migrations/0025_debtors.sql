-- Debtors: a practice-wide ageing list, bulk small-balance write-off below
-- a practice-set threshold, bulk statements (the send itself goes through a
-- StatementSender trait; printing one combined PDF is client-side, so it
-- needs nothing new here), and a follow-up note with a next-action date.

ALTER TABLE tenants ADD COLUMN small_balance_write_off_threshold_cents bigint
  NOT NULL DEFAULT 10000 CHECK (small_balance_write_off_threshold_cents >= 0);

ALTER TABLE accounts ADD COLUMN last_statement_at timestamptz;
GRANT UPDATE (last_statement_at) ON accounts TO doctr8_app;

CREATE TABLE account_followups (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid        NOT NULL DEFAULT app.current_tenant_id()
                                REFERENCES tenants (id) ON DELETE RESTRICT,
  account_id        uuid        NOT NULL,
  note              text        NOT NULL CHECK (length(btrim(note)) > 0 AND length(note) <= 2000),
  next_action_date  date        NOT NULL,
  assigned_to       uuid        REFERENCES users (id) ON DELETE SET NULL,
  status            text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  created_by        uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  done_at           timestamptz,
  UNIQUE (tenant_id, id),
  CONSTRAINT account_followups_done_check CHECK ((status = 'done') = (done_at IS NOT NULL)),
  FOREIGN KEY (tenant_id, account_id) REFERENCES accounts (tenant_id, id)
);

CREATE TRIGGER account_followups_touch BEFORE UPDATE ON account_followups
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

CREATE INDEX account_followups_account_idx ON account_followups (tenant_id, account_id);
CREATE INDEX account_followups_due_idx ON account_followups (tenant_id, next_action_date) WHERE status = 'open';

ALTER TABLE account_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_followups FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON account_followups
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON account_followups TO doctr8_app;
GRANT UPDATE (status, done_at) ON account_followups TO doctr8_app;

INSERT INTO permissions (key, description) VALUES
  ('debtors.manage', 'Send statements and manage debtor follow-ups');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN ('debtors.manage')
ON CONFLICT DO NOTHING;
