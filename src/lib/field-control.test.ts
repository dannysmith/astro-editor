import { describe, it, expect } from 'vitest'
import { fieldControl, type FieldControl } from './field-control'
import { FieldType, type SchemaField } from './schema'

const typed = (
  type: FieldType,
  extra: Partial<SchemaField> = {}
): SchemaField => ({ name: 'x', label: 'X', type, required: false, ...extra })

const array = (extra: Partial<SchemaField>) => typed(FieldType.Array, extra)

const conventional = { title: 'title', description: 'description' }

describe('fieldControl', () => {
  // [what, control, name, schema field, value]
  it.each<[string, FieldControl, string, SchemaField | undefined, unknown]>([
    ['a boolean', 'boolean', 'x', typed(FieldType.Boolean), undefined],
    ['a number', 'number', 'x', typed(FieldType.Number), undefined],
    ['an integer', 'number', 'x', typed(FieldType.Integer), undefined],
    ['a date', 'date', 'x', typed(FieldType.Date), undefined],
    ['an enum', 'enum', 'x', typed(FieldType.Enum, { enumValues: ['a'] }), 'a'],
    ['an enum without values', 'text', 'x', typed(FieldType.Enum), 'a'],
    ['a reference', 'reference', 'x', typed(FieldType.Reference), 'a'],
    ['an image', 'image', 'x', typed(FieldType.Image), 'a.png'],
    ['an email', 'email', 'x', typed(FieldType.Email), undefined],
    ['a URL', 'url', 'x', typed(FieldType.URL), undefined],
    [
      'an array of references',
      'references',
      'x',
      array({ subType: FieldType.Reference, subReference: 'authors' }),
      undefined,
    ],
    [
      'an array of references to a collection not found',
      'json',
      'x',
      array({ subType: FieldType.Reference }),
      undefined,
    ],
    [
      'an array of images',
      'images',
      'x',
      array({ subType: FieldType.Image }),
      undefined,
    ],
    [
      'an array of dates',
      'json',
      'x',
      array({ subType: FieldType.Date }),
      undefined,
    ],
    [
      'an array of strings',
      'list',
      'x',
      array({ subType: FieldType.String }),
      undefined,
    ],
    [
      'an array of numbers',
      'list',
      'x',
      array({ subType: FieldType.Number }),
      undefined,
    ],
    [
      'an array of integers',
      'list',
      'x',
      array({ subType: FieldType.Integer }),
      undefined,
    ],
    ['an array of unknown items', 'list', 'x', array({}), ['a']],
    [
      'strings that fit',
      'list',
      'x',
      array({ subType: FieldType.String }),
      ['a', 'b'],
    ],
    [
      'numbers that fit',
      'list',
      'x',
      array({ subType: FieldType.Integer }),
      [1, 2],
    ],
    [
      'strings with a number among them',
      'json',
      'x',
      array({ subType: FieldType.String }),
      ['react', 123],
    ],
    [
      'numbers with a string among them',
      'json',
      'x',
      array({ subType: FieldType.Number }),
      [1, 'x', 2],
    ],
    [
      'a single string where a list goes',
      'json',
      'x',
      array({ subType: FieldType.String }),
      'react',
    ],
    ['a list left empty', 'list', 'x', array({}), null],
    [
      'a list of options',
      'options',
      'x',
      array({ subType: FieldType.Enum, enumValues: ['a', 'b'] }),
      ['b'],
    ],
    [
      'a list of options left empty',
      'options',
      'x',
      array({ subType: FieldType.Enum, enumValues: ['a', 'b'] }),
      undefined,
    ],
    [
      'a single option where a list goes',
      'json',
      'x',
      array({ subType: FieldType.Enum, enumValues: ['a', 'b'] }),
      'a',
    ],
    [
      'a list of options without its options',
      'json',
      'x',
      array({ subType: FieldType.Enum }),
      ['a'],
    ],
    ['an untyped object', 'json', 'x', typed(FieldType.Object), undefined],
    [
      'an unknown type holding an object',
      'json',
      'x',
      typed(FieldType.Unknown),
      { a: 1 },
    ],
    [
      'an unknown type holding text',
      'text',
      'x',
      typed(FieldType.Unknown),
      'a',
    ],
    ['the title', 'title', 'title', typed(FieldType.String), 'A'],
    [
      'the description',
      'description',
      'description',
      typed(FieldType.String),
      'A',
    ],
    ['a number named title', 'number', 'title', typed(FieldType.Number), 1],
    ['text with no schema', 'text', 'x', undefined, 'a'],
    ['nothing with no schema', 'text', 'x', undefined, undefined],
    ['the title with no schema', 'title', 'title', undefined, 'A'],
    ['strings with no schema', 'list', 'x', undefined, ['a', 'b']],
    ['an empty list with no schema', 'list', 'x', undefined, []],
    ['numbers with no schema', 'json', 'x', undefined, [1, 2]],
    ['mixed values with no schema', 'json', 'x', undefined, ['a', 1]],
    ['an object with no schema', 'json', 'x', undefined, { a: 1 }],
  ])('gives %s the %s control', (_, control, name, field, value) => {
    expect(fieldControl(name, field, value, conventional)).toBe(control)
  })

  it("uses the collection's title and description fields", () => {
    const mappings = { title: 'heading', description: 'summary' }
    const text = typed(FieldType.String)

    expect(fieldControl('heading', text, 'A', mappings)).toBe('title')
    expect(fieldControl('summary', text, 'A', mappings)).toBe('description')
    expect(fieldControl('title', text, 'A', mappings)).toBe('text')
  })
})
