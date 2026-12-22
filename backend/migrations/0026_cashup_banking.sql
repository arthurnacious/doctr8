-- Daily cash-up per location, and bank statement import/reconciliation.
--
-- Cash-up: reception counts the till for a location and day; expected
-- amounts come straight from `transactions` (patient payments less refunds,
-- grouped by payment_method), so a cash-up record only needs to hold what
-- was actually counted and the resulting variance. `transactions` is
-- immutable and has no location on it today, so a nullable `location_id`
-- is added for new payments/refunds to carry one going forward; existing
-- rows and any payment that doesn't name a location stay unattributed.
--
-- Bank reconciliation: a `bank_statements` import batch of `bank_statement_lines`,
-- auto-matched to existing `transactions` by amount/date/reference (same
-- matched/unmatched/ignored shape as `remittance_lines`); unlike ERA import,
-- a match never posts money — it only links a line to a transaction that's
-- already on the books.

ALTER TABLE transactions ADD COLUMN location_id uuid REFERENCES locations (id);
CREATE INDEX transactions_location_idx ON transactions (tenant_id, location_id, txn_date) WHERE location_id IS NOT NULL;

INSERT INTO permissions (key, description) VALUES
  ('cashup.manage', 'Close daily cash-ups and import and match bank statements');

INSERT INTO role_permissions (tenant_id, role_id, permission_key)
SELECT r.tenant_id, r.id, p.key
  FROM roles r
 CROSS JOIN permissions p
 WHERE r.is_system AND p.key IN ('cashup.manage')
ON CONFLICT DO NOTHING;

-- =============================================================================
-- Cash-up
-- =============================================================================

CREATE TABLE cash_ups (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid        NOT NULL DEFAULT app.current_tenant_id()
                                 REFERENCES tenants (id) ON DELETE RESTRICT,
  location_id        uuid        NOT NULL,
  business_date      date        NOT NULL,
  counted_cash_cents bigint      NOT NULL CHECK (counted_cash_cents >= 0),
  counted_card_cents bigint      NOT NULL CHECK (counted_card_cents >= 0),
  counted_eft_cents  bigint      NOT NULL CHECK (counted_eft_cents >= 0),
  expected_cash_cents bigint     NOT NULL,
  expected_card_cents bigint     NOT NULL,
  expected_eft_cents  bigint     NOT NULL,
  variance_cents     bigint      NOT NULL,
  notes              text,
  closed_by          uuid        REFERENCES users (id) ON DELETE SET NULL,
  closed_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CONSTRAINT cash_ups_date_uq UNIQUE (tenant_id, location_id, business_date),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

CREATE INDEX cash_ups_location_idx ON cash_ups (tenant_id, location_id, business_date);

ALTER TABLE cash_ups ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_ups FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cash_ups
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

-- A cash-up, once closed, stands like any other posted money record: a
-- re-count is a new day's problem, not an edit of yesterday's.
GRANT SELECT, INSERT ON cash_ups TO doctr8_app;

-- =============================================================================
-- Bank statement import and reconciliation
-- =============================================================================

CREATE TABLE bank_statements (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid        NOT NULL DEFAULT app.current_tenant_id()
                         REFERENCES tenants (id) ON DELETE RESTRICT,
  reference  text        NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 60),
  imported_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid        REFERENCES users (id) ON DELETE SET NULL,
  UNIQUE (tenant_id, id),
  CONSTRAINT bank_statements_reference_uq UNIQUE (tenant_id, reference)
);

CREATE TABLE bank_statement_lines (
  id                     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid        NOT NULL DEFAULT app.current_tenant_id()
                                     REFERENCES tenants (id) ON DELETE RESTRICT,
  bank_statement_id      uuid        NOT NULL,
  txn_date               date        NOT NULL,
  amount_cents           bigint      NOT NULL CHECK (amount_cents > 0),
  reference              text,
  description            text        NOT NULL CHECK (length(btrim(description)) > 0),
  status                 text        NOT NULL DEFAULT 'unmatched'
                                     CHECK (status IN ('matched', 'unmatched', 'ignored')),
  matched_transaction_id uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CONSTRAINT bank_statement_lines_match_check CHECK (
    (status = 'matched') = (matched_transaction_id IS NOT NULL)
  ),
  FOREIGN KEY (tenant_id, bank_statement_id) REFERENCES bank_statements (tenant_id, id),
  FOREIGN KEY (tenant_id, matched_transaction_id) REFERENCES transactions (tenant_id, id)
);

CREATE INDEX bank_statement_lines_statement_idx ON bank_statement_lines (tenant_id, bank_statement_id);
CREATE INDEX bank_statement_lines_unmatched_idx ON bank_statement_lines (tenant_id, status) WHERE status = 'unmatched';
-- A transaction reconciles against at most one line.
CREATE UNIQUE INDEX bank_statement_lines_matched_txn_uq ON bank_statement_lines (tenant_id, matched_transaction_id) WHERE status = 'matched';

ALTER TABLE bank_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_statements FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bank_statements
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

ALTER TABLE bank_statement_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_statement_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bank_statement_lines
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON bank_statements TO doctr8_app;
GRANT SELECT, INSERT ON bank_statement_lines TO doctr8_app;
GRANT UPDATE (status, matched_transaction_id) ON bank_statement_lines TO doctr8_app;
