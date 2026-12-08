/**
 * An entry's outside changes. Everything is worked out from two things: the
 * accepted text (the entry's text as the writer last accepted it) and the
 * writer's own spans. The changes are a diff of the accepted text against
 * the document.
 *
 * The writer's own typing is accepted as they type, so it's never marked.
 * Typing over changed text, against a changed word, where they deleted
 * changed text, or carrying on from any of those, is tracked as the writer's
 * own spans instead (a diff can't tell where in the accepted text those
 * words would go), so retyping changed text makes it the writer's. A change
 * with nothing left marked is accepted by itself. Accepting copies a
 * change's text into the accepted text; reverting copies the accepted text
 * back into the document. Undo takes back either, and keeps the accepted
 * text in step with the writer's own edits.
 *
 * The accepted text is a CodeMirror `Text`, which shares unchanged lines
 * between versions: the undo history holds a version for every edit.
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
import { diskChange } from '../../disk-sync'
import { fileLoad } from '../../load-document'
import { type DiffPart, proseDiff, WORD_CHAR } from '../../prose-diff'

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
  accepted: Text | null
  /**
   * What the writer typed in changed text, in document positions. An empty
   * span marks where they deleted changed text, so typing there is the
   * writer's too
   */
  mine: Span[]
}

export interface OutsideChanges extends Accepted {
  changes: Change[]
  /** Paragraphs (lines) with changes not yet accepted, in document order */
  paragraphs: Span[]
}

/** Sets the accepted text: when an entry opens, on accepting, and on undo */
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

/** The accepted text of a string, as `Accepted` holds it */
export const textOf = (text: string) => Text.of(text.split('\n'))

function mapSpans(spans: Span[], mapping: ChangeDesc): Span[] {
  return spans
    .map(s => ({
      from: mapping.mapPos(s.from, 1),
      to: mapping.mapPos(s.to, -1),
    }))
    .filter(s => s.to >= s.from)
}

/** Spans in order, with any that overlap or touch made one */
function mergeSpans(spans: Span[]): Span[] {
  const merged: Span[] = []
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1)
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to)
    else merged.push({ ...s })
  }
  return merged
}

/** `span` without the parts covered by `holes` (sorted) */
function subtract(span: Span, holes: Span[]): Span[] {
  const out: Span[] = []
  let from = span.from
  for (const hole of holes) {
    if (hole.to <= from || hole.from >= span.to || hole.to === hole.from) {
      continue
    }
    if (hole.from > from) out.push({ from, to: hole.from })
    from = Math.max(from, hole.to)
  }
  if (from < span.to) out.push({ from, to: span.to })
  return out
}

/**
 * The changes in a diff. Text that was only added is split after each blank
 * line, so each inserted paragraph can be accepted or removed on its own
 */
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

function splitInserted(changes: Change[], doc: Text): Change[] {
  return changes.flatMap(c => {
    if (c.acceptedFrom !== c.acceptedTo) return [c]
    const pieces: Change[] = []
    let from = c.from
    for (const blank of doc.sliceString(c.from, c.to).matchAll(/\n{2,}/g)) {
      const end = c.from + blank.index + blank[0].length
      if (end === c.to) break
      pieces.push({ ...c, from, to: end })
      from = end
    }
    pieces.push({ ...c, from, to: c.to })
    return pieces
  })
}

