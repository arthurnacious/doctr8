-- Contract phase of 0030: drop the plaintext id_number column now that
-- every existing row has been backfilled into id_number_enc/_nonce/_hash
-- by `doctr8-api backfill-id-encryption`. Apply this only after that
-- command has run and been verified against this database — running it
-- too early silently discards any row the backfill hadn't reached yet.

ALTER TABLE persons DROP COLUMN id_number;

-- Now that every row has been backfilled, the pair-check 0030 added
-- NOT VALID can actually hold; check it for real instead of trusting it
-- blindly forever.
ALTER TABLE persons VALIDATE CONSTRAINT persons_id_pair_check;
