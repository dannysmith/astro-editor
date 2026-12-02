import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditorStore } from '../../store/editorStore'
import { useProjectStore } from '../../store/projectStore'
import { makeCollection, makeFileEntry, makeScan } from '../../test/fixtures'
import { mockCommands, type CommandHandlers } from '../../test/ipc'
import { mockToast, resetToastMocks } from '../../test/mocks/toast'
import { queryClient } from '../query-client'
import { queryKeys } from '../query-keys'
import {
  rememberNewFile,
  renamableStem,
  renameNewFileFromTitle,
  renameFile,
  renameOpenFile,
  renameUnderWay,
} from './rename'

const blog = makeCollection({ name: 'blog' })

type RenameEntry = NonNullable<CommandHandlers['renameEntry']>

const entry = (name: string) => makeFileEntry(`blog/${name}`)

describe('renameOpenFile', () => {
  const renameEntry = vi.fn<RenameEntry>(() => entry('trip-lake').path)

  beforeEach(() => {
    mockCommands({ renameEntry, resolveFileEntry: () => entry('trip-lake') })
    resetToastMocks()
    useProjectStore.setState({ projectPath: '/site' })
    queryClient.setQueryData(queryKeys.collections('/site'), makeScan([blog]))
    useEditorStore.setState({
      currentFile: entry('2026-01-05'),
      isDirty: false,
    })
  })

  it('points saves of the old path at the new one until the store follows', async () => {
    let finishRename = () => {}
    renameEntry.mockImplementation(
      () =>
        new Promise(resolve => {
          finishRename = () => resolve(entry('trip-lake').path)
        })
    )

    const renaming = renameOpenFile('trip-lake')
    const saveTo = renameUnderWay(entry('2026-01-05').path)
    expect(renameUnderWay(entry('other').path)).toBeNull()
    finishRename()

    await expect(saveTo).resolves.toBe(entry('trip-lake').path)
    await renaming
    expect(useEditorStore.getState().currentFile).toEqual(entry('trip-lake'))
    expect(renameUnderWay(entry('2026-01-05').path)).toBeNull()
  })

  it("doesn't rename index files, which Astro names by their folder", async () => {
    useEditorStore.setState({
      currentFile: { ...entry('trip'), path: `${blog.path}/trip/index.md` },
    })

    await renameOpenFile('trip-lake')
    expect(renameEntry).not.toHaveBeenCalled()
    expect(mockToast.info).toHaveBeenCalled()
  })
})

describe('renameNewFileFromTitle', () => {
  const titled = (pattern: string) =>
    makeCollection({
      name: 'blog',
      settings: {
        ...blog.settings,
        fileNamePattern: { value: pattern, source: 'set' },
      },
    })
  const renameEntry = vi.fn<RenameEntry>(() => entry('trip-lake').path)
  const scanDirectory = vi.fn<NonNullable<CommandHandlers['scanDirectory']>>(
    () => ({ subdirectories: [], files: [] })
  )
  const renames = () => renameEntry.mock.calls.length

  const start = (pattern: string, title: string) => {
    queryClient.setQueryData(
      queryKeys.collections('/site'),
      makeScan([titled(pattern)])
    )
    useEditorStore.setState({
      currentFile: entry('2026-01-05'),
      frontmatter: { title },
      isDirty: false,
    })
    rememberNewFile(entry('2026-01-05').path, 'Untitled')
  }

  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/site' })
    mockCommands({
      renameEntry,
      scanDirectory,
      resolveFileEntry: () => entry('trip-lake'),
    })
  })

  it('renames a new file once its title is written, and only once', async () => {
    start('{slug}', 'My Trip to the Lake')
    await renameNewFileFromTitle()
    expect(renames()).toBe(1)

    useEditorStore.setState({
      currentFile: entry('2026-01-05'),
      frontmatter: { title: 'Another title' },
    })
    await renameNewFileFromTitle()
    expect(renames()).toBe(1)
  })

  it('waits while the title is still the placeholder', async () => {
    start('{slug}', 'Untitled')
    await renameNewFileFromTitle()
    expect(renames()).toBe(0)

    useEditorStore.setState({ frontmatter: { title: 'My Trip' } })
    await renameNewFileFromTitle()
    expect(renames()).toBe(1)
  })

  it('forgets the file when its pattern has no title', async () => {
    start('{YYYY-MM-DD}', 'My Trip to the Lake')
    await renameNewFileFromTitle()
    expect(renames()).toBe(0)

    // Even if the pattern changes afterwards
    queryClient.setQueryData(
      queryKeys.collections('/site'),
      makeScan([titled('{slug}')])
    )
    await renameNewFileFromTitle()
    expect(renames()).toBe(0)
  })

  it('keeps a new file’s number, without reading its folder', async () => {
    start('{index:2}-{slug}', 'My Trip to the Lake')
    useEditorStore.setState({ currentFile: entry('03') })
    rememberNewFile(entry('03').path, 'Untitled')

    await renameNewFileFromTitle()
    expect(scanDirectory).not.toHaveBeenCalled()
    expect(renameEntry.mock.calls[0]![2]).toBe('03-my-trip-to-the-lake')
  })

  it('doesn’t rename another file opened while it reads the folder', async () => {
    start('{index:2}-{slug}', 'My Trip to the Lake')
    useEditorStore.setState({ currentFile: entry('trip') })
    rememberNewFile(entry('trip').path, 'Untitled')
    let finishScan = () => {}
    scanDirectory.mockImplementation(
      () =>
        new Promise(resolve => {
          finishScan = () => resolve({ subdirectories: [], files: [] })
        })
    )

    const renaming = renameNewFileFromTitle()
    await vi.waitFor(() => expect(scanDirectory).toHaveBeenCalled())
    useEditorStore.setState({ currentFile: entry('other') })
    finishScan()
    await renaming
    expect(renames()).toBe(0)
  })
})