/** The changes that turn the document back into the accepted text */
function toAccepted(changes: Change[], accepted: Text, docLength: number) {
  return ChangeSet.of(
    changes.map(c => ({
      from: c.from,
      to: c.to,
      insert: accepted.sliceString(c.acceptedFrom, c.acceptedTo),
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
export function isCaret(change: Change, accepted: Text, doc: Text): boolean {
  return (
    doc.sliceString(change.from, change.to).trim() === '' &&
    accepted.sliceString(change.acceptedFrom, change.acceptedTo).trim() !== ''
  )
}

function hasMarks(change: Change, accepted: Text, doc: Text, mine: Span[]) {
  return (
    isCaret(change, accepted, doc) || markedSpans(doc, change, mine).length > 0
  )
}

/**
 * Lines with marked text or a caret. A caret on an empty line (the last
 * paragraph was removed, say) counts for the nearest line with text.
 */
function markedParagraphs(
  doc: Text,
  accepted: Text,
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
 * marked are accepted by themselves: the writer has retyped or deleted every
 * changed word in them, or they're only whitespace.
 */
function findChanges(
  given: Text | null,
  doc: Text,
  mine: Span[]
): OutsideChanges {
  if (given === null) return NONE
  const text = doc.toString()
  const diff = (from: Text) => {
    const fromText = from.toString()
    if (fromText === text) return null
    return splitInserted(changesOf(proseDiff(fromText, text)), doc)
  }
  let accepted = given
  let changes = diff(accepted)
  if (!changes) return NONE
  const done = changes.filter(c => !hasMarks(c, given, doc, mine))
  if (done.length > 0) {
    // From the end, so earlier positions in the accepted text stay valid
    for (const c of done.reverse()) {
      accepted = accepted.replace(
        c.acceptedFrom,
        c.acceptedTo,
        doc.slice(c.from, c.to)
      )
    }
    changes = diff(accepted)
    if (!changes) return NONE
  }
  const paragraphs = markedParagraphs(doc, accepted, changes, mine)
  return { accepted, mine, changes, paragraphs }
}

/** Whether `text` typed at `pos`, against a change, joins a word of it */
function joinsWord(doc: Text, change: Change, pos: number, text: string) {
  if (pos === change.from) {
    return (
      WORD_CHAR.test(text.slice(-1)) &&
      WORD_CHAR.test(doc.sliceString(pos, pos + 1))
    )
  }
  return (
    pos === change.to &&
    WORD_CHAR.test(text.slice(0, 1)) &&
    WORD_CHAR.test(doc.sliceString(pos - 1, pos))
  )
}

export const changesField = StateField.define<OutsideChanges>({
  create: () => NONE,
  update(value, tr) {
    let set: Accepted | undefined
    for (const effect of tr.effects) {
      if (effect.is(setAccepted)) set = effect.value
    }
    if (set) return findChanges(set.accepted, tr.state.doc, set.mine)
    // A change on disk: the text from before it is the accepted text, unless
    // there is one already, so changes in a row add up. The writer's spans
    // follow it, without what it wrote over, which is marked
    if (tr.annotation(diskChange)) {
      const written: Span[] = []
      tr.changes.iterChangedRanges((_fromA, _toA, from, to) => {
        written.push({ from, to })
      })
      const mine = mapSpans(value.mine, tr.changes).flatMap(s =>
        subtract(s, written)
      )
      const accepted = value.accepted ?? tr.startState.doc
      return findChanges(accepted, tr.state.doc, mine)
    }
    if (value.accepted === null || !tr.docChanged) return value
    // A load that brings no accepted text of its own
    if (tr.annotation(fileLoad)) return NONE

    const mine = mapSpans(value.mine, tr.changes)
    let { accepted } = value
    if (!tr.annotation(changeAction)) {
      // An edit that deletes or replaces changed text, types against a
      // changed word, or carries on from the writer's own, makes the new
      // words the writer's, and only its deletion of text the accepted text
      // shares reaches it. Everything else is accepted, so it's never marked
      const startDoc = tr.startState.doc
      const toApply: ChangeSpec[] = []
      tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
        const typed = inserted.toString()
        const becomesMine =
          value.changes.some(
            c =>
              (fromA < c.to && toA > c.from) ||
              (fromA === toA &&
                c.to > c.from &&
                joinsWord(startDoc, c, fromA, typed))
          ) || value.mine.some(s => fromA <= s.to && toA >= s.from)
        if (becomesMine) {
          mine.push({ from: fromB, to: toB })
          if (toA > fromA) toApply.push({ from: fromA, to: toA })
        } else {
          toApply.push({ from: fromA, to: toA, insert: inserted })
        }
      })
      const length = startDoc.length
      accepted = ChangeSet.of(toApply, length)
        .map(toAccepted(value.changes, accepted, length))
        .apply(accepted)
    }
    return findChanges(accepted, tr.state.doc, mergeSpans(mine))
  },
})

/**
 * The writer's spans carried from an entry's text as AE last had it to its
 * text on disk when it opens: mapped through the change, and cut where the
 * outside change wrote, so its words are marked even inside the writer's
 */
export function carryMine(mine: Span[], before: string, after: string): Span[] {
  if (mine.length === 0 || before === after) return mine
  const changes = changesOf(proseDiff(before, after))
  const mapping = ChangeSet.of(
    changes.map(c => ({
      from: c.acceptedFrom,
      to: c.acceptedTo,
      insert: after.slice(c.from, c.to),
    })),
    before.length
  )
  const written = changes.filter(c => c.to > c.from)
  return mapSpans(mine, mapping).flatMap(s => subtract(s, written))
}

/**
 * The change marked at `pos`, as the pointer finds it, and the marked text
 * the pointer is on. A caret has no width, so it counts from a character
 * either side, unless that character is marked
 */
export function changeAt(
  state: EditorState,
  pos: number,
  side: -1 | 1
): { change: Change; span: Span } | undefined {
  const { accepted, changes, mine } = state.field(changesField)
  if (accepted === null) return undefined
  const carets: Change[] = []
  for (const change of changes) {
    if (isCaret(change, accepted, state.doc)) {
      carets.push(change)
      continue
    }
    const span = markedSpans(state.doc, change, mine).find(
      s =>
        (side < 0 ? s.from < pos : s.from <= pos) &&
        (side > 0 ? pos < s.to : pos <= s.to)
    )
    if (span) return { change, span }
  }
  const caret = carets.find(change => Math.abs(pos - change.from) <= 1)
  return caret && { change: caret, span: { from: caret.from, to: caret.from } }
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
      accepted: accepted.replace(
        change.acceptedFrom,
        change.acceptedTo,
        view.state.doc.slice(change.from, change.to)
      ),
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
      insert: accepted.sliceString(change.acceptedFrom, change.acceptedTo),
    },
    userEvent: 'input',
  })
}

/**
 * Moves the cursor to the first mark in the next paragraph with changes,
 * wrapping at the end
 */
export function nextParagraph(view: EditorView): boolean {
  const { accepted, changes, mine, paragraphs } = view.state.field(changesField)
  if (accepted === null || paragraphs.length === 0) return false
  const { doc } = view.state
  const line = doc.lineAt(view.state.selection.main.head)
  const next = paragraphs.find(p => p.from > line.from) ?? paragraphs[0]!
  const marks = changes.flatMap(c =>
    isCaret(c, accepted, doc)
      ? [c.from]
      : markedSpans(doc, c, mine).map(s => s.from)
  )
  // A caret counted for this paragraph from an empty line sits outside it
  const inside = marks.filter(pos => pos >= next.from && pos <= next.to)
  const anchor = inside.length > 0 ? Math.min(...inside) : next.from
  view.dispatch({ selection: { anchor }, scrollIntoView: true })
  view.focus()
  return true
}

/** Accepts every change */
export function acceptAll(view: EditorView): boolean {
  if (view.state.field(changesField).accepted === null) return false
  act(view, { effects: setAccepted.of({ accepted: null, mine: [] }) })
  view.focus()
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
    tr.docChanged &&
    !tr.annotation(fileLoad) &&
    !tr.annotation(diskChange) &&
    before.accepted !== null
  if (!edit && !fromHistory && !tr.annotation(changeAction)) return []
  return [setAccepted.of({ accepted: before.accepted, mine: before.mine })]
})
