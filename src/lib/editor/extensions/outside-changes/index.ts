/**
 * Outside changes: marks the text of an entry that changed on disk, outside
 * the editor, since the writer last accepted it, so they can edit their way
 * through it, or accept or revert each change.
 *
 * `state.ts` holds the accepted text and the changes, and the commands
 * (`lib/editor/prose-diff.ts` finds them), `tooltip.ts` a change's tooltip,
 * `records.ts` what's kept between sessions, and `settings.ts` the switch.
 * This file shows the changes in the editor, keeps the records, and publishes
 * the changes for the Copyedit panel. Switched off, all of it leaves the
 * editor.
 */

import {
  Compartment,
  type EditorState,
  type Extension,
  type Range,
  type StateEffect,
} from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view'
import { useEditorStore } from '@/store/editorStore'
import { useOutsideChangesStore } from '@/store/outsideChangesStore'
import { useProjectStore } from '@/store/projectStore'
import { isCommitted } from '@/lib/git/committed'
import { diskChange } from '../../disk-sync'
import { clearUndoHistory, fileLoad } from '../../load-document'
import {
  type EntryRecord,
  fetchRecord,
  pruneRecords,
  readRecord,
  storeRecord,
} from './records'
import { outsideChangesOn, readOutsideChanges } from './settings'
import {
  type Accepted,
  acceptedHistory,
  carried,
  changesField,
  isCaret,
  keptChanges,
  markedSpans,
  setAccepted,
  textOf,
} from './state'
import { changeTooltip, tooltipTheme } from './tooltip'
import './outside-changes.css'

export { acceptAll } from './state'
export { showNextChange } from './tooltip'
export { readOutsideChanges, setOutsideChanges } from './settings'
export { forgetRecord, moveRecord } from './records'

/** Where text was removed: a proofreader's caret */
class CaretWidget extends WidgetType {
  override eq() {
    return true
  }
  toDOM() {
    const span = document.createElement('span')
    span.className = 'cm-outside-removed'
    return span
  }
}

const changedMark = Decoration.mark({ class: 'cm-outside-changed' })
const caret = Decoration.widget({ widget: new CaretWidget(), side: 1 })
const paragraphLine = Decoration.line({ class: 'cm-outside-line' })

function decorations(state: EditorState): DecorationSet {
  const { accepted, changes, mine, paragraphs } = state.field(changesField)
  if (accepted === null) return Decoration.none
  const ranges: Range<Decoration>[] = []
  for (const change of changes) {
    if (isCaret(change, accepted, state.doc)) {
      ranges.push(caret.range(change.from))
    }
    for (const s of markedSpans(state.doc, change, mine)) {
      ranges.push(changedMark.range(s.from, s.to))
    }
  }
  for (const p of paragraphs) ranges.push(paragraphLine.range(p.from))
  return Decoration.set(ranges, true)
}

/** An entry's record, from what the editor holds */
function recordOf(state: EditorState): EntryRecord {
  const value = state.field(changesField)
  return {
    doc: state.doc.toString(),
    accepted: value.accepted?.toString() ?? null,
    changes: keptChanges(value),
    mine: value.mine,
  }
}

/**
 * Records of entries left with unsaved edits, kept once their save has
 * written them (`entrySaved`), so text that's never saved is never recorded
 * as what's on disk
 */
const leftUnsaved = new Map<string, EntryRecord>()

/** Keeps the record of an entry left with unsaved edits, now they're saved */
export function entrySaved(path: string) {
  const record = leftUnsaved.get(path)
  if (!record) return
  leftUnsaved.delete(path)
  storeRecord(path, record)
}

/**
 * What to put back for an entry whose text on disk is `content`: what was
 * kept for it, with any change to the text since added. Undefined while its
 * record is still being read
 */
function restoredAccepted(path: string, content: string): Accepted | undefined {
  // Opened again before its save finished: the save has written by the time
  // the entry is read
  const record = leftUnsaved.get(path) ?? readRecord(path)
  if (record === undefined) return undefined
  leftUnsaved.delete(path)
  if (!record) return { accepted: null, mine: [] }
  const kept = {
    accepted: textOf(record.accepted ?? record.doc),
    mine: record.mine,
    changes: record.changes,
  }
  return carried(kept, record.doc, content)
}

/**
 * Puts back each entry's record as it opens, and keeps it whenever the
 * editor holds what's on disk: when an entry loads, when that changes (a
 * save, or a change on disk), and when the accepted text changes but the
 * document doesn't (accepting, or undoing it). As another entry opens, the
 * entry left is kept as the editor had it once AE has saved it. Closing an
 * entry keeps nothing: unsaved edits are saved first, so they're kept then,
 * or thrown away, as when the entry is deleted. Also publishes the changes
 * for the Copyedit panel.
 *
 * A record is read as its entry opens, and is nearly always there by the
 * time its text loads, which puts it back in the same transaction
 * (`changesOnLoad`). One that isn't is put back as it arrives, unless the
 * writer has typed meanwhile, and nothing is kept for the entry until then.
 */
