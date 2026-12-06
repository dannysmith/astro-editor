/**
 * Outside changes: marks text that changed outside the editor (an agent, VS
 * Code, a sync) since the writer last reviewed it, so they can edit their way
 * through it, or accept or revert each change.
 *
 * `state.ts` holds the review and its commands, `word-diff.ts` the prose
 * diff, `tooltip.ts` a change's tooltip, `records.ts` what's kept between
 * sessions, and `settings.ts` the switch. This file shows the review in the
 * editor, keeps it, and publishes it for the Copyedit panel. Switched off,
 * all of it leaves the editor.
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
import { fileLoad } from '../../load-document'
import { storedReview, storeReview } from './records'
import { outsideChangesOn, readOutsideChanges } from './settings'
import {
  carryMine,
  isCaret,
  markedSpans,
  type Review,
  reviewField,
  setReview,
  undoReview,
} from './state'
import { changeTooltip, tooltipTheme } from './tooltip'
import './outside-changes.css'

export { acceptAll, nextParagraph } from './state'
export { readOutsideChanges, setOutsideChanges } from './settings'

/** Where text was removed: a proofreader's caret */
class CaretWidget extends WidgetType {
  override eq() {
    return true
  }
  toDOM() {
    const span = document.createElement('span')
    span.className = 'cm-review-removed'
    return span
  }
}

const addedMark = Decoration.mark({ class: 'cm-review-added' })
const caret = Decoration.widget({ widget: new CaretWidget(), side: 1 })
const paragraphLine = Decoration.line({ class: 'cm-review-line' })

function decorations(state: EditorState): DecorationSet {
  const { baseline, changes, mine, paragraphs } = state.field(reviewField)
  if (baseline === null) return Decoration.none
  const ranges: Range<Decoration>[] = []
  for (const change of changes) {
    if (isCaret(change, baseline, state.doc)) {
      ranges.push(caret.range(change.from))
    }
    for (const s of markedSpans(state.doc, change, mine)) {
      ranges.push(addedMark.range(s.from, s.to))
    }
  }
  for (const p of paragraphs) ranges.push(paragraphLine.range(p.from))
  return Decoration.set(ranges, true)
}

/** Keeps an entry's text and review, as the editor holds it */
function keep(path: string, state: EditorState) {
  const { baseline, mine } = state.field(reviewField)
  storeReview(path, state.doc.toString(), { baseline, mine })
}

/**
 * The review to put back for an entry whose text on disk is `content`. If
 * the text changed since AE last had it, the change shows
 */
function restoredReview(path: string, content: string): Review {
  const stored = storedReview(path)
  if (!stored) return { baseline: null, mine: [] }
  return {
    baseline: stored.review.baseline ?? stored.doc,
    mine: carryMine(stored.review.mine, stored.doc, content),
  }
}

/**
 * Keeps each entry's review whenever the editor holds what's on disk: when
 * an entry loads, when it's saved, when accepting leaves the text as it was,
 * and as another entry opens (the one left is saved with what the editor
 * holds). Also publishes the review for the Copyedit panel.
 */
const reviewPlugin = ViewPlugin.fromClass(
  class {
    /** The entry the editor holds, once it has loaded */
    private path: string | null = null
    private unsubscribe: () => void

    constructor(private view: EditorView) {
      const { currentFile, isLoaded } = useEditorStore.getState()
      if (currentFile && isLoaded) this.path = currentFile.path
      this.publish(view.state)
      this.unsubscribe = useEditorStore.subscribe((state, previous) => {
        const saved =
          previous.isDirty &&
          !state.isDirty &&
          state.currentFile?.path === previous.currentFile?.path
        if (saved && this.path) keep(this.path, this.view.state)
      })
    }

    update(update: ViewUpdate) {
      const { currentFile, isLoaded, isDirty } = useEditorStore.getState()
      const path = currentFile && isLoaded ? currentFile.path : null
      const loaded = update.transactions.some(tr => tr.annotation(fileLoad))
      if (loaded && this.path && this.path !== path) {
        keep(this.path, update.startState)
      }
      this.path = path
      const changed =
        update.startState.field(reviewField) !== update.state.field(reviewField)
      if (path && !isDirty && (loaded || (changed && !update.docChanged))) {
        keep(path, update.state)
      }
      if (changed) this.publish(update.state)
    }

    private publish(state: EditorState) {
      useOutsideChangesStore
        .getState()
        .setParagraphs(state.field(reviewField).paragraphs.length)
    }

    destroy() {
      this.unsubscribe()
      useOutsideChangesStore.getState().setParagraphs(0)
    }
  }
)

const reviewExtensions: Extension = [
  reviewField,
  EditorView.decorations.compute([reviewField], decorations),
  reviewPlugin,
  undoReview,
  changeTooltip,
  tooltipTheme,
]

const outsideChanges = new Compartment()

/**
 * Follows the switch. Switched on with an entry open, the entry gets back
 * what was kept for it (when settings load after the entry has opened)
 */
const switchPlugin = ViewPlugin.define(view => ({
  destroy: useProjectStore.subscribe((state, previous) => {
    const on = readOutsideChanges(state.globalSettings)
    if (on === readOutsideChanges(previous.globalSettings)) return
    view.dispatch({
      effects: outsideChanges.reconfigure(on ? reviewExtensions : []),
    })
    const { currentFile, isLoaded, isDirty } = useEditorStore.getState()
    if (!on || !currentFile || !isLoaded || isDirty) return
    const path = currentFile.path
    view.dispatch({
      effects: setReview.of(restoredReview(path, view.state.doc.toString())),
    })
    keep(path, view.state)
  }),
}))

/**
 * The review to load with text from disk: `opened` when an entry has just
 * opened, which gets its kept review back; `changed` when the open entry
 * changed on disk, which keeps the text from before the change as the
 * baseline until the writer has reviewed it; `other` for anything else.
 * Nothing while outside changes are off.
 */
export function reviewOnLoad(
  state: EditorState,
  load: 'opened' | 'changed' | 'other',
  path: string | undefined,
  content: string
): StateEffect<unknown>[] {
  const value = state.field(reviewField, false)
  if (!value || !path || load === 'other') return []
  if (load === 'opened') return [setReview.of(restoredReview(path, content))]
  const before = state.doc.toString()
  return [
    setReview.of({
      baseline: value.baseline ?? before,
      mine: carryMine(value.mine, before, content),
    }),
  ]
}

export function outsideChangesExtension(): Extension {
  return [
    outsideChanges.of(outsideChangesOn() ? reviewExtensions : []),
    switchPlugin,
  ]
}
