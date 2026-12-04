import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ask } from '@tauri-apps/plugin-dialog'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'
import { answerQuitRequest } from './quit'
import { flushLastEntry, rememberLastEntry } from './projects/last-entry'
import { makeFileEntry } from '@/test/fixtures'
import { commandError, mockCommands } from '@/test/ipc'

// Native UI. The fake IPC doesn't answer the window plugin's commands
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: vi.fn() }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ show: () => Promise.resolve() }),
}))

const quitApp = vi.fn(() => {})
const cancelQuit = vi.fn(() => {})
const setLastEntry = vi.fn(() => commandError('The registry is unwritable'))

/** A save callback that leaves the file dirty, as a failed save does */
const failingSave = vi.fn(() => Promise.resolve())
const succeedingSave = vi.fn(() => {
  useEditorStore.setState({ isDirty: false })
  return Promise.resolve()
})

describe('answerQuitRequest', () => {
  beforeEach(() => {
    mockCommands({ quitApp, cancelQuit, setLastEntry })
    useEditorStore.setState({
      currentFile: makeFileEntry('posts/hello'),
      isDirty: false,
      autoSaveCallback: succeedingSave,
    })
  })

  // The last-entry module keeps an entry it hasn't written yet, which the
  // next test would otherwise write
  afterEach(() => flushLastEntry())

  it('quits straight away when nothing is unsaved', async () => {
    await answerQuitRequest()

    expect(succeedingSave).not.toHaveBeenCalled()
    expect(quitApp).toHaveBeenCalledOnce()
  })

  it('saves and quits even when remembering the open file fails', async () => {
    useProjectStore.setState({ currentProjectId: 'blog' })
    rememberLastEntry('/sites/blog/hello.md')
    useEditorStore.setState({ isDirty: true })

    await answerQuitRequest()

    expect(setLastEntry).toHaveBeenCalled()
    expect(succeedingSave).toHaveBeenCalledWith(false)
    expect(quitApp).toHaveBeenCalledOnce()
  })

  it('answers a failed save before remembering the open file', async () => {
    useProjectStore.setState({ currentProjectId: 'blog' })
    rememberLastEntry('/sites/blog/hello.md')
    useEditorStore.setState({ isDirty: true, autoSaveCallback: failingSave })

    await answerQuitRequest()

    // Rust quits by itself if it isn't answered in time, so nothing else waits
    expect(cancelQuit).toHaveBeenCalledOnce()
    expect(setLastEntry).not.toHaveBeenCalled()
  })

  it('saves unsaved edits before quitting', async () => {
    useEditorStore.setState({ isDirty: true })

    await answerQuitRequest()

    expect(succeedingSave).toHaveBeenCalledWith(false)
    expect(quitApp).toHaveBeenCalledOnce()
    expect(ask).not.toHaveBeenCalled()
  })

  it('cancels the quit and asks when the save fails', async () => {
    useEditorStore.setState({ isDirty: true, autoSaveCallback: failingSave })
    vi.mocked(ask).mockResolvedValue(false)

    await answerQuitRequest()

    expect(cancelQuit).toHaveBeenCalledOnce()
    expect(ask).toHaveBeenCalledOnce()
    expect(quitApp).not.toHaveBeenCalled()
  })

  it('quits after a failed save if the writer chooses to, remembering the open file', async () => {
    useProjectStore.setState({ currentProjectId: 'blog' })
    rememberLastEntry('/sites/blog/hello.md')
    useEditorStore.setState({ isDirty: true, autoSaveCallback: failingSave })
    vi.mocked(ask).mockResolvedValue(true)

    await answerQuitRequest()

    expect(setLastEntry).toHaveBeenCalledWith('blog', '/sites/blog/hello.md')
    expect(quitApp).toHaveBeenCalledOnce()
  })

  it('asks again after the dialog itself fails', async () => {
    useEditorStore.setState({ isDirty: true, autoSaveCallback: failingSave })
    vi.mocked(ask).mockRejectedValueOnce(new Error('dialog failed'))
    await expect(answerQuitRequest()).rejects.toThrow('dialog failed')

    vi.mocked(ask).mockResolvedValue(true)
    await answerQuitRequest()

    expect(ask).toHaveBeenCalledTimes(2)
    expect(quitApp).toHaveBeenCalledOnce()
  })

  it('turns down a second request while the dialog is open', async () => {
    useEditorStore.setState({ isDirty: true, autoSaveCallback: failingSave })
    let answer: (quit: boolean) => void = () => {}
    vi.mocked(ask).mockReturnValue(
      new Promise(resolve => {
        answer = resolve
      })
    )

    const first = answerQuitRequest()
    await vi.waitFor(() => expect(ask).toHaveBeenCalled())
    await answerQuitRequest()

    expect(cancelQuit).toHaveBeenCalledTimes(2)
    expect(ask).toHaveBeenCalledOnce()

    answer(false)
    await first
  })
})
