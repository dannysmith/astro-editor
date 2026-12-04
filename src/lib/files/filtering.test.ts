import { describe, it, expect } from 'vitest'
import { filterFilesByDraft } from './filtering'
import type { FileEntry } from '@/types'
import { makeFileEntry } from '@/test/fixtures'

const mappings = {
  publishedDate: 'publishedDate',
  title: 'title',
  description: 'description',
  draft: 'draft',
}

const entry = (name: string, frontmatter: FileEntry['frontmatter']) =>
  makeFileEntry(`blog/${name}`, { frontmatter })

const names = (files: FileEntry[]) => files.map(f => f.name)

describe('filterFilesByDraft', () => {
  it('keeps every file when not showing drafts only', () => {
    const files = [
      entry('draft', { draft: true }),
      entry('published', { draft: false }),
      entry('none', null),
    ]

    expect(filterFilesByDraft(files, false, mappings)).toEqual(files)
  })

  it('keeps only files whose draft field is true', () => {
    const files = [
      entry('draft', { draft: true }),
      entry('published', { draft: false }),
      entry('unset', {}),
      entry('none', null),
      entry('also-draft', { draft: true }),
    ]

    expect(names(filterFilesByDraft(files, true, mappings))).toEqual([
      'draft',
      'also-draft',
    ])
  })

  it('reads the collection’s draft field', () => {
    const files = [
      entry('a', { draft: true, archived: false }),
      entry('b', { draft: false, archived: true }),
    ]

    const archived = { ...mappings, draft: 'archived' }
    expect(names(filterFilesByDraft(files, true, archived))).toEqual(['b'])
  })

  it('reads draft without mappings', () => {
    const files = [entry('a', { draft: true }), entry('b', { draft: false })]

    expect(names(filterFilesByDraft(files, true, null))).toEqual(['a'])
  })

  it('doesn’t take the text "true" as a draft', () => {
    const files = [
      entry('text', { draft: 'true' }),
      entry('bool', { draft: true }),
    ]

    expect(names(filterFilesByDraft(files, true, mappings))).toEqual(['bool'])
  })
})
