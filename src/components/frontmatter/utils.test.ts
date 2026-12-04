import { describe, it, expect } from 'vitest'
import { showsEmojiButton, switchIsOn, valueToString } from './utils'
import { FieldType, type SchemaField } from '../../lib/schema'

describe('switchIsOn', () => {
  // [file's value, schema default, on]
  it.each<[unknown, unknown, boolean]>([
    [true, undefined, true],
    [false, undefined, false],
    ['true', undefined, true],
    ['false', undefined, false],
    [1, undefined, false],
    [['true'], undefined, false],
    [undefined, undefined, false],
    [undefined, 'true', true],
    [null, 'true', true],
    ['', 'true', true],
    [undefined, true, true],
    [undefined, 'false', false],
    [false, 'true', false],
  ])('for %j with the default %j: %s', (value, schemaDefault, on) => {
    const field: SchemaField = {
      name: 'draft',
      label: 'Draft',
      type: FieldType.Boolean,
      required: false,
      default: schemaDefault,
    }
    expect(switchIsOn(value, field)).toBe(on)
  })
})

describe('showsEmojiButton', () => {
  it.each([
    ['emoji', 'macos', true],
    ['meta.emoji', 'macos', true],
    ['emojis', 'macos', false],
    ['emoji', 'windows', false],
    ['emoji', undefined, false],
  ])('for %s on %s: %s', (name, platform, shown) => {
    expect(showsEmojiButton(name, platform)).toBe(shown)
  })
})

describe('valueToString', () => {
  it.each([
    [null, ''],
    [undefined, ''],
    ['text', 'text'],
    [3.5, '3.5'],
    [false, 'false'],
    [['a', 'b'], 'a,b'],
    [{ a: 1 }, ''],
  ])('shows %j as %j', (value, text) => {
    expect(valueToString(value)).toBe(text)
  })
})
