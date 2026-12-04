import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  getPublishedDate,
  getSortOptionsForCollection,
  sortFiles,
  sortFilesByPublishedDate,
} from './sorting'
import { formatIsoDate } from '../dates'
import { FieldType, type CompleteSchema } from '../schema'
import type { FileEntry } from '@/types'
import { makeFileEntry } from '@/test/fixtures'

const mappings = {
  publishedDate: 'publishedDate',
  title: 'title',
  description: 'description',
  draft: 'draft',
}

const entry = (
  name: string,
  frontmatter: FileEntry['frontmatter'] = {}
): FileEntry => makeFileEntry(`blog/${name}`, { frontmatter })

const names = (files: FileEntry[]) => files.map(f => f.name)

describe('getPublishedDate', () => {
  const conventional = ['pubDate', 'date', 'publishedDate']

  // Tests run west of UTC, so a date-only value read as UTC lands a day early
  it.each([
    [{ publishedDate: '2024-01-15' }, 'publishedDate', '2024-01-15'],
    [{ publishedDate: '2024-01-15T10:30:00Z' }, 'publishedDate', '2024-01-15'],
    // Not ISO, so read by the engine's own parser (WebKit's in the app)
    [{ publishedDate: 'January 15, 2024' }, 'publishedDate', '2024-01-15'],
    [{ publishedDate: '2024-01-15' }, conventional, '2024-01-15'],
    [{ date: '2024-01-15', pubDate: '2024-02-01' }, conventional, '2024-02-01'],
    [{}, 'publishedDate', null],
    [{ publishedDate: 'invalid-date' }, 'publishedDate', null],
  ])('reads %o from %o as %s', (frontmatter, fields, expected) => {
    const date = getPublishedDate(frontmatter, fields)
    expect(date && formatIsoDate(date)).toBe(expected)
  })

  describe('east of UTC', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    it('keeps the written date of a datetime', () => {
      vi.stubEnv('TZ', 'Pacific/Auckland')
      const date = getPublishedDate(
        { publishedDate: '2024-01-15T23:30:00Z' },
        'publishedDate'
      )
      expect(formatIsoDate(date!)).toBe('2024-01-15')
    })
  })
})

describe('sortFilesByPublishedDate', () => {
  it('puts undated files first by title, then dated ones newest first', () => {
    const files = [
      entry('jan', { publishedDate: '2024-01-01', title: 'January' }),
      entry('z', { title: 'Z Draft' }),
      entry('feb', { publishedDate: '2024-02-01', title: 'February' }),
      entry('a', { title: 'A Draft' }),
    ]

    expect(names(sortFilesByPublishedDate(files, mappings))).toEqual([
      'a',
      'z',
      'feb',
      'jan',
    ])
  })

  it('sorts undated files without a title by file name', () => {
    const files = [entry('zebra'), entry('apple', null), entry('mango')]

    expect(names(sortFilesByPublishedDate(files, mappings))).toEqual([
      'apple',
      'mango',
      'zebra',
    ])
  })

  it('sorts files on the same date by title', () => {
    const files = [
      entry('1', { publishedDate: '2024-01-15', title: 'Zebra' }),
      entry('2', { publishedDate: '2024-01-15', title: 'Apple' }),
      entry('3', { publishedDate: '2024-01-15', title: 'Mango' }),
    ]

    expect(names(sortFilesByPublishedDate(files, mappings))).toEqual([
      '2',
      '3',
      '1',
    ])
  })

  it('reads the date from the first mapped field a file has', () => {
    const files = [
      entry('older', { date: '2024-01-01' }),
      entry('newer', { pubDate: '2024-02-01', date: '2023-01-01' }),
    ]
    const conventional = {
      ...mappings,
      publishedDate: ['pubDate', 'date', 'publishedDate'],
    }

    expect(names(sortFilesByPublishedDate(files, conventional))).toEqual([
      'newer',
      'older',
    ])
  })

  it('reads publishedDate and title without mappings', () => {
    const files = [
      entry('b', { title: 'Bravo' }),
      entry('old', { publishedDate: '2024-01-01' }),
      entry('a', { title: 'Alpha' }),
      entry('new', { publishedDate: '2024-02-01' }),
    ]

    expect(names(sortFilesByPublishedDate(files, null))).toEqual([
      'a',
      'b',
      'new',
      'old',
    ])
  })
})

describe('sortFiles', () => {
  it('sorts the default mode by the collection’s default sort when it has one', () => {
    const files = [
      entry('b', { title: 'Bravo' }),
      entry('a', { title: 'Alpha', publishedDate: '2024-01-01' }),
    ]
    const byTitle = { mode: 'title', direction: 'asc' as const }
    const config = { mode: 'default', direction: 'desc' as const }

    expect(names(sortFiles(files, config, mappings, byTitle))).toEqual([
      'a',
      'b',
    ])
    expect(names(sortFiles(files, config, mappings))).toEqual(['b', 'a'])
  })
})

describe('the Order sort', () => {
  const schemaWith = (
    name: string,
    type = FieldType.Number
  ): CompleteSchema => ({
    collectionName: 'docs',
    fields: [{ name, label: name, type, required: false }],
  })
  const orderOption = (schema: CompleteSchema) =>
    getSortOptionsForCollection(schema).find(o => o.id === 'order')

  it('is offered for a numeric order, or Starlight’s sidebar.order', () => {
    expect(orderOption(schemaWith('order'))?.field).toBe('order')
    expect(
      orderOption(schemaWith('sidebar.order', FieldType.Integer))?.field
    ).toBe('sidebar.order')
    expect(orderOption(schemaWith('order', FieldType.String))).toBeUndefined()
    expect(orderOption(schemaWith('position'))).toBeUndefined()
  })

  it('names sidebar.order when a schema has both, as the default sort does', () => {
    const both: CompleteSchema = {
      collectionName: 'docs',
      fields: ['order', 'sidebar.order'].map(name => ({
        name,
        label: name,
        type: FieldType.Number,
        required: false,
      })),
    }
    expect(orderOption(both)?.field).toBe('sidebar.order')
  })

  it('sorts by either field, then by file name, with numbers in names compared as numbers', () => {
    const files = [
      entry('10-later'),
      entry('b', { sidebar: { order: 2 } }),
      entry('2-earlier'),
      entry('z', { order: 1 }),
      entry('a', { sidebar: { order: 2 } }),
    ]
    const sorted = sortFiles(
      files,
      { mode: 'order', direction: 'asc' },
      mappings
    )
    expect(names(sorted)).toEqual(['z', 'a', 'b', '2-earlier', '10-later'])
  })
})
