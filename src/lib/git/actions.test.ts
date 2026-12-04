import { describe, it, expect, beforeEach, onTestFinished, vi } from 'vitest'
import { QueryObserver } from '@tanstack/react-query'
import type { MarkdownContent } from '@/lib/bindings'
import { makeFileEntry } from '@/test/fixtures'
import { commandError, mockCommands } from '@/test/ipc'
import { useEditorStore } from '../../store/editorStore'
import { useProjectStore } from '../../store/projectStore'
import { queryClient } from '../query-client'
import { queryKeys } from '../query-keys'
import { pullBranch, runGitWrite, type GitWrite } from './actions'

const file = makeFileEntry('blog/post')

const onDisk: MarkdownContent = {
  frontmatter: { title: 'Post' },
  content: 'Body',
  raw_frontmatter: 'title: Post',
  imports: '',
  frontmatter_error: null,
}

/** What happened, in order, each marked if editing was paused at the time */
let steps: string[]
const step = (name: string) => {
  const paused = useEditorStore.getState().editingPaused
  steps.push(paused ? `${name} (paused)` : name)
}

/**
 * The entry open with unsaved edits, saving as `save` says (by default it
 * works), and shown, so reading it again goes to disk
 */
function openEntry(save: 'works' | 'fails' = 'works') {
  useProjectStore.setState({ projectPath: '/site' })
  useEditorStore.setState({
    currentFile: file,
    isDirty: true,
    editorContent: onDisk.content,
    rawFrontmatter: onDisk.raw_frontmatter,
  })
  useEditorStore.getState().setAutoSaveCallback(() => {
    step('save')
    // A failed save leaves the file dirty rather than throwing
    if (save === 'works') useEditorStore.setState({ isDirty: false })
    return Promise.resolve()
  })

  const queryKey = queryKeys.fileContent('/site', file.path)
  queryClient.setQueryData(queryKey, onDisk)
  const shown = new QueryObserver(queryClient, {
    queryKey,
    queryFn: () => {
      step('read')
      return onDisk
    },
    staleTime: Infinity,
  })
  onTestFinished(shown.subscribe(() => {}))
}

beforeEach(() => {
  steps = []
})

describe('pullBranch', () => {
  it('fetches, then pauses editing to save, pull and read the entry again', async () => {
    openEntry()
    mockCommands({
      gitFetch: () => (step('fetch'), null),
      gitPull: () => (step('pull'), 2),
    })

    await expect(pullBranch('/site')).resolves.toBe(2)

    expect(steps).toEqual([
      'fetch',
      'save (paused)',
      'pull (paused)',
      'read (paused)',
    ])
    expect(useEditorStore.getState().editingPaused).toBe(false)
  })

  it('reads the entry again and resumes editing when the pull fails', async () => {
    openEntry()
    mockCommands({
      gitFetch: () => null,
      gitPull: () => (step('pull'), commandError('Pull, then push again')),
    })

    await expect(pullBranch('/site')).rejects.toThrow('Pull, then push again')

    expect(steps).toEqual(['save (paused)', 'pull (paused)', 'read (paused)'])
    expect(useEditorStore.getState().editingPaused).toBe(false)
  })

  it("doesn't pull if the entry couldn't be saved", async () => {
    openEntry('fails')
    const gitPull = vi.fn(() => 1)
    mockCommands({ gitFetch: () => null, gitPull })

    await expect(pullBranch('/site')).rejects.toThrow(
      "The entry couldn't be saved, so nothing was changed."
    )

    expect(gitPull).not.toHaveBeenCalled()
    expect(useEditorStore.getState().editingPaused).toBe(false)
  })

  it("doesn't pause editing or save if the fetch fails", async () => {
    openEntry()
    mockCommands({ gitFetch: () => commandError('Offline') })

    await expect(pullBranch('/site')).rejects.toThrow('Offline')

    expect(steps).toEqual([])
  })
})

describe('committing', () => {
  const commit: GitWrite = {
    action: 'commit',
    entry: file.path,
    paths: ['src/content/blog/post.md'],
    message: 'Edit the post',
  }

  it('saves the entry, commits it, then reads it again', async () => {
    openEntry()
    const gitCommit = vi.fn(() => (step('commit'), 'abc1234'))
    mockCommands({ gitCommit })

    await expect(runGitWrite('/site', commit)).resolves.toBe('abc1234')

    expect(gitCommit).toHaveBeenCalledWith(
      '/site',
      ['src/content/blog/post.md'],
      'Edit the post'
    )
    // A pre-commit hook may have changed it on disk
    await vi.waitFor(() => expect(steps).toEqual(['save', 'commit', 'read']))
  })

  it("doesn't commit if the entry couldn't be saved", async () => {
    openEntry('fails')
    const gitCommit = vi.fn(() => 'abc1234')
    mockCommands({ gitCommit })

    await expect(runGitWrite('/site', commit)).rejects.toThrow(
      "The entry couldn't be saved, so nothing was changed."
    )

    expect(gitCommit).not.toHaveBeenCalled()
  })
})
