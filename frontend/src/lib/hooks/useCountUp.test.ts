import { describe, expect, it } from 'vitest'

import { easeOutCubic } from './useCountUp'

describe('easeOutCubic', () => {
  it('starts at 0 and ends at 1', () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
  })

  it('front-loads progress (ease-out): past the midpoint by t=0.5', () => {
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
  })

  it('is monotonically increasing', () => {
    const steps = [0, 0.2, 0.4, 0.6, 0.8, 1].map(easeOutCubic)
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1])
    }
  })
})