const changesPlugin = ViewPlugin.fromClass(
  class {
    /** The entry the editor holds, once it has loaded */
    private path: string | null = null
    /** Its body as AE last read it from or wrote it to the file */
    private disk = ''
    /** Whether its record has been put back, so it may be kept */
    private restored = false
    /** Counts loads and changes on disk, so git's answer about an older one is dropped */
    private seen = 0
    private destroyed = false
    private unsubscribe: () => void
    private unsubscribeProject: () => void

    constructor(private view: EditorView) {
      const { currentFile, isLoaded, diskContent } = useEditorStore.getState()
      if (currentFile) void fetchRecord(currentFile.path)
      if (currentFile && isLoaded) {
        this.path = currentFile.path
        this.disk = diskContent
        // Switched on with an entry open: it gets back what was kept for it,
        // unless it has unsaved edits, which would be taken for a change
        if (this.holdsDisk(view.state)) {
          this.restore(currentFile.path, view.state.doc.toString())
        } else {
          this.restored = true
        }
      }
      this.publish(view.state)
      pruneRecords()
      this.unsubscribeProject = useProjectStore.subscribe((state, previous) => {
        if (state.currentProjectId !== previous.currentProjectId) pruneRecords()
      })
      this.unsubscribe = useEditorStore.subscribe((state, previous) => {
        const opening = state.currentFile?.path
        if (opening && opening !== previous.currentFile?.path) {
          void fetchRecord(opening)
        }
        const path = state.isLoaded ? state.currentFile?.path : undefined
        const sameEntry =
          previous.isLoaded && state.openGeneration === previous.openGeneration
        if (!path || !sameEntry) return
        // Follows a rename (`lib/files/rename.ts` moves the record)
        this.path = path
        if (state.diskContent === this.disk) return
        this.disk = state.diskContent
        this.keep(this.view.state)
      })
    }

    update(update: ViewUpdate) {
      const { currentFile, isLoaded, diskContent } = useEditorStore.getState()
      const path = currentFile && isLoaded ? currentFile.path : null
      const loaded = update.transactions.some(tr => tr.annotation(fileLoad))
      if (
        loaded &&
        currentFile &&
        this.path &&
        this.restored &&
        this.path !== currentFile.path
      ) {
        const record = recordOf(update.startState)
        if (record.doc === this.disk) storeRecord(this.path, record)
        else leftUnsaved.set(this.path, record)
      }
      this.path = path
      const fromDisk = update.transactions.some(tr => tr.annotation(diskChange))
      if (loaded || fromDisk) this.seen++
      if (loaded) {
        this.disk = diskContent
        this.restored = update.transactions.some(tr =>
          tr.effects.some(effect => effect.is(setAccepted))
        )
        if (path && !this.restored) {
          this.restore(path, update.state.doc.toString())
        }
      }
      if ((loaded && this.restored) || fromDisk) {
        this.acceptIfCommitted(update.state)
      }
      const changed =
        update.startState.field(changesField) !==
        update.state.field(changesField)
      if (loaded || (changed && !update.docChanged)) this.keep(update.state)
      if (changed) this.publish(update.state)
    }

    /** Puts back the record of the entry at `path` once it's read */
    private restore(path: string, content: string) {
      void fetchRecord(path).then(() => {
        if (this.destroyed || this.path !== path) return
        this.restored = true
        if (this.view.state.doc.toString() !== content) return
        const accepted = restoredAccepted(path, content)
        if (accepted) this.view.dispatch({ effects: setAccepted.of(accepted) })
        this.keep(this.view.state)
        this.acceptIfCommitted(this.view.state)
      })
    }

    /**
     * Accepts every change if the entry is committed with nothing changed
     * since (see `lib/git/committed.ts`): it came from git, or whatever
     * made it committed it, so it's settled
     */
    private acceptIfCommitted(state: EditorState) {
      const { path, seen } = this
      if (!path || state.field(changesField).accepted === null) return
      void isCommitted(path).then(committed => {
        if (!committed || this.destroyed || this.seen !== seen) return
        if (this.view.state.field(changesField).accepted === null) return
        this.view.dispatch({
          effects: setAccepted.of({ accepted: null, mine: [] }),
        })
      })
    }

    /** Keeps the open entry's record, if the editor holds what's on disk */
    private keep(state: EditorState) {
      if (this.path && this.restored && this.holdsDisk(state)) {
        storeRecord(this.path, recordOf(state))
      }
    }

    private holdsDisk(state: EditorState) {
      return state.doc.toString() === this.disk
    }

    private publish(state: EditorState) {
      useOutsideChangesStore
        .getState()
        .setParagraphs(state.field(changesField).paragraphs.length)
    }

    destroy() {
      this.destroyed = true
      this.unsubscribe()
      this.unsubscribeProject()
      useOutsideChangesStore.getState().setParagraphs(0)
    }
  }
)

const changesExtensions: Extension = [
  changesField,
  EditorView.decorations.compute([changesField], decorations),
  changesPlugin,
  acceptedHistory,
  changeTooltip,
  tooltipTheme,
]

const outsideChanges = new Compartment()

/**
 * Follows the switch. The undo history starts afresh, since it may hold
 * accepted text from before. Switched on with an entry open, the entry gets
 * back what was kept for it (`changesPlugin`)
 */
const switchPlugin = ViewPlugin.define(view => ({
  destroy: useProjectStore.subscribe((state, previous) => {
    const on = readOutsideChanges(state.globalSettings)
    if (on === readOutsideChanges(previous.globalSettings)) return
    view.dispatch({
      effects: outsideChanges.reconfigure(on ? changesExtensions : []),
    })
    clearUndoHistory(view)
  }),
}))

/**
 * What to load with an entry that has just opened, whose text on disk is
 * `content`: what was kept for it, with any change since marked. Nothing
 * while outside changes are off, or while its record is still being read,
 * when it's put back as it arrives
 */
export function changesOnLoad(
  state: EditorState,
  path: string,
  content: string
): StateEffect<unknown>[] {
  if (!state.field(changesField, false)) return []
  const accepted = restoredAccepted(path, content)
  return accepted ? [setAccepted.of(accepted)] : []
}

export function outsideChangesExtension(): Extension {
  return [
    outsideChanges.of(outsideChangesOn() ? changesExtensions : []),
    switchPlugin,
  ]
}
