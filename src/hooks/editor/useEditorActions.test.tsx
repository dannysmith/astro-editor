import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEditorActions } from './useEditorActions'
import { useFileContentQuery } from '../queries/useFileContentQuery'
import { renameFile } from '../../lib/files/rename'
import { useEditorStore } from '../../store/editorStore'
import { useProjectStore } from '../../store/projectStore'
import type { FileEntry } from '@/types'
import type { Saved } from '@/lib/bindings'
import { makeFileEntry } from '@/test/fixtures'
import { commandError, mockCommands, type CommandHandlers } from '@/test/ipc'

const fileEntry = (name: string) => makeFileEntry(`blog/${name}`)

function renderActions(queryClient = new QueryClient()) {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return renderHook(() => useEditorActions(), { wrapper }).result.current
}

type Save = NonNullable<CommandHandlers['saveMarkdownContent']>

/** A save that wrote the file, with `frontmatter` as its block and `content` as the body it reads back */
const written = (frontmatter = '', content = ''): Saved => ({
  kind: 'written',
  frontmatter,
  content,
})

/** Answers saves with `save`, and lets a failed save write its recovery data */
function stubSave(save: Save) {
  mockCommands({
    saveMarkdownContent: save,
    saveRecoveryData: () => null,
    saveCrashReport: () => null,
  })
}

/** Makes the save wait until the returned function is called */
function holdSave(outcome: 'resolve' | 'reject') {
  let release = () => {}
  stubSave(
    () =>
      new Promise<Saved>((resolve, reject) => {
        release = () =>
          outcome === 'resolve'
            ? resolve(written())
            : void commandError('disk full').catch(reject)
      })
  )
  return () => release()
}

/** Opens another file the way openFile leaves the store, without saving. */
function switchToSecondFile() {
  useEditorStore.setState(state => ({
    isLoaded: true,
    currentFile: fileEntry('second'),
    openGeneration: state.openGeneration + 1,
    editorContent: 'Second file',
    frontmatter: {},
    isDirty: false,
  }))
}

describe('useEditorActions.saveFile when the file changes mid-save', () => {
  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({
      isLoaded: true,
      currentFile: fileEntry('first'),
      editorContent: 'First file edit',
      frontmatter: { title: 'First' },
      rawFrontmatter: 'title: First',
      imports: '',
      isDirty: true,
      isFrontmatterDirty: false,
      autoSaveTimeoutId: null,
    })
  })

  it("leaves the newly opened file's state alone", async () => {
    const release = holdSave('resolve')
    const { saveFile } = renderActions()

    const saving = saveFile(false)
    switchToSecondFile()
    release()
    await saving

    expect(useEditorStore.getState().currentFile?.id).toBe('blog/second')
    expect(useEditorStore.getState().isDirty).toBe(false)
  })

  it('leaves the file alone when it was reopened during its save', async () => {
    const release = holdSave('resolve')
    const { saveFile } = renderActions()

    const saving = saveFile(false)
    // Away and back: the same path, holding the placeholder until it loads
    useEditorStore.setState(state => ({
      openGeneration: state.openGeneration + 2,
      isLoaded: false,
      editorContent: '',
      frontmatter: {},
      isDirty: false,
    }))
    release()
    await saving

    expect(useEditorStore.getState().isDirty).toBe(false)
  })

  it('keeps recovery data for the file that failed, not the open one', async () => {
    const release = holdSave('reject')
    const saveRecoveryData = vi.fn(() => null)
    mockCommands({ saveRecoveryData })
    const { saveFile } = renderActions()

    const saving = saveFile(false)
    switchToSecondFile()
    release()
    await saving

    expect(saveRecoveryData).toHaveBeenCalledWith(
      expect.objectContaining({
        originalFilePath: fileEntry('first').path,
        editorContent: 'First file edit',
      })
    )
    expect(useEditorStore.getState().isDirty).toBe(false)
  })

  it('leaves a file opened while recovery data is being written', async () => {
    stubSave(() => commandError('disk full'))
    mockCommands({
      saveRecoveryData: () => {
        switchToSecondFile()
        return null
      },
    })
    const { saveFile } = renderActions()

    await saveFile(false)

    expect(useEditorStore.getState().currentFile?.id).toBe('blog/second')
    expect(useEditorStore.getState().isDirty).toBe(false)
  })

  it('restarts the forced-save clock when a save fails', async () => {
    // Long unsaved, so every keystroke would force another failing save
    useEditorStore.setState({ dirtySince: Date.now() - 60_000 })
    const release = holdSave('reject')
    const { saveFile } = renderActions()

    const saving = saveFile(false)
    release()
    await saving

    const { isDirty, dirtySince } = useEditorStore.getState()
    expect(isDirty).toBe(true)
    expect(Date.now() - dirtySince!).toBeLessThan(1000)
  })
})

