-- =============================================================================
-- doctr8 — Medical aid membership history
--
-- A membership no longer gets overwritten when a family changes scheme or
-- plan: `account_memberships` records, per account, which membership
-- applied and for how long. Changing medical aid closes the account's
-- current period and opens a new one; the old membership row itself is
-- never edited. (A membership can already be used by more than one
-- account — e.g. two dependants each with their own patient-per-file
-- account under the same family membership number — so the history lives
-- on the account side of that relationship, not on the membership.)
--
-- Invoices snapshot which membership applied on their invoice date, so a
-- later medical aid change never rewrites an invoice already raised.
-- =============================================================================

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Run migrations as a superuser or a BYPASSRLS role';
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- account_memberships
-- -----------------------------------------------------------------------------

CREATE TABLE account_memberships (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL DEFAULT app.current_tenant_id()
                            REFERENCES tenants (id) ON DELETE RESTRICT,
  account_id    uuid        NOT NULL,
  membership_id uuid        NOT NULL,
  valid_from    date        NOT NULL,
  valid_to      date,
  created_by    uuid        REFERENCES users (id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_memberships_period_check CHECK (valid_to IS NULL OR valid_to >= valid_from),
  FOREIGN KEY (tenant_id, account_id)    REFERENCES accounts (tenant_id, id),
  FOREIGN KEY (tenant_id, membership_id) REFERENCES medical_aid_memberships (tenant_id, id)
);

-- At most one open (current) period per account.
CREATE UNIQUE INDEX account_memberships_current_uq
  ON account_memberships (tenant_id, account_id) WHERE valid_to IS NULL;

CREATE INDEX account_memberships_account_idx    ON account_memberships (tenant_id, account_id, valid_from);
CREATE INDEX account_memberships_membership_idx ON account_memberships (tenant_id, membership_id);

-- Backfill: every account with a membership today gets one open period,
-- dated from when the account was created (we have no earlier history).
INSERT INTO account_memberships (tenant_id, account_id, membership_id, valid_from, created_by, created_at)
SELECT a.tenant_id, a.id, a.membership_id, a.created_at::date, a.created_by, a.created_at
  FROM accounts a
 WHERE a.membership_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- Keep accounts.membership_id in step with account_memberships. Existing
-- code reads accounts.membership_id directly (it's the fast, current
-- pointer); account_memberships is the authoritative history. Checked at
-- COMMIT, the same way file_mode and the file-mode patient rules are.
-- -----------------------------------------------------------------------------

CREATE FUNCTION app.validate_account_membership(p_tenant uuid, p_account uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_declared uuid;
  v_current  uuid;
BEGIN
  SELECT membership_id INTO v_declared FROM accounts WHERE tenant_id = p_tenant AND id = p_account;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  SELECT membership_id INTO v_current FROM account_memberships
   WHERE tenant_id = p_tenant AND account_id = p_account AND valid_to IS NULL;
  IF v_declared IS DISTINCT FROM v_current THEN
    RAISE EXCEPTION USING ERRCODE = 'D8011',
      MESSAGE = 'accounts.membership_id must match the account''s current (open) entry in account_memberships';
  END IF;
END
$$;

CREATE FUNCTION app.accounts_membership_history_validate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM app.validate_account_membership(NEW.tenant_id, NEW.id);
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER accounts_membership_matches_history
  AFTER INSERT OR UPDATE OF membership_id ON accounts
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.accounts_membership_history_validate();

CREATE FUNCTION app.account_memberships_validate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM app.validate_account_membership(NEW.tenant_id, NEW.account_id);
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER account_memberships_matches_account
  AFTER INSERT OR UPDATE OF valid_to ON account_memberships
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.account_memberships_validate();

-- -----------------------------------------------------------------------------
-- Row-level security
-- -----------------------------------------------------------------------------

ALTER TABLE account_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_memberships FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON account_memberships
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT EXECUTE ON FUNCTION app.validate_account_membership(uuid, uuid) TO doctr8_app;

GRANT SELECT, INSERT ON account_memberships TO doctr8_app;
-- Closing a period is the only edit a history row ever gets.
GRANT UPDATE (valid_to) ON account_memberships TO doctr8_app;

-- -----------------------------------------------------------------------------
-- Invoices: snapshot the membership effective on the invoice date.
-- -----------------------------------------------------------------------------

ALTER TABLE invoices ADD COLUMN membership_id uuid;

ALTER TABLE invoices
  ADD CONSTRAINT invoices_membership_fk
  FOREIGN KEY (tenant_id, membership_id) REFERENCES medical_aid_memberships (tenant_id, id);

CREATE INDEX invoices_membership_idx ON invoices (tenant_id, membership_id) WHERE membership_id IS NOT NULL;

-- Backfill, best effort, from the history just built above.
UPDATE invoices i
   SET membership_id = (
     SELECT am.membership_id
       FROM account_memberships am
      WHERE am.tenant_id = i.tenant_id AND am.account_id = i.account_id
        AND am.valid_from <= i.invoice_date
        AND (am.valid_to IS NULL OR am.valid_to >= i.invoice_date)
      ORDER BY am.valid_from DESC
      LIMIT 1
   );
