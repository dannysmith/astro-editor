import { describe, expect, it } from 'vitest'
import { insertNewline } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { makeEditor } from '@/test/editor'
import { diskChange } from '../disk-sync'
import {
  createTypewriterModeExtension,
  toggleTypewriterMode,
} from './typewriter-mode'

/**
 * Makes an edit with the cursor at `cursor` and returns where the editor then
 * scrolls to. As CodeMirror does, it limits each target to the document before
 * that update
 */
function scrollTargetAfter(
  edit: (view: EditorView) => void,
  doc: string,
  cursor: number,
  enabled = true
) {
  let target: number | null = null
  const view = makeEditor(doc, {
    selection: { anchor: cursor },
    extensions: [
      // First, so it hears of each update before typewriter mode adds another
      EditorView.updateListener.of(({ transactions, startState }) => {
        for (const { value } of transactions.flatMap(tr => tr.effects)) {
          const { range } = value as { range?: { head: number } }
          if (range) target = Math.min(range.head, startState.doc.length)
        }
      }),
      createTypewriterModeExtension(),
    ],
  })
  view.dispatch({ effects: toggleTypewriterMode.of(enabled) })
  target = null
  edit(view)
  return target
}

describe('typewriter mode', () => {
  it('centres the new line after Enter at the end of the document', () => {
    expect(scrollTargetAfter(insertNewline, 'One\nTwo', 7)).toBe(8)
  })

  it('centres the new line after Enter in the middle', () => {
    expect(scrollTargetAfter(insertNewline, 'One\nTwo', 3)).toBe(4)
  })

  it("doesn't scroll when it's off", () => {
    expect(scrollTargetAfter(insertNewline, 'One\nTwo', 7, false)).toBeNull()
  })

  it("doesn't scroll for a change on disk, even one that moves the cursor past the old end", () => {
    const changeOnDisk = (view: EditorView) =>
      view.dispatch({
        changes: { from: 0, insert: 'Zero\n' },
        annotations: diskChange.of(true),
      })
    expect(scrollTargetAfter(changeOnDisk, 'One\nTwo', 7)).toBeNull()
  })
})
