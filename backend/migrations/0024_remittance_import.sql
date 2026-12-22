-- Electronic remittance advice (ERA) import and auto-matching.
-- A remittance can now arrive two ways: typed in by hand (the existing
-- flow, 'manual') or imported from a RemittanceSource ('era_import'). Either
-- way its header and allocations are the same `remittances`/`transactions`
-- rows; import additionally keeps the raw lines it received, each matched
-- to a claim/invoice line automatically or left for manual review.

ALTER TABLE remittances ADD COLUMN source text NOT NULL DEFAULT 'manual'
  CHECK (source IN ('manual', 'era_import'));

CREATE TABLE remittance_lines (
  id                      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid        NOT NULL DEFAULT app.current_tenant_id()
                                      REFERENCES tenants (id) ON DELETE RESTRICT,
  remittance_id           uuid        NOT NULL,
  switch_reference        text,
  member_number           text,
  service_date            date        NOT NULL,
  tariff_code             text        NOT NULL,
  claimed_cents           bigint      NOT NULL CHECK (claimed_cents >= 0),
  paid_cents              bigint      NOT NULL CHECK (paid_cents >= 0),
  reason_code             text,
  reason_text             text,
  status                  text        NOT NULL DEFAULT 'unmatched'
                                      CHECK (status IN ('matched', 'unmatched', 'ignored')),
  matched_invoice_id      uuid,
  matched_invoice_line_id uuid,
  matched_transaction_id  uuid,
  created_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CONSTRAINT remittance_lines_match_check CHECK (
    (status = 'matched' AND matched_invoice_id IS NOT NULL AND matched_transaction_id IS NOT NULL)
    OR (status IN ('unmatched', 'ignored') AND matched_transaction_id IS NULL)
  ),
  FOREIGN KEY (tenant_id, remittance_id) REFERENCES remittances (tenant_id, id),
  FOREIGN KEY (tenant_id, matched_invoice_id) REFERENCES invoices (tenant_id, id),
  FOREIGN KEY (tenant_id, matched_invoice_line_id) REFERENCES invoice_lines (tenant_id, id),
  FOREIGN KEY (tenant_id, matched_transaction_id) REFERENCES transactions (tenant_id, id)
);

CREATE INDEX remittance_lines_remittance_idx ON remittance_lines (tenant_id, remittance_id);
CREATE INDEX remittance_lines_unmatched_idx ON remittance_lines (tenant_id, status) WHERE status = 'unmatched';

ALTER TABLE remittance_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE remittance_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON remittance_lines
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON remittance_lines TO doctr8_app;
GRANT UPDATE (status, matched_invoice_id, matched_invoice_line_id, matched_transaction_id) ON remittance_lines TO doctr8_app;