describe('useEditorActions.saveFile when the same file changes mid-save', () => {
  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({
      isLoaded: true,
      currentFile: fileEntry('first'),
      editorContent: 'Body',
      frontmatter: {},
      rawFrontmatter: '',
      imports: '',
      isDirty: true,
      isFrontmatterDirty: false,
      autoSaveTimeoutId: null,
    })
  })

  it('stays dirty when an import is added during the save', async () => {
    const release = holdSave('resolve')
    const { saveFile } = renderActions()

    const saving = saveFile(false)
    useEditorStore.getState().setImports("import A from './a'")
    release()
    await saving

    // Marked clean, the reload from disk would put back the old imports
    expect(useEditorStore.getState().isDirty).toBe(true)
  })

  it('auto-saves what was typed during the save', async () => {
    const release = holdSave('resolve')
    const { saveFile } = renderActions()
    useEditorStore.setState({ autoSaveCallback: saveFile })

    const saving = saveFile(false)
    useEditorStore.getState().setEditorContent('Body, typed during the save')
    release()
    await saving

    // The edit's own timer was cleared when the save finished
    const timer = useEditorStore.getState().autoSaveTimeoutId
    expect(timer).not.toBeNull()
    clearTimeout(timer!)
  })
})

describe('useEditorActions.saveFile when the body changed on disk', () => {
  const changedOnDisk = (content: string): Saved => ({
    kind: 'changedOnDisk',
    content,
  })
  /** The bodies each save wrote, and the base it was written over */
  const saves = vi.fn<Save>()
  const bodies = () =>
    saves.mock.calls.map(([, , , content, diskContent]) => [
      content,
      diskContent,
    ])

  beforeEach(() => {
    saves.mockReset()
    stubSave(saves)
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({
      isLoaded: true,
      currentFile: fileEntry('first'),
      editorContent: 'One.\nMine.\n',
      diskContent: 'One.\n',
      frontmatter: {},
      rawFrontmatter: '',
      imports: '',
      isDirty: true,
      isFrontmatterDirty: false,
      autoSaveTimeoutId: null,
    })
  })

  it('merges the change into the open file and writes the merge', async () => {
    saves
      .mockReturnValueOnce(changedOnDisk('Zero.\n'))
      .mockReturnValueOnce(written('', 'Zero.\nMine.\n'))

    await renderActions().saveFile(false)

    expect(bodies()).toEqual([
      ['One.\nMine.\n', 'One.\n'],
      ['Zero.\nMine.\n', 'Zero.\n'],
    ])
    expect(useEditorStore.getState()).toMatchObject({
      editorContent: 'Zero.\nMine.\n',
      diskContent: 'Zero.\nMine.\n',
      isDirty: false,
    })
  })

  it('merges the change into a file left during its save, leaving the open one alone', async () => {
    saves
      .mockImplementationOnce(() => {
        switchToSecondFile()
        return changedOnDisk('Zero.\n')
      })
      .mockReturnValueOnce(written())

    await renderActions().saveFile(false)

    expect(bodies()[1]).toEqual(['Zero.\nMine.\n', 'Zero.\n'])
    expect(useEditorStore.getState().editorContent).toBe('Second file')
  })

  it('writes over an earlier save still under way when the file is left, as its base', async () => {
    // A file whose save writes only over the body it was given as the base
    let disk = 'One.\n'
    let release = () => {}
    saves.mockImplementation((_path, _fm, _raw, content, diskContent) => {
      const write = (): Saved => {
        if (diskContent !== disk) return changedOnDisk(disk)
        disk = content
        return written('', content)
      }
      if (saves.mock.calls.length > 1) return write()
      return new Promise(resolve => (release = () => resolve(write())))
    })
    useEditorStore.setState({ editorContent: 'One. Two.\n' })
    const { saveFile } = renderActions()

    const first = saveFile(false)
    // The writer deletes what the first save is writing, and types more
    useEditorStore.setState({ editorContent: 'One. Three.\n' })
    const second = saveFile(false)
    switchToSecondFile()
    release()
    await Promise.all([first, second])

    expect(disk).toBe('One. Three.\n')
  })

  it('keeps both a change on disk and what was typed after the save found it, when the file is left', async () => {
    // A file changed on disk since the editor read it
    let disk = 'Zero.\n'
    let release = () => {}
    saves.mockImplementation((_path, _fm, _raw, content, diskContent) => {
      const write = (): Saved => {
        if (diskContent !== disk) return changedOnDisk(disk)
        disk = content
        return written('', content)
      }
      if (saves.mock.calls.length > 1) return write()
      return new Promise(resolve => (release = () => resolve(write())))
    })
    const { saveFile } = renderActions()

    const first = saveFile(false)
    // A paragraph added, then another file opened, which saves this one
    useEditorStore.setState({ editorContent: 'One.\nMine.\nMore.\n' })
    const second = saveFile(false)
    switchToSecondFile()
    release()
    await Promise.all([first, second])

    expect(disk).toBe('Zero.\nMine.\nMore.\n')
  })

  it('takes the body as it reads back as the base', async () => {
    saves.mockReturnValue(written('', 'Moved into the imports.\n'))

    await renderActions().saveFile(false)

    expect(useEditorStore.getState().diskContent).toBe(
      'Moved into the imports.\n'
    )
  })

  it('keeps the merge as recovery data when a left file’s save fails after merging', async () => {
    const saveRecoveryData = vi.fn(() => null)
    mockCommands({ saveRecoveryData })
    saves
      .mockImplementationOnce(() => {
        switchToSecondFile()
        return changedOnDisk('Zero.\n')
      })
      .mockImplementationOnce(() => commandError('disk full'))

    await renderActions().saveFile(false)

    expect(saveRecoveryData).toHaveBeenCalledWith(
      expect.objectContaining({ editorContent: 'Zero.\nMine.\n' })
    )
  })

  it('gives up, keeping the file dirty, when the body keeps changing', async () => {
    let n = 0
    saves.mockImplementation(() => changedOnDisk(`Change ${++n}.\n`))

    await renderActions().saveFile(false)

    expect(saves).toHaveBeenCalledTimes(3)
    expect(useEditorStore.getState().isDirty).toBe(true)
  })
})

