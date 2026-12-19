import { describe, expect, it } from 'vitest'

import { diagnosisWarnings } from './format'

const TODAY = '2026-12-19'

const diagnosis = (over: Partial<Parameters<typeof diagnosisWarnings>[0]> = {}) => ({
  icd10_code: 'O80',
  is_primary: false,
  valid_as_primary: true,
  sex: null,
  min_age_years: null,
  max_age_years: null,
  ...over,
})

describe('diagnosisWarnings', () => {
  it('is quiet when nothing is off', () => {
    expect(diagnosisWarnings(diagnosis(), undefined, TODAY)).toEqual([])
  })

  it('flags a code not valid as primary only when it is the primary', () => {
    const d = diagnosis({ valid_as_primary: false })
    expect(diagnosisWarnings(d, undefined, TODAY)).toEqual([])
    expect(
      diagnosisWarnings({ ...d, is_primary: true }, undefined, TODAY),
    ).toEqual(["O80 isn't usually valid as a primary diagnosis."])
  })

  it('flags a sex mismatch, and an unrecorded sex', () => {
    const d = diagnosis({ sex: 'female' })
    expect(
      diagnosisWarnings(d, { sex: 'female', date_of_birth: null }, TODAY),
    ).toEqual([])
    expect(
      diagnosisWarnings(d, { sex: 'male', date_of_birth: null }, TODAY),
    ).toEqual(['O80 is for female patients only.'])
    expect(
      diagnosisWarnings(d, { sex: null, date_of_birth: null }, TODAY),
    ).toEqual(["O80 is for female patients; the patient's sex isn't recorded."])
  })

  it('flags an age outside the range, and an unrecorded date of birth', () => {
    const d = diagnosis({ min_age_years: 12, max_age_years: 55 })
    expect(
      diagnosisWarnings(d, { sex: null, date_of_birth: '2000-01-01' }, TODAY),
    ).toEqual([])
    expect(
      diagnosisWarnings(d, { sex: null, date_of_birth: '1960-01-01' }, TODAY)[0],
    ).toMatch(/ages 12–55; the patient is 66/)
    expect(
      diagnosisWarnings(d, { sex: null, date_of_birth: null }, TODAY),
    ).toEqual([
      "O80 has an age range; the patient's date of birth isn't recorded.",
    ])
  })
})
