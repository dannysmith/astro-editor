import { describe, it, expect, beforeEach, onTestFinished, vi } from 'vitest'
import { QueryObserver } from '@tanstack/react-query'
import { useEditorStore } from '../editorStore'
import { useProjectStore } from '../projectStore'
import { queryClient } from '../../lib/query-client'
import { queryKeys } from '../../lib/query-keys'
import type { ProjectScan } from '@/lib/bindings'
import { commandError, mockCommands } from '../../test/ipc'
import { makeCollection, makeFileEntry, makeScan } from '../../test/fixtures'

const file = makeFileEntry('blog/post')

const settings = {
  project: {},
  collections: { blog: { folder: 'src/posts' } },
}

/** The project at `/site` open, with this scan cached and the next one to come */
function openSite(cached: ProjectScan, next: ProjectScan) {
  const scanProject = vi.fn(() => next)
  mockCommands({
    saveProjectSettings: () => null,
    scanProject,
    startWatchingProject: () => null,
    stopWatchingProject: () => null,
  })
  queryClient.setQueryData(queryKeys.collections('/site'), cached)
  useProjectStore.setState({
    projectPath: '/site',
    currentProjectId: 'site-1234',
    projectSettings: { project: {}, collections: {} },
  })
  return { scanProject }
}

describe('changing the open file’s collection folder', () => {
  beforeEach(() => {
    openSite(
      makeScan([makeCollection({ name: 'blog' })]),
      makeScan([makeCollection({ name: 'blog', path: '/site/src/posts' })])
    )
    useEditorStore.setState({
      currentFile: file,
      editorContent: 'unsaved words',
      isDirty: true,
    })
  })

  it('saves and closes the file', async () => {
    useEditorStore.getState().setAutoSaveCallback(() => {
      useEditorStore.setState({ isDirty: false })
      return Promise.resolve()
    })

    await useProjectStore.getState().updateProjectSettings(settings)

    expect(useEditorStore.getState().currentFile).toBeNull()
  })

  it('keeps the file open with its edits if the save fails', async () => {
    // A failed save leaves the file dirty rather than throwing
    useEditorStore.getState().setAutoSaveCallback(() => Promise.resolve())

    await useProjectStore.getState().updateProjectSettings(settings)

    expect(useEditorStore.getState().currentFile).toEqual(file)
    expect(useEditorStore.getState().editorContent).toBe('unsaved words')
  })
})

describe('moving a collection folder', () => {
  it('restarts the watcher without waiting for a failing listing to retry', async () => {
    openSite(
      makeScan([makeCollection({ name: 'blog' })]),
      makeScan([makeCollection({ name: 'blog', path: '/site/src/posts' })])
    )
    const startWatchingProject = vi.fn(() => null)
    mockCommands({ startWatchingProject })
    // A listing on screen whose refetch keeps failing, retrying for a minute
    const listing = new QueryObserver(queryClient, {
      queryKey: queryKeys.collectionFiles('/site', 'blog'),
      queryFn: () => Promise.reject(new Error('unreadable')),
      retry: 3,
      retryDelay: 60_000,
    })
    const unsubscribe = listing.subscribe(() => {})
    onTestFinished(unsubscribe)

    const update = useProjectStore.getState().updateProjectSettings(settings)

    await vi.waitFor(() => expect(startWatchingProject).toHaveBeenCalled())
    await queryClient.cancelQueries()
    await update
  })
})

describe('a settings change while another is saving', () => {
  const scan = makeScan([makeCollection({ name: 'blog' })])

  it('builds on it, since the store has it before it’s saved', async () => {
    openSite(scan, scan)

    const saving = useProjectStore.getState().updateProjectSettings(settings)
    expect(useProjectStore.getState().projectSettings).toEqual(settings)
    await saving
  })

  it('keeps a newer change when an earlier save fails', async () => {
    openSite(scan, scan)
    let failFirst = () => {}
    mockCommands({
      saveProjectSettings: vi
        .fn<() => Promise<null>>()
        .mockReturnValueOnce(
          new Promise(resolve => {
            failFirst = () => resolve(commandError('disk full'))
          })
        )
        .mockResolvedValue(null),
    })

    const first = useProjectStore.getState().updateProjectSettings(settings)
    const newer = { project: {}, collections: { blog: { folder: 'src/b' } } }
    const second = useProjectStore.getState().updateProjectSettings(newer)
    failFirst()
    await Promise.all([first, second])

    expect(useProjectStore.getState().projectSettings).toEqual(newer)
  })

  it('stops if the project changed before the save finished', async () => {
    const { scanProject } = openSite(scan, scan)

    const saving = useProjectStore.getState().updateProjectSettings(settings)
    useProjectStore.setState({ projectPath: '/other' })
    await saving

    expect(scanProject).not.toHaveBeenCalled()
  })
})
