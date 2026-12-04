import { describe, it, expect, vi, onTestFinished } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useEditorHandlers } from './useEditorHandlers'
import { useEditorStore } from '../../store/editorStore'
import { makeFileEntry } from '@/test/fixtures'

/** The editor's handlers, with a spy standing in for the hook-provided save */
function setup(state: { open: boolean; isDirty: boolean }) {
  const save = vi.fn(() => Promise.resolve())
  useEditorStore.setState({
    currentFile: state.open ? makeFileEntry('blog/post') : null,
    isDirty: state.isDirty,
    autoSaveCallback: save,
  })
  const { result } = renderHook(() => useEditorHandlers())
  return { handlers: result.current, save }
}

describe('useEditorHandlers', () => {
  it('saves a dirty open file when the editor loses focus', () => {
    const { handlers, save } = setup({ open: true, isDirty: true })

    handlers.handleBlur()

    expect(save).toHaveBeenCalledOnce()
  })

  it.each([
    { name: 'a clean file', open: true, isDirty: false },
    { name: 'no open file', open: false, isDirty: true },
  ])('saves nothing on blur with $name', ({ open, isDirty }) => {
    const { handlers, save } = setup({ open, isDirty })

    handlers.handleBlur()

    expect(save).not.toHaveBeenCalled()
  })

  it('tracks focus on window and announces each change', () => {
    const { handlers } = setup({ open: true, isDirty: false })
    const seen: boolean[] = []
    const listener = () => seen.push(window.isEditorFocused)
    window.addEventListener('editor-focus-changed', listener)
    onTestFinished(() =>
      window.removeEventListener('editor-focus-changed', listener)
    )

    handlers.handleFocus()
    handlers.handleBlur()

    expect(seen).toEqual([true, false])
  })
})
