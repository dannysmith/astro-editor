import { describe, expect, it } from 'vitest'
import { insertNewline } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { makeEditor } from '@/test/editor'
import {
  createTypewriterModeExtension,
  toggleTypewriterMode,
} from './typewriter-mode'

/**
 * Presses Enter at `cursor` and returns where the editor then scrolls to. As
 * CodeMirror does, it limits each target to the document before that update
 */
function scrollTargetAfterEnter(doc: string, cursor: number, enabled = true) {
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
  insertNewline(view)
  return target
}

describe('typewriter mode', () => {
  it('centres the new line after Enter at the end of the document', () => {
    expect(scrollTargetAfterEnter('One\nTwo', 7)).toBe(8)
  })

  it('centres the new line after Enter in the middle', () => {
    expect(scrollTargetAfterEnter('One\nTwo', 3)).toBe(4)
  })

  it("doesn't scroll when it's off", () => {
    expect(scrollTargetAfterEnter('One\nTwo', 7, false)).toBeNull()
  })
})
