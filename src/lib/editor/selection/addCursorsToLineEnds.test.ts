import { describe, it, expect } from 'vitest'
import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { editorWith, makeEditor } from '@/test/editor'
import { addCursorsToLineEnds } from './addCursorsToLineEnds'

const multipleSelections = EditorState.allowMultipleSelections.of(true)

/** The view's text with a `|` at each cursor */
const cursors = (view: EditorView) => {
  let text = view.state.doc.toString()
  for (const { head } of [...view.state.selection.ranges].reverse()) {
    text = `${text.slice(0, head)}|${text.slice(head)}`
  }
  return text
}

describe('addCursorsToLineEnds', () => {
  it.each([
    ['«line 1\nline 2»\nline 3', 'line 1|\nline 2|\nline 3'],
    ['lin«e 1\nline 2»\nline 3', 'line 1|\nline 2|\nline 3'],
    ['«line 1\n\nline 3»', 'line 1|\n|\nline 3|'],
  ])('puts a cursor at the end of each selected line: %j', (before, after) => {
    const view = editorWith(before, multipleSelections)

    expect(addCursorsToLineEnds(view)).toBe(true)
    expect(cursors(view)).toBe(after)
    expect(view.state.selection.mainIndex).toBe(
      view.state.selection.ranges.length - 1
    )
  })

  it('works on a selection made backwards', () => {
    const view = makeEditor('line 1\nline 2', {
      selection: { anchor: 13, head: 0 },
      extensions: multipleSelections,
    })

    expect(addCursorsToLineEnds(view)).toBe(true)
    expect(cursors(view)).toBe('line 1|\nline 2|')
  })

  it.each([
    ['a cursor', 'line| 1\nline 2'],
    ['a selection on one line', '«line» 1\nline 2'],
    ['a selection ending at the start of the next line', '«line 1\n»line 2'],
  ])('does nothing for %s', (_, markup) => {
    const view = editorWith(markup, multipleSelections)
    const before = view.state

    expect(addCursorsToLineEnds(view)).toBe(false)
    expect(view.state).toBe(before)
  })
})
