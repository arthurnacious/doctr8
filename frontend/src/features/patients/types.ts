/** Shapes returned by the people API (backend/src/modules/people). */

export type PatientStatus = 'active' | 'inactive'
export type StatusFilter = PatientStatus | 'all'
export type InactiveReason = 'moved' | 'deceased' | 'other'

export interface MainMemberRef {
  person_id: string
  first_name: string
  last_name: string
}

/** One row of POST /patients/search. ID numbers arrive already masked. */
export interface PatientListItem {
  patient_id: string
  person_id: string
  account_id: string
  account_no: number
  dependant_code: string
  status: PatientStatus
  title: string | null
  first_name: string
  last_name: string
  date_of_birth: string | null
  id_number_masked: string | null
  scheme_name: string | null
  plan_name: string | null
  membership_number: string | null
  main_member: MainMemberRef | null
}

export interface PatientPage {
  items: Array<PatientListItem>
  total: number
  page: number
  page_size: number
}

export interface PatientSearchParams {
  query: string
  status: StatusFilter
  page: number
}

export type FileMode =
  'patient_per_file' | 'family_per_file' | 'debtor_per_visit'

/** GET /patient-files/{id}: the file (account) as patient staff see it. */
export interface PatientFile {
  id: string
  account_no: number
  file_mode: FileMode
  status: 'open' | 'closed'
  guarantor: { id: string; first_name: string; last_name: string }
  medical_aid: {
    membership_id: string
    scheme_name: string
    plan_name: string
    membership_number: string
    main_member_person_id: string
  } | null
  patients: Array<{
    patient_id: string
    person_id: string
    first_name: string
    last_name: string
    dependant_code: string
    status: PatientStatus
    /** moved | deceased | other | null */
    inactive_reason: InactiveReason | null
    date_of_death: string | null
  }>
  created_at: string
  updated_at: string
}

export type Sex = 'female' | 'male' | 'other' | 'unknown'
export type IdType = 'sa_id' | 'passport' | 'other'

/** GET /persons/{id}: full details, including the unmasked ID number. */
export interface PersonDetails {
  id: string
  title: string | null
  first_name: string
  last_name: string
  preferred_name: string | null
  date_of_birth: string | null
  sex: Sex | null
  id_type: IdType | null
  id_number: string | null
  id_country: string | null
  email: string | null
  mobile: string | null
  home_phone: string | null
  address_line1: string | null
  address_line2: string | null
  suburb: string | null
  city: string | null
  postal_code: string | null
  /** Set once this record has been merged into another; it's no longer live. */
  merged_into_person_id: string | null
  created_at: string
  updated_at: string
}

/**
 * One period an account was covered by a given membership. Newest first;
 * `valid_to: null` is the current one.
 * GET /accounts/{id}/membership-history
 */
export interface MembershipHistoryEntry {
  membership_id: string
  scheme_name: string
  plan_name: string
  membership_number: string
  main_member_person_id: string
  valid_from: string
  valid_to: string | null
}

export interface Scheme {
  id: string
  name: string
  code: string | null
  plans: Array<{ id: string; name: string; code: string | null }>
}

/** POST /persons/search: enough to pick someone, no ID number or contacts. */
export interface PersonSummary {
  id: string
  title: string | null
  first_name: string
  last_name: string
  preferred_name: string | null
  date_of_birth: string | null
}

/** One person in a duplicate group. GET /persons/duplicates */
export interface DuplicateCandidate {
  id: string
  title: string | null
  first_name: string
  last_name: string
  preferred_name: string | null
  date_of_birth: string | null
  id_number: string | null
  files_count: number
}

export type DuplicateReason = 'same_id_number' | 'same_name_and_dob'

export interface DuplicateGroup {
  reason: DuplicateReason
  people: Array<DuplicateCandidate>
}

export type DocType =
  | 'id_document'
  | 'proof_of_address'
  | 'medical_aid_card'
  | 'referral_letter'
  | 'report'
  | 'consent_form'
  | 'other'

/** A patient document's metadata. The bytes live in object storage. */
export interface Document {
  id: string
  person_id: string
  /** Set when uploaded from a visit (e.g. a lab result or scan). */
  encounter_id: string | null
  doc_type: DocType
  original_filename: string
  content_type: string
  size_bytes: number
  note: string | null
  uploaded_by: string | null
  created_at: string
}

/** GET /documents/{id}/download: a short-lived link to the file itself. */
export interface DownloadLink {
  url: string
  expires_in_secs: number
}

export type ConsentType = 'processing' | 'share_with_medical_aid' | 'marketing'
export type ConsentStatus = 'given' | 'withdrawn'

/**
 * One consent event, given or withdrawn. Append-only: the current state for
 * a consent_type is just its latest row (the list comes back newest first).
 * GET/POST /persons/{id}/consent
 */
export interface ConsentRecord {
  id: string
  person_id: string
  consent_type: ConsentType
  status: ConsentStatus
  note: string | null
  recorded_by: string | null
  recorded_at: string
}
