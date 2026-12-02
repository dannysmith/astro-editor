import { EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { onTestFinished } from 'vitest'

/**
 * A real CodeMirror view of `doc`, destroyed when the test ends. It isn't
 * attached to the page, since jsdom can't lay one out. The selection runs
 * from `anchor` to `head`, a cursor at the start of the document by default
 */
export function makeEditor(
  doc: string,
  options: {
    selection?: { anchor: number; head?: number }
    extensions?: Extension
  } = {}
): EditorView {
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: options.selection,
      extensions: options.extensions,
    }),
  })
  onTestFinished(() => view.destroy())
  return view
}
