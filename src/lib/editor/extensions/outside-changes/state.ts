/**
 * The review of an entry's outside changes. The only state is the baseline:
 * the text as the writer last reviewed it. Everything marked is derived from
 * a diff of the baseline against the document.
 *
 * The writer's own typing goes into the baseline too, so it's never marked.
 * Typing over or in place of changed text, and carrying on from there, is
 * tracked as the writer's own spans instead (a diff can't tell where in the
 * baseline those words would go), so retyping changed text makes it theirs.
 * A change with nothing left to review in its paragraphs goes into the
 * baseline by itself. Accepting copies a change's text into the baseline;
 * reverting copies the baseline's text into the document. Undo takes back
 * either.
 */

import { invertedEffects, isolateHistory } from '@codemirror/commands'
import {
  Annotation,
  type ChangeDesc,
  ChangeSet,
  type ChangeSpec,
  type EditorState,
  StateEffect,
  StateField,
  Text,
  type TransactionSpec,
} from '@codemirror/state'
import { closeHoverTooltips, type EditorView } from '@codemirror/view'
import { fileLoad } from '../../load-document'
import { type DiffPart, proseDiff } from './word-diff'

export interface Span {
  from: number
  to: number
}

/** A run of the diff that isn't the same in both texts */
export interface Change {
  /** Where it is in the document. Empty for text that was only removed */
  from: number
  to: number
  /** Where it is in the baseline. Empty for text that was only added */
  baseFrom: number
  baseTo: number
}

export interface ReviewState {
  /** The text as the writer last reviewed it, or null for nothing to review */
  baseline: string | null
  changes: Change[]
  /** What the writer typed in changed text, in document positions */
  mine: Span[]
  /** Paragraphs (lines) with something left to review, in document order */
  paragraphs: Span[]
}

export interface Review {
  baseline: string | null
  mine: Span[]
}

/** Sets the whole review: when an entry loads, on accepting, and on undo */
export const setReview = StateEffect.define<Review>({
  map: ({ baseline, mine }, mapping) => ({
    baseline,
    mine: mapSpans(mine, mapping),
  }),
})

/** Marks accepting or reverting, which undo takes back */
const reviewAction = Annotation.define<boolean>()

const EMPTY: ReviewState = {
  baseline: null,
  changes: [],
  mine: [],
  paragraphs: [],
}

function mapSpans(spans: Span[], mapping: ChangeDesc): Span[] {
  return spans
    .map(s => ({
      from: mapping.mapPos(s.from, 1),
      to: mapping.mapPos(s.to, -1),
    }))
    .filter(s => s.to > s.from)
}

/** `span` without the parts covered by `holes` (sorted) */
function subtract(span: Span, holes: Span[]): Span[] {
  const out: Span[] = []
  let from = span.from
  for (const hole of holes) {
    if (hole.to <= from || hole.from >= span.to) continue
    if (hole.from > from) out.push({ from, to: hole.from })
    from = Math.max(from, hole.to)
  }
  if (from < span.to) out.push({ from, to: span.to })
  return out
}

function changesOf(parts: DiffPart[]): Change[] {
  const changes: Change[] = []
  let current: Change | null = null
  let pos = 0
  let base = 0
  for (const { type, text } of parts) {
    if (type === 'same') {
      current = null
      pos += text.length
      base += text.length
      continue
    }
    if (!current) {
      current = { from: pos, to: pos, baseFrom: base, baseTo: base }
      changes.push(current)
    }
    if (type === 'added') current.to = pos += text.length
    else current.baseTo = base += text.length
  }
  return changes
}

/** The changes that turn the document back into the baseline */
function toBaseline(changes: Change[], baseline: string, docLength: number) {
  return ChangeSet.of(
    changes.map(c => ({
      from: c.from,
      to: c.to,
      insert: baseline.slice(c.baseFrom, c.baseTo),
    })),
    docLength
  )
}

/**
 * A change's text to mark: without the writer's own spans, split at line
 * breaks, and without whitespace at either end
 */
