import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useFileChangeHandler } from './useFileChangeHandler'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'
import { queryClient } from '../lib/query-client'
import { queryKeys } from '../lib/query-keys'
import { events } from '@/lib/bindings'
import type { FileEntry } from '@/types'

const openFile: FileEntry = {
  id: 'posts/open',
  name: 'open',
  path: '/project/src/content/posts/open.md',
  extension: 'md',
  collection: 'posts',
  last_modified: null,
  frontmatter: null,
  is_entry: true,
}

const directoryKey = queryKeys.directoryContents('/project', 'posts', 'root')
const pickerKey = queryKeys.collectionFiles('/project', 'posts')
const fileContentKey = queryKeys.fileContent('/project', openFile.path)

const fileChanged = (path: string) =>
  events.fileChanged.emit({ path, kind: 'Create(File)' })

/** The query keys invalidated so far, out of the open file's and its collection's */
function invalidated(): ReadonlyArray<readonly unknown[]> {
  return invalidateSpy.mock.calls.flatMap(([filters]) => {
    if (filters?.queryKey) return [filters.queryKey]
    return [directoryKey, pickerKey, fileContentKey].filter(key =>
      filters?.predicate?.({ queryKey: key } as never)
    )
  })
}

const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

describe('useFileChangeHandler', () => {
  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/project' })
    useEditorStore.setState({
      currentFile: openFile,
      isDirty: false,
      lastSaveTimestamp: null,
    })
    renderHook(() => useFileChangeHandler())
  })

  it('refreshes the file list and entry pickers when another file changes', async () => {
    await fileChanged('/project/src/content/posts/new.md')

    expect(invalidated()).toEqual([directoryKey, pickerKey])
  })

  it('re-reads a clean open file just after a save, without refreshing the lists', async () => {
    useEditorStore.setState({ lastSaveTimestamp: Date.now() })

    await fileChanged(openFile.path)

    expect(invalidated()).toEqual([fileContentKey])
  })

  it('re-reads a dirty open file, to merge a change there into its edits', async () => {
    useEditorStore.setState({
      isDirty: true,
      lastSaveTimestamp: Date.now(),
    })

    await fileChanged(openFile.path)

    expect(invalidated()).toEqual([fileContentKey])
  })

  it('refreshes the list and reloads the open file when it changes outside the app', async () => {
    useEditorStore.setState({ lastSaveTimestamp: Date.now() - 10_000 })

    await fileChanged(openFile.path)

    expect(invalidated()).toEqual([directoryKey, pickerKey, fileContentKey])
  })
})
