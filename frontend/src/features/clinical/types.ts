/** Wire types for backend/src/modules/clinical/encounters. */

export type EncounterStatus = 'open' | 'completed' | 'cancelled'

export interface EncounterPatient {
  patient_id: string
  account_id: string
  dependant_code: string
  first_name: string
  last_name: string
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
  created_at: string
}