export function markedSpans(doc: Text, change: Change, mine: Span[]): Span[] {
  const out: Span[] = []
  for (const piece of subtract(change, mine)) {
    let start = piece.from
    for (const segment of doc.sliceString(piece.from, piece.to).split('\n')) {
      const lead = segment.length - segment.trimStart().length
      const length = segment.trim().length
      if (length) out.push({ from: start + lead, to: start + lead + length })
      start += segment.length + 1
    }
  }
  return out
}

/**
 * Text that was removed, or replaced only by whitespace, shows as a caret,
 * unless it was whitespace itself
 */
export function isCaret(change: Change, baseline: string, doc: Text): boolean {
  return (
    doc.sliceString(change.from, change.to).trim() === '' &&
    baseline.slice(change.baseFrom, change.baseTo).trim() !== ''
  )
}

/** Whether a change has anything left to review */
function isOpen(change: Change, baseline: string, doc: Text, mine: Span[]) {
  return (
    isCaret(change, baseline, doc) || markedSpans(doc, change, mine).length > 0
  )
}

/**
 * Lines with marked text or a caret. A caret on an empty line (the agent
 * removed the last paragraph, say) counts for the nearest line with text.
 */
function openParagraphs(
  doc: Text,
  baseline: string,
  changes: Change[],
  mine: Span[]
): Span[] {
  const lines = new Map<number, Span>()
  const touch = (from: number, to: number) => {
    for (let pos = from; pos <= to;) {
      let line = doc.lineAt(pos)
      for (let n = line.number; line.length === 0 && n > 1;) {
        line = doc.line(--n)
      }
      for (let n = line.number; line.length === 0 && n < doc.lines;) {
        line = doc.line(++n)
      }
      lines.set(line.from, { from: line.from, to: line.to })
      pos = doc.lineAt(pos).to + 1
    }
  }
  for (const change of changes) {
    if (isCaret(change, baseline, doc)) touch(change.from, change.from)
    for (const s of markedSpans(doc, change, mine)) touch(s.from, s.to)
  }
  return [...lines.values()].sort((a, b) => a.from - b.from)
}

/**
 * The review of `doc` against `baseline`. Changes with nothing left to
 * review go into the baseline: the writer has retyped or deleted every
 * changed word in them, or they're only whitespace.
 */
function review(reviewed: string | null, doc: Text, mine: Span[]): ReviewState {
  const text = doc.toString()
  if (reviewed === null || reviewed === text) return EMPTY
  let baseline = reviewed
  let changes = changesOf(proseDiff(baseline, text))
  const done = changes.filter(c => !isOpen(c, reviewed, doc, mine))
  if (done.length > 0) {
    // From the end, so earlier baseline positions stay valid
    for (const c of done.reverse()) {
      baseline =
        baseline.slice(0, c.baseFrom) +
        doc.sliceString(c.from, c.to) +
        baseline.slice(c.baseTo)
    }
    if (baseline === text) return EMPTY
    changes = changesOf(proseDiff(baseline, text))
  }
  const paragraphs = openParagraphs(doc, baseline, changes, mine)
  return { baseline, changes, mine, paragraphs }
}

export const reviewField = StateField.define<ReviewState>({
  create: () => EMPTY,
  update(value, tr) {
    let set: Review | undefined
    for (const effect of tr.effects)
      if (effect.is(setReview)) set = effect.value
    if (set) return review(set.baseline, tr.state.doc, set.mine)
    if (value.baseline === null || !tr.docChanged) return value
    // A load that brings no review of its own
    if (tr.annotation(fileLoad)) return EMPTY

    const mine = mapSpans(value.mine, tr.changes)
    let { baseline } = value
    if (!tr.annotation(reviewAction)) {
      // Typing over or in place of changed text, or carrying on from the
      // writer's own, makes the new words theirs. Only the deletion of text
      // the baseline shares reaches it. Everything else goes into the
      // baseline, so it's never marked
      const toApply: ChangeSpec[] = []
      tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
        const theirs =
          value.changes.some(c =>
            c.from === c.to
              ? fromA <= c.from && toA >= c.from
              : fromA < c.to && toA > c.from
          ) || value.mine.some(s => fromA <= s.to && toA >= s.from)
        if (theirs) {
          if (toB > fromB) mine.push({ from: fromB, to: toB })
          if (toA > fromA) toApply.push({ from: fromA, to: toA })
        } else {
          toApply.push({ from: fromA, to: toA, insert: inserted })
        }
      })
      const length = tr.startState.doc.length
      baseline = ChangeSet.of(toApply, length)
        .map(toBaseline(value.changes, baseline, length))
        .apply(Text.of(baseline.split('\n')))
        .toString()
    }
    mine.sort((a, b) => a.from - b.from)
    return review(baseline, tr.state.doc, mine)
  },
})

