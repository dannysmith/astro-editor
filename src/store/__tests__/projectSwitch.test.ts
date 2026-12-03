import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useEditorStore } from '../editorStore'
import { useProjectStore } from '../projectStore'
import type { FileEntry, OpenedProject } from '@/lib/bindings'
import { mockCommands } from '../../test/ipc'
import { makeFileEntry, makeScan } from '../../test/fixtures'
import { toast } from '../../lib/toast'

const file = makeFileEntry('blog/post', {
  path: '/sites/blog/src/content/blog/post.md',
})

/** What `open_project` returns for the project at `path` */
const opened = (path = '/sites/docs', lastEntry: string | null = null) =>
  ({
    project: {
      id: path,
      name: path.split('/').at(-1) ?? '',
      path,
      lastOpened: '2026-11-05T12:00:00.000Z',
      created: '2026-11-05T12:00:00.000Z',
      lastEntry,
    },
    settings: { project: {}, collections: {} },
    newSettings: false,
  }) satisfies OpenedProject

/**
 * Lets the open under way reach its next await. One macrotask is enough while
 * `setProject` has no timers between the step a test waits for and the one it
 * checks didn't happen
 */
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

/** Every command opening a project reaches, answered as for an empty project */
function stubProjectCommands() {
  const stubs = {
    openProject: vi.fn<
      (path: string) => OpenedProject | Promise<OpenedProject>
    >(path => opened(path)),
    resolveFileEntry: vi.fn<
      (filePath: string, projectPath: string) => Promise<FileEntry | null>
    >(() => Promise.resolve(null)),
    scanProject: () => makeScan([]),
    setLastEntry: () => null,
    startWatchingProject: vi.fn(() => null),
    stopWatchingProject: () => null,
  }
  mockCommands(stubs)
  return stubs
}

describe('switching projects with unsaved edits', () => {
  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/sites/blog' })
    useEditorStore.setState({
      currentFile: file,
      editorContent: 'unsaved words',
      isDirty: true,
    })
  })

  it('saves the open file before switching', async () => {
    stubProjectCommands()
    const save = vi.fn(() => {
      useEditorStore.setState({ isDirty: false })
      return Promise.resolve()
    })
    useEditorStore.getState().setAutoSaveCallback(save)

    useProjectStore.getState().setProject('/sites/docs')

    await vi.waitFor(() =>
      expect(useProjectStore.getState().projectPath).toBe('/sites/docs')
    )
    expect(save).toHaveBeenCalledWith(false)
    expect(useEditorStore.getState().currentFile).toBeNull()
  })

  it("stays put if the save fails, keeping the file's edits", async () => {
    const { openProject } = stubProjectCommands()
    // A failed save writes recovery data and leaves the file dirty
    const save = vi.fn(() => Promise.resolve())
    useEditorStore.getState().setAutoSaveCallback(save)

    useProjectStore.getState().setProject('/sites/docs')

    await vi.waitFor(() => expect(save).toHaveBeenCalled())
    await settle()
    expect(openProject).not.toHaveBeenCalled()
    expect(useProjectStore.getState().projectPath).toBe('/sites/blog')
    expect(useEditorStore.getState().editorContent).toBe('unsaved words')
  })

  it('switches anyway if the writer chooses to, after a failed save', async () => {
    stubProjectCommands()
    useEditorStore
      .getState()
      .setAutoSaveCallback(vi.fn(() => Promise.resolve()))
    const error = vi.spyOn(toast, 'error')

    useProjectStore.getState().setProject('/sites/docs')
    await vi.waitFor(() => expect(error).toHaveBeenCalled())
    const options = error.mock.calls.at(-1)?.[1] as {
      action: { onClick: () => void }
    }
    options.action.onClick()

    await vi.waitFor(() =>
      expect(useProjectStore.getState().projectPath).toBe('/sites/docs')
    )
    expect(useEditorStore.getState().currentFile).toBeNull()
  })
})

describe('opening two projects at once', () => {
  it('leaves the project to the later open, with one watcher', async () => {
    const { openProject, startWatchingProject } = stubProjectCommands()
    // The first open answers last
    let answerFirst = () => {}
    openProject.mockReturnValueOnce(
      new Promise(
        resolve => (answerFirst = () => resolve(opened('/sites/first')))
      )
    )

    useProjectStore.getState().setProject('/sites/first')
    useProjectStore.getState().setProject('/sites/second')
    await vi.waitFor(() =>
      expect(useProjectStore.getState().projectPath).toBe('/sites/second')
    )
    answerFirst()
    await settle()

    expect(useProjectStore.getState().projectPath).toBe('/sites/second')
    expect(startWatchingProject).toHaveBeenCalledTimes(1)
  })
})

describe('reopening the last entry', () => {
  const docsPost: FileEntry = {
    ...file,
    id: 'docs/intro',
    path: '/sites/docs/src/content/docs/intro.md',
    collection: 'docs',
  }

  /** Opening `/sites/docs`, whose last entry was `lastEntry` */
  function leftAt(lastEntry: string) {
    const stubs = stubProjectCommands()
    stubs.openProject.mockReturnValue(opened('/sites/docs', lastEntry))
    return stubs
  }

  it('opens the entry that was open when the project was left', async () => {
    const { resolveFileEntry } = leftAt('src/content/docs/intro.md')
    resolveFileEntry.mockResolvedValue(docsPost)

    useProjectStore.getState().setProject('/sites/docs')

    await vi.waitFor(() =>
      expect(useEditorStore.getState().currentFile).toEqual(docsPost)
    )
    expect(resolveFileEntry).toHaveBeenCalledWith(
      '/sites/docs/src/content/docs/intro.md',
      '/sites/docs'
    )
  })

  it('opens nothing when the entry is gone or no longer an entry', async () => {
    const { resolveFileEntry } = leftAt('src/content/docs/deleted.md')

    useProjectStore.getState().setProject('/sites/docs')

    await vi.waitFor(() => expect(resolveFileEntry).toHaveBeenCalled())
    await settle()
    expect(useEditorStore.getState().currentFile).toBeNull()
  })

  it('leaves a file opened meanwhile, like a deep link’s, open', async () => {
    const { resolveFileEntry } = leftAt('src/content/docs/intro.md')
    let resolve = () => {}
    resolveFileEntry.mockReturnValue(
      new Promise(r => (resolve = () => r(docsPost)))
    )

    useProjectStore.getState().setProject('/sites/docs')
    await vi.waitFor(() => expect(resolveFileEntry).toHaveBeenCalled())
    const linked = { ...docsPost, id: 'docs/linked', path: '/sites/docs/l.md' }
    useEditorStore.getState().openFile(linked)
    resolve()
    await settle()

    expect(useEditorStore.getState().currentFile).toEqual(linked)
  })

  it("doesn't reopen for an open that a later one overtook", async () => {
    const { openProject, resolveFileEntry } = stubProjectCommands()
    let resolveFirst = () => {}
    resolveFileEntry.mockReturnValueOnce(
      new Promise(r => (resolveFirst = () => r(docsPost)))
    )
    openProject.mockReturnValueOnce(
      opened('/sites/docs', 'src/content/docs/intro.md')
    )

    useProjectStore.getState().setProject('/sites/docs')
    await vi.waitFor(() => expect(resolveFileEntry).toHaveBeenCalled())
    useProjectStore.getState().setProject('/sites/second')
    await vi.waitFor(() =>
      expect(useProjectStore.getState().projectPath).toBe('/sites/second')
    )
    resolveFirst()
    await settle()

    expect(useEditorStore.getState().currentFile).toBeNull()
  })
})
