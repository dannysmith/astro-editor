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

/**
 * A view of `markup`: its text with `«…»` around the selected text, or `|` at
 * the cursor. `editorWith('Hello «world»')` selects "world"
 */
export function editorWith(markup: string, extensions?: Extension): EditorView {
  const doc = markup.replace(/[«»|]/g, '')
  const anchor = markup.search(/[«|]/)
  const head = markup.includes('»') ? markup.indexOf('»') - 1 : anchor
  return makeEditor(doc, { selection: { anchor, head }, extensions })
}

/** The view's text with its main selection marked as `editorWith` reads it */
export function marked(view: EditorView): string {
  const { from, to } = view.state.selection.main
  const text = view.state.doc.toString()
  return from === to
    ? `${text.slice(0, from)}|${text.slice(from)}`
    : `${text.slice(0, from)}«${text.slice(from, to)}»${text.slice(to)}`
}
