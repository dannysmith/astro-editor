import { history, undo } from '@codemirror/commands'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { useEditorStore } from '@/store/editorStore'
import { toast } from '@/lib/toast'
import { makeEditor } from '@/test/editor'
import type { EditorView } from '@codemirror/view'
import { followDisk, merge, mergeChanges } from './disk-sync'
import { setCurrentEditorView } from './editor-view-ref'
import {
  acceptedHistory,
  changesField,
} from './extensions/outside-changes/state'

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

  it('keeps a change on disk that is the start of the writer’s, as a conflict', () => {
    const editor = 'The dogma sat on the mat.\n\nIt was warm.\n'
    const disk = 'The dog sat on the mat.\n\nIt was warm.\n'
    expect(mergeChanges(base, editor, disk).conflict).toBe(true)
    expect(merge(base, editor, disk)).toBe(
      'The dogmadog sat on the mat.\n\nIt was warm.\n'
    )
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

  // A formatter tidies the whitespace the writer paused after, and they type
  // on before AE reads it
  it.each([
    [
      'a trailing space',
      'Say hello \n\nEnd.\n',
      'Say hello world\n\nEnd.\n',
      'Say hello\n\nEnd.\n',
    ],
    ['a space ending the file', 'Say hello ', 'Say hello world', 'Say hello\n'],
    ['blank lines at the end', 'One.\n\n', 'One.\n\nNext', 'One.\n'],
    [
      'blank lines between paragraphs',
      'One.\n\n\n\nTwo.\n',
      'One.\n\nNew\n\nTwo.\n',
      'One.\n\nTwo.\n',
    ],
    [
      'blank lines the diff places further on',
      'One.\n\n\n\n\n\nTwo.\n',
      'One.\nNew\n\n\n\n\nTwo.\n',
      'One.\n\nTwo.\n',
    ],
    ['a missing final newline', 'One', 'One more', 'One\n'],
  ])(
    "keeps the writer's whitespace where disk tidied %s",
    (_, before, editor, disk) => {
      expect(merge(before, editor, disk)).toBe(editor)
      expect(mergeChanges(before, editor, disk).conflict).toBe(false)
    }
  )

  it("keeps the writer's place where disk tidied whitespace around short words", () => {
    const before = 'A\n\n\n\nB  C \n\nD '
    const editor = 'A\n\n\n\nNew B  C \n\nD '
    expect(merge(before, editor, 'A\n\nB  C\n\nD\n')).toMatch(
      /A\s+New B\s+C\s+D/
    )
  })

  it('takes whitespace tidied away from what the writer changed', () => {
    const before = 'One. \n\nTwo.\n'
    expect(merge(before, 'One. \n\nTwo more.\n', 'One.\n\nTwo.\n')).toBe(
      'One.\n\nTwo more.\n'
    )
  })

  it.each([
    ['on the same line', 'One.\n\nSaved.', 'One.\n\nSaved. More', 'One.\n'],
    [
      'in the next paragraph',
      'One.\n\nSaved.\n',
      'One.\n\nSaved.\n\nMore\n',
      'One.\n',
    ],
  ])(
    'says so when disk removed the text before new typing, %s',
    (_, before, editor, disk) => {
      expect(merge(before, editor, disk)).toContain('More')
      expect(mergeChanges(before, editor, disk)).toMatchObject({
        conflict: true,
        removed: true,
      })
    }
  )

  it("doesn't warn about text removed away from what the writer changed", () => {
    const disk = 'It was warm.\n'
    const editor = 'The cat sat on the mat.\n\nIt was very warm.\n'
    expect(mergeChanges(base, editor, disk).conflict).toBe(false)
    expect(merge(base, editor, disk)).toBe('It was very warm.\n')
  })
})

describe('following the open entry on disk', () => {
  beforeEach(() => {
    useEditorStore.setState({ editorContent: base, diskContent: base })
  })

  function editor(doc = base) {
    const view = makeEditor(doc, {
      extensions: [history(), changesField, acceptedHistory],
    })
    setCurrentEditorView(view)
    onTestFinished(() => setCurrentEditorView(null))
    return view
  }

  /** Types `text` at the end of the first paragraph, as the writer does */
  function type(view: EditorView, text: string) {
    const at = view.state.doc.toString().indexOf('.\n\n')
    view.dispatch({
      changes: { from: at, insert: text },
      userEvent: 'input.type',
    })
    useEditorStore.setState({ editorContent: view.state.doc.toString() })
  }

  it('keeps typing either side of a change as separate steps to undo', () => {
    const view = editor()
    type(view, ' Mi')
    followDisk(useEditorStore.getState().diskContent.replace('warm', 'cold'))
    type(view, 'ne')

    undo(view)
    expect(view.state.doc.toString()).toBe(
      'The cat sat on the mat Mi.\n\nIt was cold.\n'
    )
    undo(view)
    expect(view.state.doc.toString()).toBe(
      'The cat sat on the mat.\n\nIt was cold.\n'
    )
    // Only the change on disk is marked, never the writer's undone typing
    const { changes } = view.state.field(changesField)
    expect(changes.map(c => view.state.sliceDoc(c.from, c.to))).toEqual([
      'cold',
    ])
  })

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
