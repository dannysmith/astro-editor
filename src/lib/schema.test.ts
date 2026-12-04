import { describe, it, expect } from 'vitest'
import {
  deserializeCompleteSchema,
  frontmatterSchema,
  FieldType,
  type SchemaField,
} from './schema'

describe('deserializeCompleteSchema', () => {
  // Written as `schema_merger.rs` serialises a schema: camelCase, and optional
  // properties left out rather than null
  it('renames the fields Rust sends to the ones the panel reads', () => {
    const json = JSON.stringify({
      collectionName: 'blog',
      fields: [
        { name: 'title', label: 'Title', fieldType: 'string', required: true },
        {
          name: 'status',
          label: 'Status',
          fieldType: 'enum',
          required: false,
          description: 'Where the post is',
          default: 'draft',
          enumValues: ['draft', 'published'],
        },
        {
          name: 'rating',
          label: 'Rating',
          fieldType: 'number',
          required: false,
          constraints: { min: 0, max: 5, maxExclusive: true },
        },
        {
          name: 'author',
          label: 'Author',
          fieldType: 'reference',
          required: true,
          referenceCollection: 'authors',
        },
        {
          name: 'related',
          label: 'Related',
          fieldType: 'array',
          subType: 'reference',
          required: false,
          arrayReferenceCollection: 'blog',
        },
        {
          name: 'seo.og.title',
          label: 'Title',
          fieldType: 'string',
          required: false,
          isNested: true,
          parentPath: 'seo.og',
        },
      ],
    })

    // `toEqual` treats a property set to undefined as absent
    const expected: SchemaField[] = [
      { name: 'title', label: 'Title', type: FieldType.String, required: true },
      {
        name: 'status',
        label: 'Status',
        type: FieldType.Enum,
        required: false,
        description: 'Where the post is',
        default: 'draft',
        enumValues: ['draft', 'published'],
      },
      {
        name: 'rating',
        label: 'Rating',
        type: FieldType.Number,
        required: false,
        constraints: { min: 0, max: 5, maxExclusive: true },
      },
      {
        name: 'author',
        label: 'Author',
        type: FieldType.Reference,
        required: true,
        reference: 'authors',
      },
      {
        name: 'related',
        label: 'Related',
        type: FieldType.Array,
        subType: FieldType.Reference,
        required: false,
        subReference: 'blog',
      },
      {
        name: 'seo.og.title',
        label: 'Title',
        type: FieldType.String,
        required: false,
        isNested: true,
        parentPath: 'seo.og',
      },
    ]

    expect(deserializeCompleteSchema(json)).toEqual({
      collectionName: 'blog',
      fields: expected,
    })
  })

  it('reads every type Rust names, and a type it doesn’t know as unknown', () => {
    const names = [...Object.values(FieldType), 'tuple']
    const json = JSON.stringify({
      collectionName: 'blog',
      fields: names.map(name => ({
        name,
        label: name,
        fieldType: name,
        subType: name,
        required: false,
      })),
    })

    const fields = deserializeCompleteSchema(json)!.fields
    const expected = [...Object.values(FieldType), FieldType.Unknown]

    expect(fields.map(f => f.type)).toEqual(expected)
    expect(fields.map(f => f.subType)).toEqual(expected)
  })

  it.each([
    ['malformed JSON', '{ not json }'],
    ['an empty string', ''],
    ['null', 'null'],
    ['no collection name', '{"fields":[]}'],
    ['a blank collection name', '{"collectionName":"  ","fields":[]}'],
    ['a collection name that isn’t text', '{"collectionName":1,"fields":[]}'],
    ['no fields', '{"collectionName":"blog"}'],
    ['fields that aren’t a list', '{"collectionName":"blog","fields":"x"}'],
  ])('gives null for %s', (_, json) => {
    expect(deserializeCompleteSchema(json)).toBeNull()
  })
})

describe('frontmatterSchema', () => {
  const field = (name: string, type: FieldType, subType?: FieldType) =>
    ({ name, label: name, type, subType, required: false }) as SchemaField

  it('gives the fields in order, and the ones holding dates', () => {
    const schema = frontmatterSchema([
      field('title', FieldType.String),
      field('pubDate', FieldType.Date),
      field('event.date', FieldType.Date),
      field('dates', FieldType.Array, FieldType.Date),
      field('tags', FieldType.Array, FieldType.String),
    ])

    expect(schema).toEqual({
      fields: ['title', 'pubDate', 'event.date', 'dates', 'tags'],
      dateFields: ['pubDate', 'event.date', 'dates'],
    })
  })
})
