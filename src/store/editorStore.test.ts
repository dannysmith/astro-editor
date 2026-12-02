import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shownFilePath, shownFrontmatter, useEditorStore } from './editorStore'
import { makeFileEntry } from '@/test/fixtures'
import { queryClient } from '../lib/query-client'
import { queryKeys } from '../lib/query-keys'
import { useProjectStore } from './projectStore'

const fileEntry = (name: string) => makeFileEntry(`blog/${name}`)

describe('editorStore.openFile', () => {
  beforeEach(() => {
    useEditorStore.setState({
      currentFile: fileEntry('first'),
      editorContent: 'Unsaved edit',
      frontmatter: { title: 'First' },
      isDirty: true,
      autoSaveTimeoutId: null,
      autoSaveCallback: null,
    })
  })

  it('saves unsaved edits to the outgoing file before switching', () => {
    let seen: { id?: string; content: string } | null = null
    const save = vi.fn(() => {
      const state = useEditorStore.getState()
      seen = { id: state.currentFile?.id, content: state.editorContent }
      return Promise.resolve()
    })
    useEditorStore.setState({ autoSaveCallback: save })

    useEditorStore.getState().openFile(fileEntry('second'))

    expect(save).toHaveBeenCalledWith(false)
    expect(seen).toEqual({ id: 'blog/first', content: 'Unsaved edit' })
    expect(useEditorStore.getState().currentFile?.id).toBe('blog/second')
  })

  it("doesn't save when there are no unsaved edits", () => {
    const save = vi.fn(() => Promise.resolve())
    useEditorStore.setState({ autoSaveCallback: save, isDirty: false })

    useEditorStore.getState().openFile(fileEntry('second'))

    expect(save).not.toHaveBeenCalled()
  })

  it('keeps unsaved edits when the open file is opened again', () => {
    const save = vi.fn(() => Promise.resolve())
    useEditorStore.setState({ autoSaveCallback: save })

    useEditorStore.getState().openFile(fileEntry('first'))

    expect(save).not.toHaveBeenCalled()
    expect(useEditorStore.getState().editorContent).toBe('Unsaved edit')
    expect(useEditorStore.getState().isDirty).toBe(true)
  })

  it("drops the outgoing file's frontmatter baseline", () => {
    useEditorStore.setState({
      isDirty: false,
      frontmatterBaseline: { values: { title: 'First' }, raw: 'title: First' },
    })

    useEditorStore.getState().openFile(fileEntry('second'))

    expect(useEditorStore.getState().frontmatterBaseline).toBeNull()
  })

  it("shows the outgoing file's frontmatter while the next one loads, without holding it as data", () => {
    useEditorStore.setState({ isDirty: false, isLoaded: true })

    useEditorStore.getState().openFile(fileEntry('second'))

    const state = useEditorStore.getState()
    expect(state.frontmatter).toEqual({})
    expect(shownFrontmatter(state)).toEqual({ title: 'First' })
    expect(shownFilePath(state)).toBe(fileEntry('first').path)
  })

  it('keeps showing the same values through a quick second switch', () => {
    useEditorStore.setState({ isDirty: false, isLoaded: true })

    useEditorStore.getState().openFile(fileEntry('second'))
    useEditorStore.getState().openFile(fileEntry('third'))

    expect(shownFrontmatter(useEditorStore.getState())).toEqual({
      title: 'First',
    })
  })

  it('opens a file differing only by its extension as another file', () => {
    const mdx = {
      ...fileEntry('first'),
      path: '/site/src/content/blog/first.mdx',
    }

    useEditorStore.getState().openFile({ ...mdx, extension: 'mdx' })

    expect(useEditorStore.getState()).toMatchObject({
      currentFile: { path: mdx.path },
      editorContent: '',
      isLoaded: false,
    })
  })

  it("doesn't show one collection's values under another's fields", () => {
    useEditorStore.setState({ isDirty: false, isLoaded: true })

    useEditorStore
      .getState()
      .openFile({ ...fileEntry('second'), collection: 'notes' })

    const state = useEditorStore.getState()
    expect(state.heldFrontmatter).toBeNull()
    expect(shownFrontmatter(state)).toEqual({})
  })
})

