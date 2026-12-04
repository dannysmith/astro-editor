import { describe, expect, it } from 'vitest'
import { selectShots, shotFileName, SHOTS } from './shot-list'

describe('shotFileName', () => {
  it('marks only the dark one', () => {
    expect(shotFileName('git-tab', 'light')).toBe('git-tab.screenshot.png')
    expect(shotFileName('git-tab', 'dark')).toBe('git-tab.screenshot.dark.png')
  })
})

describe('selectShots', () => {
  it('returns every shot without names', () => {
    expect(selectShots([])).toBe(SHOTS)
  })

  it('rejects an unknown name', () => {
    expect(() => selectShots(['nope'])).toThrow('no shot called "nope"')
  })
})
