import { describe, expect, it } from 'vitest'

import { daysUntil, formatFinnishDate } from './dates'

describe('daysUntil', () => {
  it('counts whole calendar days regardless of the time of day', () => {
    expect(daysUntil('2027-01-16', new Date(2026, 10, 26, 9, 30))).toBe(51)
    expect(daysUntil('2027-01-16', new Date(2026, 10, 26, 23, 59))).toBe(51)
  })

  it('is zero on the day and negative afterwards', () => {
    expect(daysUntil('2027-01-16', new Date(2027, 0, 16, 8, 0))).toBe(0)
    expect(daysUntil('2027-01-16', new Date(2027, 0, 18))).toBe(-2)
  })

  it('is not thrown off by daylight saving changes', () => {
    // Finland switches to summer time on 28 March 2027.
    expect(daysUntil('2027-04-01', new Date(2027, 2, 20))).toBe(12)
  })
})

describe('formatFinnishDate', () => {
  it('writes day.month.year without leading zeros', () => {
    expect(formatFinnishDate('2027-01-16')).toBe('16.1.2027')
  })
})