describe('reading files from disk', () => {
  const key = (id: string) => queryKeys.fileContent('/site', fileEntry(id).path)
  const stale = { content: 'An earlier file at this path' }

  beforeEach(() => {
    queryClient.clear()
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({
      currentFile: fileEntry('first'),
      isDirty: false,
      autoSaveCallback: null,
    })
  })

  it('never opens a file with content cached from its path', () => {
    queryClient.setQueryData(key('second'), stale)

    useEditorStore.getState().openFile(fileEntry('second'))
    expect(queryClient.getQueryData(key('second'))).toBeUndefined()
  })

  it('never follows a rename onto content cached from the new path', () => {
    queryClient.setQueryData(key('second'), stale)

    // The path changes first, keeping the id
    const renamed = fileEntry('second')
    const { updateCurrentFileAfterRename } = useEditorStore.getState()
    updateCurrentFileAfterRename({ ...fileEntry('first'), path: renamed.path })
    expect(queryClient.getQueryData(key('second'))).toBeUndefined()

    // The id follows at the same path, keeping what's been read since
    queryClient.setQueryData(key('second'), { content: 'This file' })
    updateCurrentFileAfterRename(renamed)
    expect(queryClient.getQueryData(key('second'))).toEqual({
      content: 'This file',
    })
  })
})

describe('editorStore.scheduleAutoSave', () => {
  it('forces one save, not one per keystroke, while it runs', () => {
    const save = vi.fn(() => new Promise<void>(() => {}))
    useEditorStore.setState({
      currentFile: fileEntry('first'),
      isDirty: true,
      dirtySince: Date.now() - 60_000,
      autoSaveTimeoutId: null,
      autoSaveCallback: save,
    })

    useEditorStore.getState().scheduleAutoSave()
    useEditorStore.getState().scheduleAutoSave()

    expect(save).toHaveBeenCalledTimes(1)
    const { autoSaveTimeoutId } = useEditorStore.getState()
    if (autoSaveTimeoutId) clearTimeout(autoSaveTimeoutId)
    useEditorStore.setState({ autoSaveTimeoutId: null, autoSaveCallback: null })
  })

  // Typing without a pause still saves once the first unsaved edit is 10s old
  it.each([
    {
      case: 'an edit to a clean file',
      isDirty: false,
      dirtyFor: null,
      saves: false,
    },
    { case: 'unsaved for 3s', isDirty: true, dirtyFor: 3_000, saves: false },
    { case: 'unsaved for 11s', isDirty: true, dirtyFor: 11_000, saves: true },
  ])(
    'saves at once after an edit when $case: $saves',
    ({ isDirty, dirtyFor, saves }) => {
      const save = vi.fn(() => Promise.resolve())
      useEditorStore.setState({
        isLoaded: true,
        currentFile: fileEntry('first'),
        isDirty,
        dirtySince: dirtyFor === null ? null : Date.now() - dirtyFor,
        lastSaveTimestamp: Date.now() - 60_000,
        autoSaveTimeoutId: null,
        autoSaveCallback: save,
      })

      useEditorStore.getState().setEditorContent('Typed')

      expect(save).toHaveBeenCalledTimes(saves ? 1 : 0)
      clearTimeout(useEditorStore.getState().autoSaveTimeoutId ?? undefined)
    }
  )
})