describe('renamableStem', () => {
  it("is the file's name without its extension, or null for an index file", () => {
    expect(renamableStem(`${blog.path}/2024/post.mdx`)).toBe('post')
    expect(renamableStem(`${blog.path}/trip/index.md`)).toBeNull()
    expect(renamableStem(`${blog.path}/index.md`)).toBeNull()
  })
})

describe('renameFile', () => {
  const from = entry('old-name').path
  const to = entry('new-name').path

  beforeEach(() => {
    mockCommands({ resolveFileEntry: () => entry('new-name') })
    useEditorStore.setState({
      currentFile: entry('old-name'),
      isDirty: true,
      lastSaveTimestamp: 1,
    })
  })

  it('saves the open file first, then points saves at the new path', async () => {
    const order: string[] = []
    useEditorStore.setState({
      autoSaveCallback: () => {
        order.push('save')
        useEditorStore.setState({ isDirty: false, lastSaveTimestamp: 2 })
        return Promise.resolve()
      },
    })
    let finishRename = () => {}
    const renameOnDisk = () => {
      order.push('rename')
      return new Promise<void>(resolve => (finishRename = resolve))
    }

    const renaming = renameFile(from, to, '/site', renameOnDisk)
    await vi.waitFor(() => expect(order).toEqual(['save', 'rename']))
    const saveTo = renameUnderWay(from)
    finishRename()

    await expect(renaming).resolves.toBe(true)
    await expect(saveTo).resolves.toBe(to)
    expect(useEditorStore.getState().currentFile?.path).toBe(to)
    expect(renameUnderWay(from)).toBeNull()
  })

  it("doesn't rename the open file if its save fails", async () => {
    // A failed save leaves the file dirty and its save time unchanged
    useEditorStore.setState({ autoSaveCallback: () => Promise.resolve() })
    const renameOnDisk = vi.fn(() => Promise.resolve())

    await expect(renameFile(from, to, '/site', renameOnDisk)).resolves.toBe(
      false
    )
    expect(renameOnDisk).not.toHaveBeenCalled()
    expect(useEditorStore.getState().currentFile?.path).toBe(from)
  })

  it('renames other files without saving the open one', async () => {
    const save = vi.fn(() => Promise.resolve())
    useEditorStore.setState({ autoSaveCallback: save })
    const renameOnDisk = vi.fn(() => Promise.resolve())

    await renameFile(entry('other').path, to, '/site', renameOnDisk)

    expect(renameOnDisk).toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(useEditorStore.getState().currentFile?.path).toBe(from)
  })
})
