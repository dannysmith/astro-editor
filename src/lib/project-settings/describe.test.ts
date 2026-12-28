import { describe, expect, it } from 'vitest'
import type { FileEntry } from '@/lib/bindings'
import { FieldType, type SchemaField } from '../schema'
import { getSortOptionsForCollection } from '../files/sorting'
import { makeCollection, makeScan } from '../../test/fixtures'
import {
  defaultSortChoices,
  describeConstraints,
  describeOrigin,
  describeImageFolder,
  exampleImagePath,
  describeFieldType,
  frontmatterKeysOfType,
} from './describe'

const field = (overrides: Partial<SchemaField>): SchemaField => ({
  name: 'field',
  label: 'Field',
  type: FieldType.String,
  required: false,
  ...overrides,
})

describe('describeFieldType', () => {
  it('names references and what arrays hold', () => {
    expect(
      describeFieldType(
        field({ type: FieldType.Reference, reference: 'authors' })
      )
    ).toBe('reference to authors')
    expect(
      describeFieldType(field({ type: FieldType.Array, subReference: 'posts' }))
    ).toBe('array of references to posts')
    expect(
      describeFieldType(
        field({ type: FieldType.Array, subType: FieldType.Date })
      )
    ).toBe('array of date')
    expect(
      describeFieldType(field({ type: FieldType.Enum, enumValues: ['a', 'b'] }))
    ).toBe('one of `a`, `b`')
    expect(
      describeFieldType(
        field({
          type: FieldType.Array,
          subType: FieldType.Enum,
          enumValues: ['a', 'b'],
        })
      )
    ).toBe('array of `a`, `b`')
  })
})

describe('describeConstraints', () => {
  it('joins inclusive bounds into a range, and keeps exclusive ones apart', () => {
    expect(
      describeConstraints(field({ constraints: { min: 1, max: 5 } }))
    ).toEqual(['1–5'])
    expect(
      describeConstraints(
        field({ constraints: { min: 0, minExclusive: true, max: 5 } })
      )
    ).toEqual(['> 0', '≤ 5'])
  })

  it('describes lengths, item counts, patterns and defaults', () => {
    expect(
      describeConstraints(
        field({
          constraints: { minLength: 3, maxLength: 100, maxItems: 2 },
          default: 'draft',
        })
      )
    ).toEqual(['3–100 characters', 'at most 2 items', 'defaults to `"draft"`'])
  })
})

describe('defaultSortChoices', () => {
  it('offers each sort mode both ways round, worded for its kind', () => {
    const choices = defaultSortChoices(getSortOptionsForCollection(null))
    expect(choices.map(c => c.label)).toEqual([
      'Title, A to Z',
      'Title, Z to A',
      'Filename, A to Z',
      'Filename, Z to A',
      'Last Modified, oldest first',
      'Last Modified, newest first',
    ])
    expect(choices[1]?.sort).toEqual({ mode: 'title', direction: 'desc' })
  })
})

describe('frontmatterKeysOfType', () => {
  const file = (frontmatter: FileEntry['frontmatter']): FileEntry => ({
    id: 'id',
    path: 'path.md',
    name: 'path',
    extension: 'md',
    collection: 'notes',
    last_modified: null,
    frontmatter,
    is_entry: true,
  })
  const files = [
    file({ heading: 'One', posted: '2024-01-01', hidden: true }),
    file({ heading: 'Two', subtitle: 'More', posted: '2024-02-01' }),
  ]

  it('finds keys by the kind of value they hold, most common first', () => {
    expect(frontmatterKeysOfType(files, FieldType.String)).toEqual([
      'heading',
      'subtitle',
    ])
    expect(frontmatterKeysOfType(files, FieldType.Date)).toEqual(['posted'])
    expect(frontmatterKeysOfType(files, FieldType.Boolean)).toEqual(['hidden'])
  })
})

