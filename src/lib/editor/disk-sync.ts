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
import { useEditorStore } from '@/store/editorStore'
import { toast } from '@/lib/toast'
import { getCurrentEditorView } from './editor-view-ref'
import { proseDiff } from './prose-diff'

/** Marks the transaction that brings a change on disk into the editor */
export const diskChange = Annotation.define<boolean>()

interface Range {
  from: number
  to: number
}

/**
 * The changes that turn `before` into `after`, word by word. Each run of the
 * diff is one replacement, so where both sides replaced the same words,
 * mapping keeps them in order
 */
function diffChanges(before: string, after: string): ChangeSet {
  const specs: { from: number; to: number; insert: string }[] = []
  let pos = 0
  let run: (typeof specs)[number] | null = null
  for (const { type, text } of proseDiff(before, after)) {
    if (type === 'same') {
      run = null
      pos += text.length
      continue
    }
    if (!run) specs.push((run = { from: pos, to: pos, insert: '' }))
    if (type === 'added') run.insert += text
    else run.to = pos += text.length
  }
  return ChangeSet.of(specs, before.length)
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
 * the writer's edits. A change the writer's edits already hold (inside one
 * of theirs, with its text in it) is made once. Where both changed
 * the same words differently, both versions are kept, the writer's first,
 * and `conflict` is set
 */
export function mergeChanges(
  base: string,
  editor: string,
  disk: string
): { changes: ChangeSet; conflict: boolean } {
  const theirs = diffChanges(base, disk)
  if (editor === base) return { changes: theirs, conflict: false }
  const ours = diffChanges(base, editor)
  // A change on disk the writer's already holds (the same typo fixed, or
  // some of what they typed, saved by an earlier save) is in the editor
  const made: { from: number; to: number; insert: string }[] = []
  ours.iterChanges((from, to, _fromB, _toB, inserted) => {
    made.push({ from, to, insert: inserted.toString() })
  })
  const specs: ChangeSpec[] = []
  theirs.iterChanges((from, to, _fromB, _toB, inserted) => {
    const insert = inserted.toString()
    const held = made.some(
      change =>
        change.from <= from && to <= change.to && change.insert.includes(insert)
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

const apply = (changes: ChangeSet, text: string) =>
  changes.apply(Text.of(text.split('\n'))).toString()

/** `editor` with what changed on disk merged in, as `mergeChanges` does */
export const merge = (base: string, editor: string, disk: string) =>
  apply(mergeChanges(base, editor, disk).changes, editor)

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
    annotations: [diskChange.of(true), Transaction.addToHistory.of(false)],
  })
  useEditorStore.setState({
    editorContent: apply(changes, editor),
    diskContent: disk,
  })
  if (conflict) {
    toast.warning('This entry changed on disk while you were typing', {
      description:
        'Where you both changed the same words, both versions are kept.',
    })
  }
}