describe('useEditorActions.saveFile with edited frontmatter', () => {
  // The file as first loaded, and as our earlier save rewrote it
  const original = 'title: "Hello"\npubDate: 2024-06-15T14:30:00Z'
  const rewritten = 'title: Hello!\npubDate: 2024-06-15T14:30:00Z\n'
  const loaded = { title: 'Hello', pubDate: '2024-06-15T14:30:00Z' }

  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({
      isLoaded: true,
      currentFile: fileEntry('first'),
      editorContent: 'Body',
      rawFrontmatter: rewritten,
      frontmatterBaseline: { values: loaded, raw: original },
      imports: '',
      isDirty: true,
      isFrontmatterDirty: true,
      autoSaveTimeoutId: null,
    })
  })

  async function save() {
    const saveMarkdownContent = vi.fn<Save>(() => written())
    stubSave(saveMarkdownContent)
    await renderActions().saveFile(false)
    const [, frontmatter, rawFrontmatter] = saveMarkdownContent.mock.calls[0]!
    return { frontmatter, rawFrontmatter }
  }

  it('writes the original text when the values are back to what was loaded', async () => {
    useEditorStore.setState({ frontmatter: { ...loaded } })

    const args = await save()

    expect(args.frontmatter).toBeNull()
    expect(args.rawFrontmatter).toBe(original)
  })

  it('writes the values when they differ from what was loaded', async () => {
    const edited = { ...loaded, title: 'Hello!' }
    useEditorStore.setState({ frontmatter: edited })

    const args = await save()

    // Spliced into the text as it was loaded, not as an earlier save wrote it
    expect(args.frontmatter).toEqual(edited)
    expect(args.rawFrontmatter).toBe(original)
  })
})

