import { Annotation, Compartment, type SelectionRange } from '@codemirror/state'
import { history } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'

/** Undo history, in a compartment so loading a document can start it afresh */
const historyCompartment = new Compartment()

/**
 * Marks the transaction that loads a document from disk, which goes through
 * even while editing is paused (see `Editor.tsx`)
 */
export const fileLoad = Annotation.define<boolean>()

/**
 * Marks the transaction that brings in the open file's own text as it reads
 * back from disk, where that differs from how it was saved (an MDX import
 * typed at the top of the body reads back into the hidden import block). It
 * goes through even while editing is paused, and counts as the writer's
 */
export const readBack = Annotation.define<boolean>()

/** The editor's undo history extension, which `loadDocument` resets */
export const undoHistory = () => historyCompartment.of(history())

/**
 * Replaces the whole document with `content` from disk, as a file opens, and
 * starts the undo history afresh. Undo can't reach past a load: undoing into
 * the previous file would put its text in this one. (A change on disk to the
 * open file comes in as edits instead, `disk-sync.ts`.)
 */
export function loadDocument(
  view: EditorView,
  content: string,
  selection?: { anchor: number } | SelectionRange
): void {
  // The history is removed with the change, so it isn't recorded, then added
  // back empty. Added in the same transaction, it would record the change
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: content },
    selection,
    effects: historyCompartment.reconfigure([]),
    annotations: fileLoad.of(true),
  })
  view.dispatch({ effects: historyCompartment.reconfigure(history()) })
}

/** Starts the undo history afresh, for when undo would act on stale state */
export function clearUndoHistory(view: EditorView): void {
  view.dispatch({ effects: historyCompartment.reconfigure([]) })
  view.dispatch({ effects: historyCompartment.reconfigure(history()) })
}
