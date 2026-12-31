-- Field-level encryption for persons.id_number (POPIA — see
-- docs/SECURITY-REVIEW.md). Expand phase: add the encrypted columns and a
-- keyed-hash index, alongside the existing plaintext column. The plaintext
-- column is kept here only as the source for the one-off
-- `doctr8-api backfill-id-encryption` command; a later migration
-- (0031) drops it once every row has been backfilled.
--
-- Format validation (the SA-ID-shape check) moves out of SQL and into the
-- application (common::validation::sa_id_number / persons::dto), since a
-- CHECK constraint can no longer see the plaintext. Uniqueness and exact-
-- match search move from comparing `id_number` to comparing
-- `id_number_hash`, an HMAC-SHA256 of the same normalised value.

ALTER TABLE persons
  ADD COLUMN id_number_enc   bytea,
  ADD COLUMN id_number_nonce bytea,
  ADD COLUMN id_number_hash  bytea;

ALTER TABLE persons DROP CONSTRAINT persons_sa_id_check;
ALTER TABLE persons DROP CONSTRAINT persons_id_pair_check;
-- NOT VALID: an existing row with id_type set necessarily has
-- id_number_hash still NULL at this point (the backfill hasn't run yet),
-- which this constraint would otherwise reject outright. Migration 0031
-- validates it for real, once the backfill has populated every row's hash.
ALTER TABLE persons
  ADD CONSTRAINT persons_id_pair_check
  CHECK ((id_type IS NULL) = (id_number_hash IS NULL)) NOT VALID;

DROP INDEX persons_identity_uq;
CREATE UNIQUE INDEX persons_identity_uq
  ON persons (tenant_id, id_type, coalesce(id_country, ''), id_number_hash)
  WHERE id_number_hash IS NOT NULL;

-- The column-level UPDATE grant below named the old `id_number` column
-- directly; that grant stays valid for the columns that still exist, but
-- doctr8_app also needs it for these three new ones, or every edit that
-- touches a person's ID number fails with insufficient_privilege (42501),
-- which the API maps straight to 403 Forbidden — not a real permission
-- issue, just a forgotten grant. (The old grant's `id_number` entry is
-- dropped automatically, with no error, when 0031 drops that column.)
GRANT UPDATE (id_number_enc, id_number_nonce, id_number_hash) ON persons TO doctr8_app;
