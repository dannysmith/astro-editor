/**
 * Follows the open entry's body on disk. When it changes outside AE, the
 * change comes into the editor the way CodeMirror applies another person's
 * edits: as changes, kept out of the undo history, so the undo history, the
 * cursor and the scroll position survive it. If the writer has unsaved edits,
 * the change is merged into them rather than ignored and saved over.
 *
 * The merge is three-way. The base (`diskContent` in the editor store) is the
 * body as AE last read it from or wrote to the file. What changed on disk
 * since the base is mapped through what the writer changed since the base,
 * so both apply. Where both changed the same words, both versions are kept
 * side by side. See `docs/developer/saving-and-loading.md`.
 */

import {
  Annotation,
  ChangeSet,
  type ChangeSpec,
  Text,
  Transaction,
} from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
import { info } from '@tauri-apps/plugin-log'
import { useEditorStore } from '@/store/editorStore'
import { toast } from '@/lib/toast'
import { getCurrentEditorView } from './editor-view-ref'
import { proseChanges } from './prose-diff'

/** Marks the transaction that brings a change on disk into the editor */
export const diskChange = Annotation.define<boolean>()

interface Range {
  from: number
  to: number
}

const rangesOf = (changes: ChangeSet) => {
  const ranges: Range[] = []
  changes.iterChangedRanges((from, to) => ranges.push({ from, to }))
  return ranges
}

/**
 * Whether two changes to the same text touch the same words: they overlap,
 * one inserts inside the other's range, or both insert at the same place
 */
function meet(a: Range, b: Range): boolean {
  if (a.from === a.to && b.from === b.to) return a.from === b.from
  if (a.from === a.to) return b.from < a.from && a.from < b.to
  if (b.from === b.to) return a.from < b.from && b.from < a.to
  return a.from < b.to && b.from < a.to
}

/**
 * Merges what changed on disk into the writer's unsaved edits: the changes
 * that bring `disk`'s edits since `base` into `editor`, which is `base` with
 * the writer's edits. A change both made, the same in the same place, is
 * made once. Where both changed
 * the same words differently, both versions are kept, the writer's first,
 * and `conflict` is set
 */
export function mergeChanges(
  base: string,
  editor: string,
  disk: string
): { changes: ChangeSet; conflict: boolean } {
  const theirs = proseChanges(base, disk)
  if (editor === base) return { changes: theirs, conflict: false }
  const ours = proseChanges(base, editor)
  // A change both made (the same typo fixed) is in the editor already. Only
  // an identical one: text alone can't tell a tool's "dog" from the start of
  // the writer's "dogma"
  const made: { from: number; to: number; insert: string }[] = []
  ours.iterChanges((from, to, _fromB, _toB, inserted) => {
    made.push({ from, to, insert: inserted.toString() })
  })
  const specs: ChangeSpec[] = []
  theirs.iterChanges((from, to, _fromB, _toB, inserted) => {
    const insert = inserted.toString()
    const held = made.some(
      change =>
        change.from === from && change.to === to && change.insert === insert
    )
    if (!held) specs.push({ from, to, insert })
  })
  const unmade = ChangeSet.of(specs, base.length)
  const ourRanges = rangesOf(ours)
  const conflict = rangesOf(unmade).some(range =>
    ourRanges.some(other => meet(range, other))
  )
  return { changes: unmade.map(ours), conflict }
}

/** `text` with `changes` made */
export const applyChanges = (changes: ChangeSet, text: string) =>
  changes.apply(Text.of(text.split('\n'))).toString()

/** `editor` with what changed on disk merged in, as `mergeChanges` does */
export const merge = (base: string, editor: string, disk: string) =>
  applyChanges(mergeChanges(base, editor, disk).changes, editor)

/**
 * Brings `disk`, the open entry's body as it is on disk now, into the editor,
 * merged with any unsaved edits, and makes it the base. A clean entry ends up
 * holding `disk` exactly and stays clean; a dirty one stays dirty, so
 * auto-save writes the merge
 */
export function followDisk(disk: string): void {
  const { diskContent, editorContent } = useEditorStore.getState()
  if (disk === diskContent) return
  const view = getCurrentEditorView()
  const editor = view?.state.doc.toString() ?? editorContent
  const { changes, conflict } = mergeChanges(diskContent, editor, disk)
  view?.dispatch({
    changes,
    annotations: [
      diskChange.of(true),
      Transaction.addToHistory.of(false),
      // Typing either side of it is two steps to undo, so undoing what came
      // after never takes back what came before as well
      isolateHistory.of('full'),
    ],
  })
  useEditorStore.setState({
    editorContent: applyChanges(changes, editor),
    diskContent: disk,
  })
  if (editor !== diskContent) {
    void info(
      `Merged a change on disk into unsaved edits${conflict ? ', where both changed the same words' : ''}`
    )
  }
  if (conflict) {
    toast.warning('This entry changed on disk while you were typing', {
      description:
        'Where you both changed the same words, both versions are kept.',
    })
  }
}
