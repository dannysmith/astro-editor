/**
 * Outside changes: marks the text of an entry that changed on disk, outside
 * the editor, since the writer last accepted it, so they can edit their way
 * through it, or accept or revert each change.
 *
 * `state.ts` holds the accepted text and the changes, and the commands,
 * `word-diff.ts` the prose diff, `tooltip.ts` a change's tooltip,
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
import { clearUndoHistory, fileLoad } from '../../load-document'
import { storedRecord, storeRecord } from './records'
import { outsideChangesOn, readOutsideChanges } from './settings'
import {
  type Accepted,
  acceptedHistory,
  carryMine,
  changesField,
  isCaret,
  markedSpans,
  setAccepted,
  textOf,
} from './state'
import { changeTooltip, tooltipTheme } from './tooltip'
import './outside-changes.css'

export { acceptAll, nextParagraph } from './state'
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

/** Keeps an entry's record, from what the editor holds */
function keepRecord(path: string, state: EditorState) {
  const { accepted, mine } = state.field(changesField)
  storeRecord(path, {
    doc: state.doc.toString(),
    accepted: accepted?.toString() ?? null,
    mine,
  })
}

/**
 * The accepted text to put back for an entry whose text on disk is
 * `content`. If the text changed since AE last had it, the change shows
 */
function restoredAccepted(path: string, content: string): Accepted {
  const record = storedRecord(path)
  if (!record) return { accepted: null, mine: [] }
  return {
    accepted: textOf(record.accepted ?? record.doc),
    mine: carryMine(record.mine, record.doc, content),
  }
}

/**
 * Keeps each entry's record whenever the editor holds what's on disk: when
 * an entry loads, when it's saved, when the accepted text changes but the
 * document doesn't (accepting, or undoing it), and as another entry opens
 * (the entry left is kept with the editor's text, which AE saves as it
 * switches). Closing an entry keeps nothing: unsaved edits are saved first,
 * so they're kept then, or thrown away, as when the entry is deleted. Also
 * publishes the changes for the Copyedit panel.
 */
const changesPlugin = ViewPlugin.fromClass(
  class {
    /** The entry the editor holds, once it has loaded */
    private path: string | null = null
    private unsubscribe: () => void

    constructor(private view: EditorView) {
      const { currentFile, isLoaded } = useEditorStore.getState()
      if (currentFile && isLoaded) this.path = currentFile.path
      this.publish(view.state)
      this.unsubscribe = useEditorStore.subscribe((state, previous) => {
        const path = state.isLoaded ? state.currentFile?.path : undefined
        if (!path) return
        const saved =
          previous.isDirty &&
          !state.isDirty &&
          path === previous.currentFile?.path
        if (saved) keepRecord(path, this.view.state)
        // Follows a rename (`lib/files/rename.ts` moves the record), and an
        // entry whose text was already in the editor, so nothing loaded
        this.path = path
      })
    }

    update(update: ViewUpdate) {
      const { currentFile, isLoaded, isDirty } = useEditorStore.getState()
      const path = currentFile && isLoaded ? currentFile.path : null
      const loaded = update.transactions.some(tr => tr.annotation(fileLoad))
      if (
        loaded &&
        currentFile &&
        this.path &&
        this.path !== currentFile.path
      ) {
        keepRecord(this.path, update.startState)
      }
      this.path = path
      const changed =
        update.startState.field(changesField) !==
        update.state.field(changesField)
      if (path && !isDirty && (loaded || (changed && !update.docChanged))) {
        keepRecord(path, update.state)
      }
      if (changed) this.publish(update.state)
    }

    private publish(state: EditorState) {
      useOutsideChangesStore
        .getState()
        .setParagraphs(state.field(changesField).paragraphs.length)
    }

    destroy() {
      this.unsubscribe()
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
 * back what was kept for it (when settings load after the entry has opened)
 */
const switchPlugin = ViewPlugin.define(view => ({
  destroy: useProjectStore.subscribe((state, previous) => {
    const on = readOutsideChanges(state.globalSettings)
    if (on === readOutsideChanges(previous.globalSettings)) return
    view.dispatch({
      effects: outsideChanges.reconfigure(on ? changesExtensions : []),
    })
    clearUndoHistory(view)
    const { currentFile, isLoaded, isDirty } = useEditorStore.getState()
    if (!on || !currentFile || !isLoaded || isDirty) return
    const path = currentFile.path
    view.dispatch({
      effects: setAccepted.of(
        restoredAccepted(path, view.state.doc.toString())
      ),
    })
    keepRecord(path, view.state)
  }),
}))

/**
 * The accepted text to load with text from disk: `opened` when an entry has
 * just opened, which gets back what was kept for it; `changed` when the open
 * entry changed on disk, which keeps the text from before the change as the
 * accepted text, or the accepted text it already has; `other` for anything
 * else. Nothing while outside changes are off.
 */
export function changesOnLoad(
  state: EditorState,
  load: 'opened' | 'changed' | 'other',
  path: string | undefined,
  content: string
): StateEffect<unknown>[] {
  const value = state.field(changesField, false)
  if (!value || !path || load === 'other') return []
  if (load === 'opened') {
    return [setAccepted.of(restoredAccepted(path, content))]
  }
  return [
    setAccepted.of({
      accepted: value.accepted ?? state.doc,
      mine: carryMine(value.mine, state.doc.toString(), content),
    }),
  ]
}

export function outsideChangesExtension(): Extension {
  return [
    outsideChanges.of(outsideChangesOn() ? changesExtensions : []),
    switchPlugin,
  ]
}