describe('useEditorActions.saveFile and the sidebar listing', () => {
  const listingKey = ['project', '/site', 'blog', 'directory', 'root']
  const listed = { ...fileEntry('first'), last_modified: 1 }
  const other = { ...fileEntry('other'), last_modified: 1 }

  beforeEach(() => {
    stubSave(() => written())
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({
      isLoaded: true,
      currentFile: fileEntry('first'),
      editorContent: 'Body',
      frontmatter: {},
      rawFrontmatter: '',
      frontmatterBaseline: null,
      imports: '',
      isDirty: true,
      autoSaveTimeoutId: null,
    })
  })

  function saveWithListing(isFrontmatterDirty: boolean) {
    useEditorStore.setState({ isFrontmatterDirty })
    const queryClient = new QueryClient()
    queryClient.setQueryData(listingKey, {
      subdirectories: [],
      files: [listed, other],
    })
    return { queryClient, saving: renderActions(queryClient).saveFile(false) }
  }

  it("updates the saved file's modified time in place after a body edit", async () => {
    const { queryClient, saving } = saveWithListing(false)
    await saving

    const files = queryClient.getQueryData<{ files: FileEntry[] }>(
      listingKey
    )!.files
    expect(files[0]!.last_modified).toBeGreaterThan(1)
    expect(files[1]).toBe(other)
    expect(queryClient.getQueryState(listingKey)?.isInvalidated).toBe(false)
  })

  it('leaves a listing waiting to be re-read for its re-read', async () => {
    const { queryClient, saving } = saveWithListing(false)
    await queryClient.invalidateQueries({ queryKey: listingKey })
    await saving

    const state = queryClient.getQueryState<{ files: FileEntry[] }>(listingKey)
    expect(state?.isInvalidated).toBe(true)
    expect(state?.data?.files[0]!.last_modified).toBe(1)
  })

  it('leaves listings without the saved file alone', async () => {
    const { queryClient, saving } = saveWithListing(false)
    const otherFolder = ['project', '/site', 'blog', 'directory', '2024']
    const otherListing = { subdirectories: [], files: [other] }
    queryClient.setQueryData(otherFolder, otherListing)
    const updatedAt = queryClient.getQueryState(otherFolder)!.dataUpdatedAt
    await new Promise(resolve => setTimeout(resolve, 5))
    await saving

    expect(queryClient.getQueryData(otherFolder)).toBe(otherListing)
    expect(queryClient.getQueryState(otherFolder)!.dataUpdatedAt).toBe(
      updatedAt
    )
  })

  it('reads the folder again after a frontmatter edit', async () => {
    const { queryClient, saving } = saveWithListing(true)
    await saving

    expect(queryClient.getQueryState(listingKey)?.isInvalidated).toBe(true)
  })
})

describe('useEditorActions.saveFile during a rename', () => {
  it('writes saves in the order they were asked for, the one waiting for the rename first', async () => {
    const from = fileEntry('first')
    const to = {
      ...fileEntry('renamed'),
      path: '/site/src/content/blog/renamed.md',
    }
    const frontmatters: unknown[] = []
    let resolveEntry = () => {}
    stubSave((_path, frontmatter) => {
      frontmatters.push(frontmatter)
      return written('', 'Body')
    })
    mockCommands({
      // Holds the rename after the store has followed it
      resolveFileEntry: () =>
        new Promise(resolve => (resolveEntry = () => resolve(to))),
    })
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({
      isLoaded: true,
      currentFile: from,
      editorContent: 'Body',
      diskContent: 'Body',
      frontmatter: { title: 'A' },
      rawFrontmatter: '',
      imports: '',
      isDirty: false,
      isFrontmatterDirty: true,
      autoSaveTimeoutId: null,
    })
    const { saveFile } = renderActions()

    const renaming = renameFile(from.path, to.path, '/site', async () => {})
    // Asked for while the rename is under way, so it waits for it
    const first = saveFile(false)
    await vi.waitFor(() =>
      expect(useEditorStore.getState().currentFile?.path).toBe(to.path)
    )
    // The title changed under the new name, and saved
    useEditorStore.setState({ frontmatter: { title: 'B' } })
    const second = saveFile(false)
    resolveEntry()
    await Promise.all([first, second, renaming])

    expect(frontmatters).toEqual([{ title: 'A' }, { title: 'B' }])
  })
})

