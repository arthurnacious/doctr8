import { describe, expect, it } from 'vitest'

import { compactNumber, compactRand, deltaPct, formatDeltaPct } from './format'

describe('compactNumber', () => {
  it('leaves small numbers grouped but uncompacted', () => {
    expect(compactNumber(284)).toBe('284')
    expect(compactNumber(-284)).toBe('-284')
  })

  it('compacts thousands and millions', () => {
    expect(compactNumber(1284)).toBe('1.3K')
    expect(compactNumber(12_900)).toBe('12.9K')
    expect(compactNumber(4_200_000)).toBe('4.2M')
  })

  it('drops a trailing .0', () => {
    expect(compactNumber(10_000)).toBe('10K')
  })

  it('drops the decimal once the number has 3+ digits', () => {
    expect(compactNumber(123_000)).toBe('123K')
  })
})

describe('compactRand', () => {
  it('uses the full formatted amount under R10,000', () => {
    expect(compactRand(999_900)).toContain('999')
  })

  it('compacts amounts at and above R10,000', () => {
    expect(compactRand(1_000_000)).toBe('R 10K')
  })
})

describe('formatDeltaPct', () => {
  it('signs a positive change with +', () => {
    expect(formatDeltaPct(12.44)).toBe('+12.4%')
  })

  it('signs a negative change with a real minus sign', () => {
    expect(formatDeltaPct(-3.06)).toBe('−3.1%')
  })

  it('shows zero as ±', () => {
    expect(formatDeltaPct(0)).toBe('±0.0%')
  })
})

describe('deltaPct', () => {
  it('computes a relative percentage change', () => {
    expect(deltaPct(60, 50)).toBe(20)
    expect(deltaPct(40, 50)).toBe(-20)
  })

  it('is undefined when there is nothing to compare against', () => {
    expect(deltaPct(100, 0)).toBeUndefined()
    expect(deltaPct(0, 0)).toBeUndefined()
  })
})
