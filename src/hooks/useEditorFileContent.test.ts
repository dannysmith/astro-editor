import { describe, it, expect, beforeEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { MarkdownContent } from '@/lib/bindings'
import { makeFileEntry } from '@/test/fixtures'
import { commandError, mockCommands } from '@/test/ipc'
import { queryClient } from '../lib/query-client'
import { queryKeys } from '../lib/query-keys'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'
import { useEditorFileContent } from './useEditorFileContent'

const file = makeFileEntry('blog/post')
const contentKey = queryKeys.fileContent('/site', file.path)

const fromDisk = (raw: string, title: string): MarkdownContent => ({
  content: 'Body',
  frontmatter: { title },
  raw_frontmatter: raw,
  imports: '',
  frontmatter_error: null,
})

/** What reading the file gives: its content, or the error reading it fails with */
let onDisk: MarkdownContent | Error

/** Loads the open file as the editor does, and waits for the first read */
async function loadFile() {
  mockCommands({
    parseMarkdownContent: () =>
      onDisk instanceof Error ? commandError(onDisk.message) : onDisk,
  })
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)
  renderHook(() => useEditorFileContent(), { wrapper })
  await waitFor(() => {
    const state = queryClient.getQueryState(contentKey)
    expect(state?.status).not.toBe('pending')
    expect(state?.fetchStatus).toBe('idle')
  })
}

/** Reads the file again, as after a save or a change on disk */
async function readAgain(content: MarkdownContent | Error) {
  onDisk = content
  await act(async () => {
    await queryClient.refetchQueries({ queryKey: contentKey })
    // Query tells components about new data on the next tick
    await new Promise(resolve => setTimeout(resolve, 0))
  })
}

describe('useEditorFileContent', () => {
  beforeEach(() => {
    onDisk = fromDisk('title: Hello', 'Hello')
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({ currentFile: file })
  })

  it("marks the file loaded, with its frontmatter's error", async () => {
    onDisk = {
      ...fromDisk('title: [', ''),
      frontmatter: {},
      frontmatter_error: 'did not find expected node content',
    }
    await loadFile()

    expect(useEditorStore.getState()).toMatchObject({
      isLoaded: true,
      rawFrontmatter: 'title: [',
      frontmatterError: 'did not find expected node content',
    })
  })

  it("records why a file couldn't be loaded", async () => {
    onDisk = new Error('Failed to read file')
    await loadFile()

    expect(useEditorStore.getState().loadError).toBe('Failed to read file')
  })

  it('stops showing the previous file once the file loads', async () => {
    useEditorStore.setState({
      heldFrontmatter: {
        values: { title: 'Previous' },
        path: '/site/src/content/blog/previous.md',
        collection: 'blog',
      },
    })
    await loadFile()

    expect(useEditorStore.getState().heldFrontmatter).toBeNull()
  })

  it("stops showing the previous file when the file can't be loaded", async () => {
    useEditorStore.setState({
      heldFrontmatter: {
        values: { title: 'Previous' },
        path: '/site/src/content/blog/previous.md',
        collection: 'blog',
      },
    })
    onDisk = new Error('Failed to read file')
    await loadFile()

    expect(useEditorStore.getState().heldFrontmatter).toBeNull()
  })

  it('keeps a loaded file when it fails to reload', async () => {
    await loadFile()

    await readAgain(new Error('Failed to read file'))

    expect(useEditorStore.getState()).toMatchObject({
      isLoaded: true,
      loadError: null,
      editorContent: 'Body',
    })
  })

  it('keeps the first load as the baseline when our own save reloads', async () => {
    onDisk = fromDisk('title: "Hello"', 'Hello')
    await loadFile()

    // Our save wrote new text, which it keeps in the store, then the reload
    useEditorStore.setState({ rawFrontmatter: 'title: Hello!' })
    await readAgain(fromDisk('title: Hello!', 'Hello!'))

    const state = useEditorStore.getState()
    expect(state.rawFrontmatter).toBe('title: Hello!')
    expect(state.frontmatterBaseline).toEqual({
      values: { title: 'Hello' },
      raw: 'title: "Hello"',
    })
  })

  it('merges a change to the body on disk into unsaved edits, keeping their frontmatter', async () => {
    onDisk = { ...fromDisk('title: Hello', 'Hello'), content: 'One two.\n' }
    await loadFile()
    const editing = {
      isDirty: true,
      frontmatter: { title: 'Mine' },
      rawFrontmatter: 'title: Hello',
    }
    useEditorStore.setState({ ...editing, editorContent: 'One two.\nMine.\n' })

    await readAgain({
      ...fromDisk('title: Theirs', 'Theirs'),
      content: 'One three.\n',
    })

    expect(useEditorStore.getState()).toMatchObject({
      ...editing,
      editorContent: 'One three.\nMine.\n',
      diskContent: 'One three.\n',
    })
  })

  it('ignores a read that started before a save set the base, then takes the next one', async () => {
    useEditorStore.setState({
      isLoaded: true,
      editorContent: 'Newer text',
      diskContent: 'Newer text',
    })
    // A save sets the base while the file is being read
    mockCommands({
      parseMarkdownContent: () => {
        useEditorStore.setState(state => ({ baseSaves: state.baseSaves + 1 }))
        return { ...fromDisk('title: Old', 'Old'), content: 'Older text' }
      },
    })
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children)
    renderHook(() => useEditorFileContent(), { wrapper })
    await waitFor(() =>
      expect(queryClient.getQueryState(contentKey)?.fetchStatus).toBe('idle')
    )
    expect(useEditorStore.getState().editorContent).toBe('Newer text')

    mockCommands({
      parseMarkdownContent: () => ({
        ...fromDisk('title: New', 'New'),
        content: 'Newer text',
      }),
    })
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: contentKey })
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(useEditorStore.getState().rawFrontmatter).toBe('title: New')
  })

  it('takes a change made outside the app as the baseline', async () => {
    onDisk = fromDisk('title: "Hello"', 'Hello')
    await loadFile()

    await readAgain(
      fromDisk('# A comment added elsewhere\ntitle: "Hello"', 'Hello')
    )

    expect(useEditorStore.getState().frontmatterBaseline).toEqual({
      values: { title: 'Hello' },
      raw: '# A comment added elsewhere\ntitle: "Hello"',
    })
  })
})