describe('useEditorActions.saveFile when saves overlap', () => {
  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({
      isLoaded: true,
      currentFile: fileEntry('first'),
      editorContent: 'Older',
      frontmatter: {},
      rawFrontmatter: '',
      imports: '',
      isDirty: true,
      isFrontmatterDirty: false,
      autoSaveTimeoutId: null,
    })
  })

  it('writes them in the order they were asked for', async () => {
    const wrote: string[] = []
    let finishFirst = () => {}
    stubSave((_path, _frontmatter, _raw, content) => {
      wrote.push(content)
      if (wrote.length > 1) return written()
      return new Promise(resolve => (finishFirst = () => resolve(written())))
    })
    const { saveFile } = renderActions()

    const first = saveFile(false)
    await vi.waitFor(() => expect(wrote).toEqual(['Older']))
    useEditorStore.setState({ editorContent: 'Newer' })
    const second = saveFile(false)
    await new Promise(resolve => setTimeout(resolve, 0))
    // The newer write waits for the older one to land
    expect(wrote).toEqual(['Older'])

    finishFirst()
    await Promise.all([first, second])
    expect(wrote).toEqual(['Older', 'Newer'])
    expect(useEditorStore.getState().isDirty).toBe(false)
  })

  it('reads the file only after a save under way has landed', async () => {
    const release = holdSave('resolve')
    const parseMarkdownContent = vi.fn(() => ({
      frontmatter: {},
      content: 'Body',
      raw_frontmatter: '',
      imports: '',
      frontmatter_error: null,
    }))
    mockCommands({ parseMarkdownContent })
    const queryClient = new QueryClient()
    const { saveFile } = renderActions(queryClient)
    const reads = () => parseMarkdownContent.mock.calls

    const saving = saveFile(false)
    renderHook(() => useFileContentQuery('/site', fileEntry('first').path), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(reads()).toHaveLength(0)

    release()
    await saving
    await vi.waitFor(() => expect(reads()).toHaveLength(1))
  })
})

describe('useEditorActions.saveFile and what it may write', () => {
  const saveMarkdownContent = vi.fn<Save>(() => written())

  beforeEach(() => {
    stubSave(saveMarkdownContent)
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({
      currentFile: fileEntry('first'),
      editorContent: 'Body',
      frontmatter: {},
      rawFrontmatter: '',
      frontmatterBaseline: null,
      imports: '',
      isLoaded: true,
      frontmatterError: null,
      isDirty: true,
      isFrontmatterDirty: false,
      autoSaveTimeoutId: null,
    })
  })

  it('writes nothing before the file has loaded', async () => {
    useEditorStore.setState({ isLoaded: false })

    await renderActions().saveFile(false)

    expect(saveMarkdownContent).not.toHaveBeenCalled()
  })

  it("writes the file's MDX imports with its body", async () => {
    const imports =
      "import { Aside } from 'astro:components'\nimport {\n  Foo,\n  Bar\n} from './utils'"
    useEditorStore.setState({ imports })

    await renderActions().saveFile(false)

    expect(saveMarkdownContent.mock.calls[0]![5]).toBe(imports)
  })

  it('keeps the frontmatter the save wrote as what is on disk', async () => {
    const block = '---\ntitle: B\n---'
    saveMarkdownContent.mockReturnValue(written(block))
    useEditorStore.setState({
      rawFrontmatter: '---\ntitle: A\n---',
      frontmatterBaseline: {
        values: { title: 'A' },
        raw: '---\ntitle: A\n---',
      },
      frontmatter: { title: 'B' },
      isFrontmatterDirty: true,
    })

    await renderActions().saveFile(false)

    expect(useEditorStore.getState().rawFrontmatter).toBe(block)
  })
})
