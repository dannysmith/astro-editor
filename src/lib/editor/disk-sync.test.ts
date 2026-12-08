import { history, undo } from '@codemirror/commands'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { useEditorStore } from '@/store/editorStore'
import { toast } from '@/lib/toast'
import { makeEditor } from '@/test/editor'
import { followDisk, merge, mergeChanges } from './disk-sync'
import { setCurrentEditorView } from './editor-view-ref'

const base = 'The cat sat on the mat.\n\nIt was warm.\n'

describe('merging a change on disk into unsaved edits', () => {
  it('takes the change as it is when there are no edits', () => {
    const disk = 'The dog sat on the mat.\n\nIt was warm.\n'
    expect(merge(base, base, disk)).toBe(disk)
  })

  it('keeps both when they changed different places', () => {
    const editor = 'The cat sat on the mat.\n\nIt was very warm.\n'
    const disk = 'The dog sat on the mat.\n\nIt was warm.\n'
    expect(mergeChanges(base, editor, disk).conflict).toBe(false)
    expect(merge(base, editor, disk)).toBe(
      'The dog sat on the mat.\n\nIt was very warm.\n'
    )
  })

  it('makes a change both made once', () => {
    const both = 'The cat sat on the rug.\n\nIt was warm.\n'
    expect(mergeChanges(base, both, both).conflict).toBe(false)
    expect(merge(base, both, both)).toBe(both)
  })

  it('makes once a change on disk that the writer’s edits hold', () => {
    const editor =
      'The cat sat on the mat. It purred. It slept.\n\nIt was warm.\n'
    const disk = 'The cat sat on the mat. It purred.\n\nIt was warm.\n'
    expect(mergeChanges(base, editor, disk).conflict).toBe(false)
    expect(merge(base, editor, disk)).toBe(editor)
  })

  it('keeps both versions where both changed the same words', () => {
    const editor = 'The cat sat on the rug.\n\nIt was warm.\n'
    const disk = 'The cat sat on the sofa.\n\nIt was warm.\n'
    expect(mergeChanges(base, editor, disk).conflict).toBe(true)
    expect(merge(base, editor, disk)).toBe(
      'The cat sat on the rugsofa.\n\nIt was warm.\n'
    )
  })

  it('keeps the words from disk where the writer deleted what they changed', () => {
    const editor = 'The cat sat.\n\nIt was warm.\n'
    const disk = 'The cat sat on the sofa.\n\nIt was warm.\n'
    expect(mergeChanges(base, editor, disk).conflict).toBe(true)
    expect(merge(base, editor, disk)).toContain('sofa')
  })

  it("keeps the writer's words where disk deleted what they were editing", () => {
    const editor = 'The cat sat on the mat.\n\nIt was very warm.\n'
    const disk = 'The cat sat on the mat.\n'
    expect(mergeChanges(base, editor, disk).conflict).toBe(true)
    expect(merge(base, editor, disk)).toContain('very')
  })
})

describe('following the open entry on disk', () => {
  beforeEach(() => {
    useEditorStore.setState({ editorContent: base, diskContent: base })
  })

  function editor(doc = base) {
    const view = makeEditor(doc, { extensions: history() })
    setCurrentEditorView(view)
    onTestFinished(() => setCurrentEditorView(null))
    return view
  }

  it('applies a change as edits, keeping the cursor on its words', () => {
    const view = editor()
    const warm = base.indexOf('warm')
    view.dispatch({ selection: { anchor: warm } })

    followDisk(`A new first line.\n\n${base}`)

    const text = view.state.doc.toString()
    expect(text).toBe(`A new first line.\n\n${base}`)
    expect(view.state.selection.main.head).toBe(text.indexOf('warm'))
    expect(useEditorStore.getState()).toMatchObject({
      editorContent: text,
      diskContent: text,
    })
  })

  it("keeps the writer's undo history, out of reach of the change", () => {
    const view = editor()
    const end = base.indexOf('warm.') + 'warm.'.length
    view.dispatch({ changes: { from: end - 1, insert: ' and dry' } })
    useEditorStore.setState({ editorContent: view.state.doc.toString() })

    followDisk(base.replace('cat', 'dog'))
    expect(view.state.doc.toString()).toBe(
      'The dog sat on the mat.\n\nIt was warm and dry.\n'
    )

    undo(view)
    expect(view.state.doc.toString()).toBe(base.replace('cat', 'dog'))
  })

  it('undoes only the writer’s own text where disk has since rewritten it', () => {
    const view = editor()
    const warm = base.indexOf('warm')
    view.dispatch({ changes: { from: warm, to: warm + 4, insert: 'hot' } })
    useEditorStore.setState({ editorContent: view.state.doc.toString() })

    // Disk drops the sentence the writer was editing; their word stays
    followDisk('The cat sat on the mat.\n')
    expect(view.state.doc.toString()).toContain('hot')

    undo(view)
    const text = view.state.doc.toString()
    expect(text).not.toContain('hot')
    expect(text).toContain('The cat sat on the mat.\n')
  })

  it('says so when both changed the same words', () => {
    const warning = vi.spyOn(toast, 'warning')
    const view = editor()
    view.dispatch({ changes: { from: 4, to: 7, insert: 'fox' } })
    useEditorStore.setState({ editorContent: view.state.doc.toString() })

    followDisk(base.replace('cat', 'dog'))

    expect(warning).toHaveBeenCalledOnce()
  })
})