describe('editorStore.updateFrontmatterField', () => {
  const frontmatter = {
    title: 'Title',
    tags: ['a'],
    author: { name: 'Ann', email: 'ann@example.com' },
  }

  // Clearing a field removes its key rather than writing an empty value
  it.each([
    { key: 'title', value: 'New', expected: { ...frontmatter, title: 'New' } },
    {
      key: 'title',
      value: '',
      expected: { tags: ['a'], author: frontmatter.author },
    },
    {
      key: 'tags',
      value: [],
      expected: { title: 'Title', author: frontmatter.author },
    },
    {
      key: 'author.name',
      value: 'Bo',
      expected: {
        ...frontmatter,
        author: { name: 'Bo', email: 'ann@example.com' },
      },
    },
  ])('sets $key to $value', ({ key, value, expected }) => {
    useEditorStore.setState({ isLoaded: true, frontmatter })

    useEditorStore.getState().updateFrontmatterField(key, value)

    const state = useEditorStore.getState()
    expect(state.frontmatter).toEqual(expected)
    expect(state.isFrontmatterDirty).toBe(true)
    clearTimeout(useEditorStore.getState().autoSaveTimeoutId ?? undefined)
  })
})

describe('editorStore.closeFile', () => {
  beforeEach(() => {
    useEditorStore.setState({
      currentFile: fileEntry('first'),
      editorContent: 'Unsaved edit',
      isDirty: true,
      autoSaveTimeoutId: null,
    })
  })

  it('saves unsaved edits, then closes', async () => {
    const save = vi.fn(() => {
      useEditorStore.setState({ isDirty: false })
      return Promise.resolve()
    })
    useEditorStore.setState({ autoSaveCallback: save })

    await useEditorStore.getState().closeFile()

    expect(save).toHaveBeenCalledWith(false)
    expect(useEditorStore.getState().currentFile).toBeNull()
  })

  it('stays open with its edits when the save fails', async () => {
    // A failed save keeps the file dirty
    useEditorStore.setState({
      autoSaveCallback: vi.fn(() => Promise.resolve()),
    })

    await useEditorStore.getState().closeFile()

    expect(useEditorStore.getState().currentFile?.id).toBe('blog/first')
    expect(useEditorStore.getState().editorContent).toBe('Unsaved edit')
  })

  it('leaves a file opened during the save open', async () => {
    const save = vi.fn(() => {
      useEditorStore.setState({
        currentFile: fileEntry('second'),
        isDirty: false,
      })
      return Promise.resolve()
    })
    useEditorStore.setState({ autoSaveCallback: save })

    await useEditorStore.getState().closeFile()

    expect(useEditorStore.getState().currentFile?.id).toBe('blog/second')
  })
})

describe('editing a file that has not loaded', () => {
  beforeEach(() => {
    useEditorStore.setState({
      currentFile: fileEntry('first'),
      editorContent: '',
      frontmatter: {},
      imports: '',
      isLoaded: false,
      frontmatterError: null,
      isDirty: false,
      isFrontmatterDirty: false,
      autoSaveTimeoutId: null,
      autoSaveCallback: null,
    })
  })

  it('ignores edits until the file has loaded', () => {
    const store = useEditorStore.getState()
    store.setEditorContent('Typed into the placeholder')
    store.setImports("import A from './a'")
    store.updateFrontmatterField('title', 'Hello')

    expect(useEditorStore.getState()).toMatchObject({
      editorContent: '',
      imports: '',
      frontmatter: {},
      isDirty: false,
    })
  })

  it('ignores edits while editing is paused', () => {
    useEditorStore.setState({ isLoaded: true, editingPaused: true })
    const store = useEditorStore.getState()
    store.setEditorContent('Typed during a pull')
    store.setImports("import A from './a'")
    store.updateFrontmatterField('title', 'Hello')

    expect(useEditorStore.getState()).toMatchObject({
      editorContent: '',
      imports: '',
      frontmatter: {},
      isDirty: false,
    })
    useEditorStore.setState({ editingPaused: false })
  })

  it("ignores frontmatter edits when the frontmatter can't be read", () => {
    useEditorStore.setState({ isLoaded: true, frontmatterError: 'bad YAML' })

    useEditorStore.getState().updateFrontmatterField('title', 'Hello')
    expect(useEditorStore.getState().isFrontmatterDirty).toBe(false)

    useEditorStore.getState().setEditorContent('Edited')
    expect(useEditorStore.getState()).toMatchObject({
      editorContent: 'Edited',
      isDirty: true,
      isFrontmatterDirty: false,
    })
  })
})
