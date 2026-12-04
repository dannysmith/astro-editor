import { describe, it, expect } from 'vitest'
import { filterByLabel } from './CommandPalette'

describe('filterByLabel', () => {
  const value = 'open-collection-blog:Open Collection: blog'

  it.each([
    { search: 'blog', matches: 1 },
    { search: 'collection: b', matches: 1 },
    { search: 'open-collection', matches: 0 },
  ])(
    'gives "$search" $matches, searching the label only',
    ({ search, matches }) => {
      expect(filterByLabel(value, search)).toBe(matches)
    }
  )
})
