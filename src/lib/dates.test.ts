import { describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  formatDisplayDate,
  formatIsoDate,
  parseDate,
  parseIsoDate,
  todayIsoDate,
} from './dates'

// Tests run in New York (see `vitest.config.ts`), where reading a date as UTC
// lands on the day before, and a late evening is already tomorrow in UTC

describe('formatIsoDate', () => {
  it.each([
    [new Date(2025, 2, 5), '2025-03-05'],
    [new Date(2025, 0, 15, 23, 30), '2025-01-15'],
  ])('writes %o as %s, in local time', (date, expected) => {
    expect(formatIsoDate(date)).toBe(expected)
  })
})

describe('parseIsoDate', () => {
  it.each([
    ['2025-01-15', new Date(2025, 0, 15)],
    ['2024-02-29', new Date(2024, 1, 29)],
    // YAML allows unpadded months and days
    ['2025-1-5', new Date(2025, 0, 5)],
    // The date as written, whatever the time and offset
    ['2024-01-15T00:00:00Z', new Date(2024, 0, 15)],
    ['2025-01-15T12:30:00.123Z', new Date(2025, 0, 15)],
    ['2025-06-20T08:00:00+05:00', new Date(2025, 5, 20)],
    ['2025-03-10T23:59:59-08:00', new Date(2025, 2, 10)],
    ['2025-01-15 12:30:00', new Date(2025, 0, 15)],
  ])('reads %s as local midnight on that day', (text, expected) => {
    expect(parseIsoDate(text)).toEqual(expected)
  })

  it.each([
    '',
    '2025/01/15',
    '2025-01',
    '2025-13-01',
    '2025-01-32',
    '2025-04-31',
    '2025-02-29',
    '2100-02-29',
  ])('gives undefined for %o', text => {
    expect(parseIsoDate(text)).toBeUndefined()
  })
})

describe('parseDate', () => {
  it.each([
    // ISO dates as parseIsoDate reads them, not as UTC
    ['2025-01-15', new Date(2025, 0, 15)],
    // Astro's blog template writes its dates like this
    ['Jul 08 2022', new Date(2022, 6, 8)],
    ['July 8, 2022', new Date(2022, 6, 8)],
    [0, new Date(0)],
  ])('reads %o', (value, expected) => {
    expect(parseDate(value)).toEqual(expected)
  })

  it.each(['next tuesday', '', true, null, undefined, { year: 2022 }])(
    'gives undefined for %o',
    value => {
      expect(parseDate(value)).toBeUndefined()
    }
  )
})

describe('todayIsoDate', () => {
  it('gives the local date, even when it’s already tomorrow in UTC', () => {
    vi.setSystemTime(new Date(2025, 0, 15, 23, 30))
    onTestFinished(() => {
      vi.useRealTimers()
    })

    expect(todayIsoDate()).toBe('2025-01-15')
  })
})

describe('formatDisplayDate', () => {
  it('names the month so day and month order can’t be misread', () => {
    expect(formatDisplayDate(new Date(2026, 9, 5))).toBe('Oct 5, 2026')
  })
})
