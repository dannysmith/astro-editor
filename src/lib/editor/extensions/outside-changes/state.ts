/**
 * An entry's outside changes. The only state is the accepted text: the
 * entry's text as the writer last accepted it. The changes are a diff of the
 * accepted text against the document.
 *
 * The writer's own typing is accepted as they type, so it's never marked.
 * Typing over or in place of changed text, and carrying on from there, is
 * tracked as the writer's own spans instead (a diff can't tell where in the
 * accepted text those words would go), so retyping changed text makes it
 * theirs. A change with nothing left marked is accepted by itself.
 * Accepting copies a change's text into the accepted text; reverting copies
 * the accepted text back into the document. Undo takes back either, and
 * keeps the accepted text in step with the writer's own edits.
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
  /** Where it is in the accepted text. Empty for text that was only added */
  acceptedFrom: number
  acceptedTo: number
}

/** What everything else is worked out from */
export interface Accepted {
  /** The text as the writer last accepted it, or null when nothing changed */
  accepted: string | null
  /** What the writer typed in changed text, in document positions */
  mine: Span[]
}

export interface OutsideChanges extends Accepted {
  changes: Change[]
  /** Paragraphs (lines) with changes not yet accepted, in document order */
  paragraphs: Span[]
}

/** Sets the accepted text: when an entry loads, on accepting, and on undo */
export const setAccepted = StateEffect.define<Accepted>({
  map: ({ accepted, mine }, mapping) => ({
    accepted,
    mine: mapSpans(mine, mapping),
  }),
})

/** Marks accepting or reverting a change */
const changeAction = Annotation.define<boolean>()

const NONE: OutsideChanges = {
  accepted: null,
  mine: [],
  changes: [],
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
  let acceptedPos = 0
  for (const { type, text } of parts) {
    if (type === 'same') {
      current = null
      pos += text.length
      acceptedPos += text.length
      continue
    }
    if (!current) {
      current = {
        from: pos,
        to: pos,
        acceptedFrom: acceptedPos,
        acceptedTo: acceptedPos,
      }
      changes.push(current)
    }
    if (type === 'added') current.to = pos += text.length
    else current.acceptedTo = acceptedPos += text.length
  }
  return changes
}