describe('describeOrigin', () => {
  const scan = makeScan([])

  it('names the loader and the config', () => {
    expect(describeOrigin(makeCollection({ name: 'blog' }), scan)).toBe(
      'From `glob()` in `src/content.config.ts`.'
    )
    expect(
      describeOrigin(
        makeCollection({
          name: 'notes',
          kind: 'unknown',
          loaderName: 'notionLoader',
        }),
        scan
      )
    ).toBe(
      'From `notionLoader()` in `src/content.config.ts`. Its folder is assumed to be the one named after it.'
    )
  })

  it('names loaders that wrap glob() or load data', () => {
    expect(
      describeOrigin(
        makeCollection({ name: 'docs', loaderName: 'docsLoader' }),
        scan
      )
    ).toBe('From `docsLoader()` in `src/content.config.ts`.')
    expect(
      describeOrigin(
        makeCollection({ name: 'authors', kind: 'data', loaderName: 'file' }),
        scan
      )
    ).toBe(
      "JSON or YAML data from `file()` in `src/content.config.ts`. Data collections aren't edited here."
    )
    // A legacy `type: 'data'` collection has no loader
    expect(
      describeOrigin(makeCollection({ name: 'authors', kind: 'data' }), scan)
    ).toBe(
      "JSON or YAML data from `src/content.config.ts`. Data collections aren't edited here."
    )
  })

  it('says when the folder is where Astro last loaded the entries from', () => {
    const talks = makeCollection({
      name: 'talks',
      kind: 'unknown',
      loaderName: 'markdownFolder',
      folderSource: 'dataStore',
    })
    expect(describeOrigin(talks, scan)).toBe(
      'From `markdownFolder()` in `src/content.config.ts`. Its folder is where Astro last loaded its entries from.'
    )
    expect(describeOrigin({ ...talks, loaderName: null }, scan)).toBe(
      "Its definition in `src/content.config.ts` couldn't be read, perhaps because it's in another file, so its folder is where Astro last loaded its entries from."
    )
  })

  it('says when a loader probably doesn’t read files', () => {
    const books = makeCollection({
      name: 'books',
      kind: 'unknown',
      loaderName: 'atprotoLoader',
      folderStatus: 'missing',
      folderSource: 'convention',
    })
    expect(describeOrigin(books, scan)).toBe(
      "From `atprotoLoader()` in `src/content.config.ts`, which probably doesn't read files."
    )
  })

  it('names a loader written in place in the config', () => {
    const journal = makeCollection({
      name: 'journal',
      kind: 'unknown',
      inlineLoader: true,
      folderStatus: 'missing',
      folderSource: 'convention',
    })
    expect(describeOrigin(journal, scan)).toBe(
      "From a loader written in `src/content.config.ts`, which probably doesn't read files."
    )
  })

  it('says when a definition couldn’t be read, rather than guessing a loader', () => {
    const blog = makeCollection({
      name: 'blog',
      kind: 'unknown',
      loaderName: null,
      folderSource: 'convention',
    })
    expect(describeOrigin(blog, scan)).toBe(
      "Its definition in `src/content.config.ts` couldn't be read, perhaps because it's in another file, so its folder is assumed to be the one named after it."
    )
    expect(describeOrigin({ ...blog, folderStatus: 'missing' }, scan)).toBe(
      "Its definition in `src/content.config.ts` couldn't be read, perhaps because it's in another file."
    )
  })

  it('names the content folder for folders found without a config', () => {
    expect(
      describeOrigin(makeCollection({ name: 'posts', kind: 'folder' }), {
        ...scan,
        configPath: null,
        fallback: true,
      })
    ).toBe('A folder in `src/content`.')
  })
})

describe('exampleImagePath', () => {
  it('writes the path from the project root, or relative to the folder', () => {
    expect(
      exampleImagePath('src/content/blog', 'src/assets', 'blog', true)
    ).toBe('/src/assets/blog/photo.jpg')
    expect(
      exampleImagePath('src/content/blog', 'src/assets', 'blog', false)
    ).toBe('../../assets/blog/photo.jpg')
    expect(exampleImagePath('posts', 'posts/images', 'posts', false)).toBe(
      './images/posts/photo.jpg'
    )
  })

  it('puts an image folder relative to the file beside it, not by collection', () => {
    const blog = 'src/content/blog'
    expect(exampleImagePath(blog, './', 'blog', false)).toBe('./photo.jpg')
    expect(exampleImagePath(blog, './', 'blog', true)).toBe(
      '/src/content/blog/photo.jpg'
    )
    expect(exampleImagePath(blog, './images', 'blog', false)).toBe(
      './images/photo.jpg'
    )
    expect(exampleImagePath(blog, '../images', 'blog', false)).toBe(
      '../images/photo.jpg'
    )
  })
})

describe('describeImageFolder', () => {
  it('says where images go', () => {
    expect(describeImageFolder('src/assets', 'blog')).toBe(
      'Images go in `src/assets/blog`.'
    )
    expect(describeImageFolder('./', 'blog')).toBe(
      'Images go beside each file.'
    )
    expect(describeImageFolder('../images', 'blog')).toBe(
      'Images go in `../images`, relative to each file.'
    )
  })
})
