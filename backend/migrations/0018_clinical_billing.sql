-- Stage 4: bill a visit from the consultation.
--
-- An encounter can optionally carry the appointment type it was booked
-- under (appointment_types already has its own default tariff codes, from
-- the booking stage); billing a visit reads those to pre-fill lines.
ALTER TABLE encounters ADD COLUMN appointment_type_id uuid;
ALTER TABLE encounters ADD CONSTRAINT encounters_appointment_type_fkey
  FOREIGN KEY (tenant_id, appointment_type_id) REFERENCES appointment_types (tenant_id, id);

-- A draft (and, once finalised, the invoice it becomes) can be linked back
-- to the visit it was raised from. At most one draft or invoice per visit:
-- billing it again reopens the existing draft rather than starting another.
ALTER TABLE invoice_drafts ADD COLUMN encounter_id uuid;
ALTER TABLE invoice_drafts ADD CONSTRAINT invoice_drafts_encounter_fkey
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id);
CREATE UNIQUE INDEX invoice_drafts_encounter_uq ON invoice_drafts (tenant_id, encounter_id) WHERE encounter_id IS NOT NULL;

ALTER TABLE invoices ADD COLUMN encounter_id uuid;
ALTER TABLE invoices ADD CONSTRAINT invoices_encounter_fkey
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, id);
CREATE UNIQUE INDEX invoices_encounter_uq ON invoices (tenant_id, encounter_id) WHERE encounter_id IS NOT NULL;
