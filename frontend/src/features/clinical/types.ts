/** Wire types for backend/src/modules/clinical/encounters. */

export type EncounterStatus = 'open' | 'completed' | 'cancelled'

export interface EncounterPatient {
  patient_id: string
  account_id: string
  dependant_code: string
  person_id: string
  first_name: string
  last_name: string
}

export type BillingState = 'not_billed' | 'draft' | 'invoiced'

export interface BillingStatus {
  status: BillingState
  /** The draft's id, or (once finalised) the invoice's. */
  id: string | null
}

export interface TariffRef {
  code_set: string
  code: string
  description: string
}

export interface Encounter {
  id: string
  status: EncounterStatus
  start_time: string
  end_time: string | null
  patient: EncounterPatient
  practitioner_id: string
  practitioner: string
  location_id: string
  location: string
  appointment_type_id: string | null
  appointment_id: string | null
  /** Empty except on a single-encounter fetch. */
  default_tariff_codes: Array<TariffRef>
  billing: BillingStatus
  created_at: string
}

export type NoteStatus = 'draft' | 'signed'

export interface Note {
  id: string
  encounter_id: string
  template_id: string | null
  subjective: string | null
  objective: string | null
  assessment: string | null
  plan: string | null
  status: NoteStatus
  signed_at: string | null
  signed_by_name: string | null
  created_at: string
  updated_at: string
}

export interface NoteDraft {
  template_id?: string | null
  subjective?: string | null
  objective?: string | null
  assessment?: string | null
  plan?: string | null
}

export interface Addendum {
  id: string
  note_id: string
  body: string
  author_name: string
  created_at: string
}

export interface NoteTemplate {
  id: string
  name: string
  subjective: string | null
  objective: string | null
  assessment: string | null
  plan: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export type VitalFlag =
  | 'systolic_bp'
  | 'diastolic_bp'
  | 'pulse_bpm'
  | 'temperature_celsius'
  | 'oxygen_saturation_pct'
  | 'glucose_mmol_l'
  | 'bmi'

export interface Vitals {
  id: string
  encounter_id: string
  systolic_bp: number | null
  diastolic_bp: number | null
  pulse_bpm: number | null
  temperature_celsius: string | null
  weight_kg: string | null
  height_cm: string | null
  bmi: string | null
  oxygen_saturation_pct: number | null
  glucose_mmol_l: string | null
  flags: Array<VitalFlag>
  created_at: string
  updated_at: string
}

export interface VitalsDraft {
  systolic_bp?: number | null
  diastolic_bp?: number | null
  pulse_bpm?: number | null
  temperature_celsius?: number | null
  weight_kg?: number | null
  height_cm?: number | null
  oxygen_saturation_pct?: number | null
  glucose_mmol_l?: number | null
}

export interface VitalsTrendPoint {
  encounter_id: string
  recorded_at: string
  systolic_bp: number | null
  diastolic_bp: number | null
  pulse_bpm: number | null
  temperature_celsius: string | null
  weight_kg: string | null
  height_cm: string | null
  oxygen_saturation_pct: number | null
  glucose_mmol_l: string | null
}

export type Severity = 'mild' | 'moderate' | 'severe'

export interface Allergy {
  id: string
  person_id: string
  substance: string
  severity: Severity
  onset_date: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ChronicCondition {
  id: string
  person_id: string
  condition: string
  severity: Severity | null
  onset_date: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface Diagnosis {
  id: string
  encounter_id: string
  icd10_code: string
  description: string
  is_primary: boolean
  valid_as_primary: boolean
  sex: 'female' | 'male' | null
  min_age_years: number | null
  max_age_years: number | null
  /** Approximate: see the backend migration's note. Almost always false. */
  is_pmb: boolean
  created_at: string
}

export interface PrescriptionItem {
  id: string
  nappi_code: string
  description: string
  dose: string
  frequency: string
  duration: string
  quantity: number
  repeats: number
  is_chronic: boolean
  /** A plain text match against a recorded allergy's substance, not real
   * drug-class checking — the allergy's substance, or null. */
  allergy_warning: string | null
  created_at: string
}

export interface PrescriptionPractice {
  name: string
  pcns_number: string | null
  address_line1: string | null
  address_line2: string | null
  suburb: string | null
  city: string | null
  postal_code: string | null
  phone: string | null
  email: string | null
}

export interface PrescriptionPrescriber {
  id: string
  name: string
  practice_number: string | null
  hpcsa_number: string | null
}

export interface PrescriptionPatient {
  first_name: string
  last_name: string
  dependant_code: string
}

export interface Prescription {
  id: string
  encounter_id: string
  practice: PrescriptionPractice
  prescriber: PrescriptionPrescriber
  patient: PrescriptionPatient
  items: Array<PrescriptionItem>
  created_at: string
}

export type LetterKind = 'referral' | 'sick_note'

export interface LetterTemplate {
  id: string
  name: string
  kind: LetterKind
  body: string
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface ClinicalLetter {
  id: string
  encounter_id: string
  kind: LetterKind
  template_id: string | null
  body: string
  sick_from: string | null
  sick_to: string | null
  practice: PrescriptionPractice
  practitioner: PrescriptionPrescriber
  patient: EncounterPatient
  created_at: string
}
