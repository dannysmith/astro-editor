import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EntryRecord } from '@/lib/bindings'
import { useProjectStore } from '@/store/projectStore'
import { mockCommands } from '@/test/ipc'
import {
  entrySaved,
  fetchRecord,
  forgetRecord,
  forgetRecords,
  keepOnceSaved,
  moveRecord,
  readRecord,
  recordsWritten,
  storeRecord,
} from './records'

const record = (doc: string): EntryRecord => ({
  doc,
  changes: [{ from: 2, to: 5, removed: 'cat' }],
  mine: [],
})

/** The records in app data, by project and path, as Rust keeps them */
const kept = new Map<string, EntryRecord>()
const reads = vi.fn()

describe('outside changes records', () => {
  beforeEach(() => {
    kept.clear()
    reads.mockClear()
    useProjectStore.setState({ currentProjectId: 'site', projectPath: '/p' })
    mockCommands({
      readOutsideChanges: (project, path) => {
        reads(path)
        return kept.get(`${project}:${path}`) ?? null
      },
      keepOutsideChanges: (project, path, value) => {
        kept.set(`${project}:${path}`, value)
        return null
      },
      moveOutsideChanges: (project, from, to) => {
        const value = kept.get(`${project}:${from}`)
        kept.delete(`${project}:${from}`)
        if (value) kept.set(`${project}:${to}`, value)
        return null
      },
      forgetOutsideChanges: (project, path) => {
        kept.delete(`${project}:${path}`)
        return null
      },
      forgetAllOutsideChanges: () => {
        kept.clear()
        return null
      },
    })
  })

  it('keeps a record by project and path within it, and reads each once', async () => {
    expect(readRecord('/p/a.md')).toBeUndefined()
    expect(await fetchRecord('/p/a.md')).toBeNull()

    storeRecord('/p/a.md', record('A dog.\n'))
    expect(readRecord('/p/a.md')).toEqual(record('A dog.\n'))
    expect(await fetchRecord('/p/a.md')).toEqual(record('A dog.\n'))
    expect(reads).toHaveBeenCalledTimes(1)
    await vi.waitFor(() =>
      expect(kept.get('site:a.md')).toEqual(record('A dog.\n'))
    )
  })

  it('moves and forgets a record with its entry', async () => {
    storeRecord('/p/b.md', record('B.\n'))
    moveRecord('/p/b.md', '/p/c.md')
    expect(readRecord('/p/b.md')).toBeUndefined()
    expect(await fetchRecord('/p/c.md')).toEqual(record('B.\n'))
    await vi.waitFor(() => expect(kept.has('site:c.md')).toBe(true))
    expect(kept.has('site:b.md')).toBe(false)

    forgetRecord('/p/c.md')
    expect(await fetchRecord('/p/c.md')).toBeNull()
    await vi.waitFor(() => expect(kept.has('site:c.md')).toBe(false))
  })

  it('forgets every record, including one being read', async () => {
    kept.set('site:f.md', record('F.\n'))
    const read = fetchRecord('/p/f.md')
    await forgetRecords()
    expect(await read).toBeNull()
    expect(readRecord('/p/f.md')).toBeUndefined()
    expect(kept.size).toBe(0)
  })

  it('keeps the record of an entry left with unsaved edits once saved, after a rename too', async () => {
    keepOnceSaved('/p/i.md', record('I.\n'))
    moveRecord('/p/i.md', '/p/j.md')
    entrySaved('/p/j.md')
    await vi.waitFor(() =>
      expect(kept.get('site:j.md')).toEqual(record('I.\n'))
    )
  })

  it('forgets the record of an entry left with unsaved edits with the rest', async () => {
    keepOnceSaved('/p/k.md', record('K.\n'))
    await forgetRecords()
    entrySaved('/p/k.md')
    await recordsWritten()
    expect(kept.has('site:k.md')).toBe(false)
  })

  it('keeps nothing for a file outside the open project', async () => {
    storeRecord('/elsewhere/g.md', record('G.\n'))
    expect(await fetchRecord('/elsewhere/h.md')).toBeNull()
    expect(reads).not.toHaveBeenCalled()
  })
})
