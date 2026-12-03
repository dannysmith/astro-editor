import { describe, it, expect } from 'vitest'
import { camelCaseToTitleCase } from './utils'

describe('camelCaseToTitleCase', () => {
  it.each([
    ['title', 'Title'],
    ['firstName', 'First Name'],
    ['someVeryLongFieldName', 'Some Very Long Field Name'],
    ['redirectURL', 'Redirect URL'],
    ['parseXMLData', 'Parse XML Data'],
    ['', ''],
  ])('turns %j into %j', (name, label) => {
    expect(camelCaseToTitleCase(name)).toBe(label)
  })
})