/**
 * The writer's spans carried from one text of an entry to the next, as it
 * changes outside the editor: mapped through the change, and cut where the
 * outside change wrote, so its words are marked even inside the writer's
 */
export function carryMine(mine: Span[], before: string, after: string): Span[] {
  if (mine.length === 0 || before === after) return mine
  const parts = proseDiff(before, after)
  const changes = ChangeSet.of(
    changesOf(parts).map(c => ({
      from: c.baseFrom,
      to: c.baseTo,
      insert: after.slice(c.from, c.to),
    })),
    before.length
  )
  const written = changesOf(parts).filter(c => c.to > c.from)
  return mapSpans(mine, changes).flatMap(s => subtract(s, written))
}

/** The change marked at `pos`, as the pointer finds it */
export function changeAt(
  state: EditorState,
  pos: number,
  side: -1 | 1
): Change | undefined {
  const { baseline, changes, mine } = state.field(reviewField)
  if (baseline === null) return undefined
  return changes.find(change =>
    isCaret(change, baseline, state.doc)
      ? pos === change.from
      : markedSpans(state.doc, change, mine).some(
          s =>
            (side < 0 ? s.from < pos : s.from <= pos) &&
            (side > 0 ? pos < s.to : pos <= s.to)
        )
  )
}

/**
 * Dispatches a review action: its own step in the undo history, closing the
 * change's tooltip
 */
function act(view: EditorView, spec: TransactionSpec) {
  view.dispatch(spec, {
    annotations: [reviewAction.of(true), isolateHistory.of('full')],
    effects: closeHoverTooltips,
  })
}

/** Keeps a change: its text goes into the baseline */
export function acceptChange(view: EditorView, change: Change) {
  const { baseline, mine } = view.state.field(reviewField)
  if (baseline === null) return
  act(view, {
    effects: setReview.of({
      baseline:
        baseline.slice(0, change.baseFrom) +
        view.state.sliceDoc(change.from, change.to) +
        baseline.slice(change.baseTo),
      mine,
    }),
  })
}

/** Takes a change back: the baseline's text goes into the document */
export function revertChange(view: EditorView, change: Change) {
  const { baseline } = view.state.field(reviewField)
  if (baseline === null) return
  act(view, {
    changes: {
      from: change.from,
      to: change.to,
      insert: baseline.slice(change.baseFrom, change.baseTo),
    },
    userEvent: 'input',
  })
}

/** Moves the cursor to the next paragraph to review, wrapping at the end */
export function nextParagraph(view: EditorView): boolean {
  const { paragraphs } = view.state.field(reviewField)
  if (paragraphs.length === 0) return false
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  const next = paragraphs.find(p => p.from > line.from) ?? paragraphs[0]!
  view.dispatch({ selection: { anchor: next.from }, scrollIntoView: true })
  view.focus()
  return true
}

/** Marks everything reviewed */
export function acceptAll(view: EditorView): boolean {
  if (view.state.field(reviewField).baseline === null) return false
  act(view, { effects: setReview.of({ baseline: null, mine: [] }) })
  return true
}

/**
 * Undo puts the review back as it was before a review action, and redo as it
 * was before the undo
 */
export const undoReview = invertedEffects.of(tr => {
  const fromHistory =
    (tr.isUserEvent('undo') || tr.isUserEvent('redo')) &&
    tr.effects.some(effect => effect.is(setReview))
  if (!tr.annotation(reviewAction) && !fromHistory) return []
  const { baseline, mine } = tr.startState.field(reviewField)
  return [setReview.of({ baseline, mine })]
})