/** The changes that turn the document back into the accepted text */
function toAccepted(changes: Change[], accepted: string, docLength: number) {
  return ChangeSet.of(
    changes.map(c => ({
      from: c.from,
      to: c.to,
      insert: accepted.slice(c.acceptedFrom, c.acceptedTo),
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
export function isCaret(change: Change, accepted: string, doc: Text): boolean {
  return (
    doc.sliceString(change.from, change.to).trim() === '' &&
    accepted.slice(change.acceptedFrom, change.acceptedTo).trim() !== ''
  )
}

/** Whether a change has anything left to accept */
function isOpen(change: Change, accepted: string, doc: Text, mine: Span[]) {
  return (
    isCaret(change, accepted, doc) || markedSpans(doc, change, mine).length > 0
  )
}

/**
 * Lines with marked text or a caret. A caret on an empty line (the last
 * paragraph was removed, say) counts for the nearest line with text.
 */
function openParagraphs(
  doc: Text,
  accepted: string,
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
    if (isCaret(change, accepted, doc)) touch(change.from, change.from)
    for (const s of markedSpans(doc, change, mine)) touch(s.from, s.to)
  }
  return [...lines.values()].sort((a, b) => a.from - b.from)
}

/**
 * The outside changes in `doc` since `accepted`. Changes with nothing left
 * marked are accepted: the writer has retyped or deleted every changed word
 * in them, or they're only whitespace.
 */
function findChanges(
  accepted: string | null,
  doc: Text,
  mine: Span[]
): OutsideChanges {
  const text = doc.toString()
  if (accepted === null || accepted === text) return NONE
  let changes = changesOf(proseDiff(accepted, text))
  const done = changes.filter(c => !isOpen(c, accepted, doc, mine))
  if (done.length === 0) {
    const paragraphs = openParagraphs(doc, accepted, changes, mine)
    return { accepted, mine, changes, paragraphs }
  }
  // From the end, so earlier positions in the accepted text stay valid
  let settled = accepted
  for (const c of done.reverse()) {
    settled =
      settled.slice(0, c.acceptedFrom) +
      doc.sliceString(c.from, c.to) +
      settled.slice(c.acceptedTo)
  }
  if (settled === text) return NONE
  changes = changesOf(proseDiff(settled, text))
  const paragraphs = openParagraphs(doc, settled, changes, mine)
  return { accepted: settled, mine, changes, paragraphs }
}

export const changesField = StateField.define<OutsideChanges>({
  create: () => NONE,
  update(value, tr) {
    let set: Accepted | undefined
    for (const effect of tr.effects) {
      if (effect.is(setAccepted)) set = effect.value
    }
    if (set) return findChanges(set.accepted, tr.state.doc, set.mine)
    if (value.accepted === null || !tr.docChanged) return value
    // A load that brings no accepted text of its own
    if (tr.annotation(fileLoad)) return NONE

    const mine = mapSpans(value.mine, tr.changes)
    let { accepted } = value
    if (!tr.annotation(changeAction)) {
      // Typing over or in place of changed text, or carrying on from the
      // writer's own, makes the new words theirs. Only the deletion of text
      // the accepted text shares reaches it. Everything else is accepted,
      // so it's never marked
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
      accepted = ChangeSet.of(toApply, length)
        .map(toAccepted(value.changes, accepted, length))
        .apply(Text.of(accepted.split('\n')))
        .toString()
    }
    mine.sort((a, b) => a.from - b.from)
    return findChanges(accepted, tr.state.doc, mine)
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
      from: c.acceptedFrom,
      to: c.acceptedTo,
      insert: after.slice(c.from, c.to),
    })),
    before.length
  )
  const written = changesOf(parts).filter(c => c.to > c.from)
  return mapSpans(mine, changes).flatMap(s => subtract(s, written))
}

/**
 * The change marked at `pos`, as the pointer finds it. A caret has no width,
 * so it counts from a character either side
 */
export function changeAt(
  state: EditorState,
  pos: number,
  side: -1 | 1
): Change | undefined {
  const { accepted, changes, mine } = state.field(changesField)
  if (accepted === null) return undefined
  return changes.find(change =>
    isCaret(change, accepted, state.doc)
      ? Math.abs(pos - change.from) <= 1
      : markedSpans(state.doc, change, mine).some(
          s =>
            (side < 0 ? s.from < pos : s.from <= pos) &&
            (side > 0 ? pos < s.to : pos <= s.to)
        )
  )
}

/**
 * Dispatches accepting or reverting: its own step in the undo history,
 * closing the change's tooltip
 */
function act(view: EditorView, spec: TransactionSpec) {
  view.dispatch(spec, {
    annotations: [changeAction.of(true), isolateHistory.of('full')],
    effects: closeHoverTooltips,
  })
}

/** Accepts a change: its text goes into the accepted text */
export function acceptChange(view: EditorView, change: Change) {
  const { accepted, mine } = view.state.field(changesField)
  if (accepted === null) return
  act(view, {
    effects: setAccepted.of({
      accepted:
        accepted.slice(0, change.acceptedFrom) +
        view.state.sliceDoc(change.from, change.to) +
        accepted.slice(change.acceptedTo),
      mine,
    }),
  })
}

/**
 * Reverts a change: the accepted text goes back into the document, as the
 * tooltip shows it, including over anything the writer retyped in it
 */
export function revertChange(view: EditorView, change: Change) {
  const { accepted } = view.state.field(changesField)
  if (accepted === null) return
  act(view, {
    changes: {
      from: change.from,
      to: change.to,
      insert: accepted.slice(change.acceptedFrom, change.acceptedTo),
    },
    userEvent: 'input',
  })
}

/** Moves the cursor to the next paragraph with changes, wrapping at the end */
export function nextParagraph(view: EditorView): boolean {
  const { paragraphs } = view.state.field(changesField)
  if (paragraphs.length === 0) return false
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  const next = paragraphs.find(p => p.from > line.from) ?? paragraphs[0]!
  view.dispatch({ selection: { anchor: next.from }, scrollIntoView: true })
  view.focus()
  return true
}

/** Accepts every change */
export function acceptAll(view: EditorView): boolean {
  if (view.state.field(changesField).accepted === null) return false
  act(view, { effects: setAccepted.of({ accepted: null, mine: [] }) })
  return true
}

/**
 * Keeps the accepted text in step with undo: undoing an edit, accepting or
 * reverting puts it back as it was before, and redo as it was before the
 * undo. Without this, undoing typing over a changed word would bring the
 * word back as the writer's
 */
export const acceptedHistory = invertedEffects.of(tr => {
  const before = tr.startState.field(changesField)
  const fromHistory =
    (tr.isUserEvent('undo') || tr.isUserEvent('redo')) &&
    tr.effects.some(effect => effect.is(setAccepted))
  const edit =
    tr.docChanged && !tr.annotation(fileLoad) && before.accepted !== null
  if (!edit && !fromHistory && !tr.annotation(changeAction)) return []
  return [setAccepted.of({ accepted: before.accepted, mine: before.mine })]
})
