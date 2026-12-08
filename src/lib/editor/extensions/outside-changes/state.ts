/**
 * An entry's outside changes: where the document differs from the accepted
 * text (the entry as the writer last accepted it), each kept with the
 * accepted text it replaced. The accepted text is the document with those
 * put back.
 *
 * A diff is needed only for what AE can't see happen: a change on disk (from
 * the merge, `lib/editor/disk-sync.ts`), an entry opening whose file changed
 * since its record (`fromRecord`), and an undo whose kept changes no longer
 * fit the document. Otherwise the changes follow each transaction:
 *
 * - A change on disk adds what it changed, merged with any change it touches.
 * - The writer's edits: typing at a change's edge, or anywhere else outside
 *   one, goes into the accepted text, so it's never marked and Revert leaves
 *   it alone, unless it carries on from the writer's own text at that edge.
 *   An edit inside a change stays in it, as the writer's own
 *   (`mine`), which isn't marked, and one across a change's edge stretches
 *   the change over it. An edit that replaces or deletes the whole of a
 *   change accepts it.
 * - A change with nothing left marked (all the writer's own, or only
 *   whitespace) is accepted, and one whose text is its accepted text again
 *   goes.
 *
 * Accepting a change drops it, so its text stays; reverting puts its
 * accepted text back. Undo puts back the changes as they were before.
 *
 * The accepted text is a CodeMirror `Text`, which shares unchanged lines
 * between versions: the undo history holds a version for every edit.
 */

import { invertedEffects, isolateHistory } from '@codemirror/commands'
import {
  Annotation,
  type ChangeDesc,
  ChangeSet,
  EditorState,
  StateEffect,
  StateField,
  Text,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import { closeHoverTooltips, type EditorView } from '@codemirror/view'
import { diskChange } from '../../disk-sync'
import { fileLoad } from '../../load-document'
import { type DiffPart, proseChanges, proseDiff } from '../../prose-diff'

export interface Span {
  from: number
  to: number
}

/** A change as it's shown: where it is in the document and the accepted text */
export interface Change {
  /** Where it is in the document. Empty for text that was only removed */
  from: number
  to: number
  /** Where it is in the accepted text. Empty for text that was only added */
  acceptedFrom: number
  acceptedTo: number
}

/** A change as it's kept: where it is in the document, and what it replaced */
export interface KeptChange {
  from: number
  to: number
  /** The accepted text it replaced */
  removed: string
}

/** What the changes are worked out from when the accepted text is set */
export interface Accepted {
  /** The text as the writer last accepted it, or null when nothing changed */
  accepted: Text | null
  /** What the writer typed in changed text, in document positions */
  mine: Span[]
  /**
   * The changes, when they're known: used while they still turn the
   * document back into the accepted text, and found with a diff otherwise
   */
  changes?: KeptChange[]
  /**
   * Set by undo and redo of accepting or reverting: what an undone Revert
   * puts back is changed text again, never the writer's
   */
  action?: boolean
}

export interface OutsideChanges {
  accepted: Text | null
  mine: Span[]
  changes: Change[]
  /** Paragraphs (lines) with changes not yet accepted, in document order */
  paragraphs: Span[]
}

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
    .filter(s => s.to > s.from)
}

/**
 * A kept change mapped through `mapping`. Text inserted at its edges stays
 * outside it, and where text was only removed, after it
 */
function mapKept(c: KeptChange, mapping: ChangeDesc): KeptChange {
  if (c.from === c.to) {
    const at = mapping.mapPos(c.from, -1)
    return { ...c, from: at, to: at }
  }
  const from = mapping.mapPos(c.from, 1)
  return { ...c, from, to: Math.max(from, mapping.mapPos(c.to, -1)) }
}

/**
 * Sets the accepted text: when an entry opens, on accepting all, and on
 * undo. Its positions are in the document it's set on, so it isn't mapped:
 * the undo history would map one it holds through every change on disk
 * since, as if its positions were in the document then. One whose changes
 * no longer fit is worked out again (see `restore`)
 */
export const setAccepted = StateEffect.define<Accepted>()

/** Accepts or reverts the change at a span: it goes */
const settle = StateEffect.define<Span>()

/** Marks accepting or reverting a change */
const changeAction = Annotation.define<boolean>()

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

/** Changes in document order */
const sorted = <T extends Span>(changes: T[]) =>
  [...changes].sort((a, b) => a.from - b.from || a.to - b.to)

/** The changes in a diff */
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

/**
 * Text that was only added split after each blank line, so each inserted
 * paragraph can be accepted or removed on its own
 */
function splitInserted(changes: KeptChange[], doc: Text): KeptChange[] {
  return changes.flatMap(c => {
    if (c.removed !== '') return [c]
    const pieces: KeptChange[] = []
    let from = c.from
    for (const blank of doc.sliceString(c.from, c.to).matchAll(/\n{2,}/g)) {
      const end = c.from + blank.index + blank[0].length
      if (end === c.to) break
      pieces.push({ from, to: end, removed: '' })
      from = end
    }
    pieces.push({ from, to: c.to, removed: '' })
    return pieces
  })
}

/** The changes from `accepted` to `doc`, by a diff */
function diffed(accepted: Text, doc: Text): KeptChange[] {
  const before = accepted.toString()
  const after = doc.toString()
  if (before === after) return []
  const changes = changesOf(proseDiff(before, after)).map(c => ({
    from: c.from,
    to: c.to,
    removed: before.slice(c.acceptedFrom, c.acceptedTo),
  }))
  return splitInserted(changes, doc)
}

/** `doc` with the accepted text of `changes` (in order) put back */
const putBack = (changes: KeptChange[], doc: Text) =>
  ChangeSet.of(
    changes.map(c => ({ from: c.from, to: c.to, insert: c.removed })),
    doc.length
  ).apply(doc)

/** Whether `changes` are in order, without overlapping, and in `doc` */
function inOrder(changes: KeptChange[], doc: Text): boolean {
  let pos = 0
  for (const c of changes) {
    if (c.from < pos || c.to < c.from || c.to > doc.length) return false
    pos = c.to
  }
  return true
}

/** Whether `changes` are in order, in `doc`, and turn it into `accepted` */
const fits = (changes: KeptChange[], doc: Text, accepted: Text) =>
  inOrder(changes, doc) && putBack(changes, doc).eq(accepted)

/** Whether what's being set has changes that fit `doc` */
const fitsNow = ({ accepted, changes }: Accepted, doc: Text) =>
  accepted !== null &&
  changes !== undefined &&
  fits(sorted(changes), doc, accepted)

/** The accepted text from `from` to `to`, with `changes` (in order) in it */
function acceptedBetween(
  doc: Text,
  from: number,
  to: number,
  changes: KeptChange[]
): string {
  let text = ''
  let pos = from
  for (const c of changes) {
    text += doc.sliceString(pos, c.from) + c.removed
    pos = c.to
  }
  return text + doc.sliceString(pos, to)
}

/**
 * A change's text to mark: without the writer's own spans, split at line
 * breaks, and without whitespace at either end
 */
export function markedSpans(doc: Text, change: Span, mine: Span[]): Span[] {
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

/** Text removed, or replaced only by whitespace, unless it was whitespace */
const removal = (text: string, removed: string) =>
  text.trim() === '' && removed.trim() !== ''

/** Whether a change shows as a caret: text was removed there */
export function isCaret(change: Change, accepted: Text, doc: Text): boolean {
  return removal(
    doc.sliceString(change.from, change.to),
    accepted.sliceString(change.acceptedFrom, change.acceptedTo)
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
 * The outside changes in `doc` from its kept changes, without those whose
 * text is their accepted text again, and accepting those with nothing left
 * marked: the writer has retyped or deleted every changed word in them, or
 * they're only whitespace.
 */
function build(doc: Text, kept: KeptChange[], mine: Span[]): OutsideChanges {
  const spans = mergeSpans(mine)
  // Two removals left at one place (the text between them deleted) are one,
  // so accepting or reverting it takes both
  const joined: KeptChange[] = []
  for (const c of sorted(kept)) {
    const last = joined.at(-1)
    if (
      last &&
      last.from === last.to &&
      c.from === c.to &&
      last.to === c.from
    ) {
      joined[joined.length - 1] = { ...last, removed: last.removed + c.removed }
    } else {
      joined.push(c)
    }
  }
  const live = joined.filter(c => {
    const text = doc.sliceString(c.from, c.to)
    if (text === c.removed) return false
    return removal(text, c.removed) || markedSpans(doc, c, spans).length > 0
  })
  if (live.length === 0) return NONE
  const accepted = putBack(live, doc)
  let offset = 0
  const changes = live.map(c => {
    const acceptedFrom = c.from + offset
    offset += c.removed.length - (c.to - c.from)
    return {
      from: c.from,
      to: c.to,
      acceptedFrom,
      acceptedTo: acceptedFrom + c.removed.length,
    }
  })
  const own = spans.filter(s =>
    changes.some(c => s.from < c.to && c.from < s.to)
  )
  return {
    accepted,
    mine: own,
    changes,
    paragraphs: markedParagraphs(doc, accepted, changes, own),
  }
}

/** The changes as they're kept, for undo and the records */
export function keptChanges({ accepted, changes }: OutsideChanges) {
  if (accepted === null) return []
  return changes.map(c => ({
    from: c.from,
    to: c.to,
    removed: accepted.sliceString(c.acceptedFrom, c.acceptedTo),
  }))
}

/**
 * The changes in `doc` once the accepted text is set as a whole: the kept
 * changes if they still fit, else a diff. Kept changes that don't fit were
 * for another document (an undo past a change on disk), and so are the
 * writer's spans with them
 */
function restore({ accepted, mine, changes }: Accepted, doc: Text) {
  if (accepted === null) return NONE
  if (!changes) return build(doc, diffed(accepted, doc), mine)
  if (fits(sorted(changes), doc, accepted)) return build(doc, changes, mine)
  return build(doc, diffed(accepted, doc), [])
}

/**
 * A change on disk: it adds what it changed, merged with the changes it
 * touches. The text from before it is the accepted text, unless there is
 * one already, so changes in a row add up. The writer's spans follow it,
 * without what it wrote over, which is marked
 */
function fromDisk(value: OutsideChanges, tr: Transaction): OutsideChanges {
  const before = tr.startState.doc
  let groups = keptChanges(value).map(c => ({ ...c, disk: false }))
  const written: Span[] = []
  tr.changes.iterChanges((fromA, toA, fromB, toB) => {
    const touched = groups.filter(g => fromA <= g.to && g.from <= toA)
    const from = Math.min(fromA, ...touched.map(g => g.from))
    const to = Math.max(toA, ...touched.map(g => g.to))
    const removed = acceptedBetween(before, from, to, sorted(touched))
    groups = [
      ...groups.filter(g => !touched.includes(g)),
      { from, to, removed, disk: true },
    ]
    if (toB > fromB) written.push({ from: fromB, to: toB })
  })
  // In document order, so changes mapped to one place stay in order
  const changes = sorted(groups).map(({ disk, ...c }) =>
    disk
      ? {
          ...c,
          from: tr.changes.mapPos(c.from, -1),
          to: tr.changes.mapPos(c.to, 1),
        }
      : mapKept(c, tr.changes)
  )
  const mine = mapSpans(value.mine, tr.changes).flatMap(s =>
    subtract(s, written)
  )
  return build(tr.state.doc, splitInserted(changes, tr.state.doc), mine)
}

/**
 * The writer's edits (`settled` names the change being accepted or
 * reverted, which goes first). An edit that replaces or deletes the whole of
 * a change accepts it. An edit inside a change, or across its edge, stays in
 * it as the writer's own, stretching it over the edit, and so does typing at
 * its edge that carries on from their own text there. Anything else,
 * including other typing at a change's edge, goes into the accepted text.
 */
function edited(
  value: OutsideChanges,
  tr: Transaction,
  settled: Span[]
): OutsideChanges {
  const before = tr.startState.doc
  let groups = keptChanges(value)
    .filter(c => !settled.some(s => s.from === c.from && s.to === c.to))
    .map(c => ({ ...c, startIn: false, endIn: false }))
  const mine = mapSpans(value.mine, tr.changes)
  // Typing at an edge of a change where the writer's own text in it ends
  // carries that on
  const carriesOn = (g: Span, at: number) =>
    (at === g.from || at === g.to) &&
    value.mine.some(s => s.from === at || s.to === at)
  // Reverting puts back accepted text, which is never the writer's own
  const reverting = tr.annotation(changeAction) === true
  tr.changes.iterChanges((fromA, toA, fromB, toB) => {
    groups = groups.filter(g =>
      g.from < g.to
        ? !(fromA < toA && fromA <= g.from && g.to <= toA)
        : !(fromA < g.from && g.from < toA)
    )
    if (reverting) return
    const inside = sorted(
      groups.filter(
        g =>
          g.from < g.to &&
          (fromA === toA
            ? (g.from < fromA && fromA < g.to) || carriesOn(g, fromA)
            : fromA < g.to && g.from < toA)
      )
    )
    const first = inside[0]
    const last = inside.at(-1)
    if (!first || !last) return
    const from = Math.min(fromA, first.from)
    const to = Math.max(toA, last.to)
    groups = [
      ...groups.filter(g => !inside.includes(g)),
      {
        from,
        to,
        removed: acceptedBetween(before, from, to, inside),
        // Whether what's inserted at its edges, now, is inside it
        startIn: from === fromA || first.startIn,
        endIn: to === toA || last.endIn,
      },
    ]
    if (toB > fromB) mine.push({ from: fromB, to: toB })
  })
  // In document order, so changes mapped to one place stay in order
  const changes = sorted(groups).map(({ startIn, endIn, ...c }) =>
    c.from === c.to
      ? mapKept(c, tr.changes)
      : {
          ...c,
          from: tr.changes.mapPos(c.from, startIn ? -1 : 1),
          to: tr.changes.mapPos(c.to, endIn ? 1 : -1),
        }
  )
  return build(tr.state.doc, changes, mine)
}

export const changesField = StateField.define<OutsideChanges>({
  create: () => NONE,
  update(value, tr) {
    let set: Accepted | undefined
    const settled: Span[] = []
    for (const effect of tr.effects) {
      if (effect.is(setAccepted)) set = effect.value
      if (effect.is(settle)) settled.push(effect.value)
    }
    if (set) {
      // Undo or redo puts back the changes as they were, unless a change on
      // disk since means they no longer fit. Then undoing the writer's
      // typing is an edit like any other, which keeps the changes from disk
      // and never marks the writer's text. Undoing Accept or Revert works the
      // changes out again, so what an undone Revert puts back is marked
      const fromHistory = tr.isUserEvent('undo') || tr.isUserEvent('redo')
      if (
        fromHistory &&
        tr.docChanged &&
        !set.action &&
        !fitsNow(set, tr.state.doc)
      ) {
        return edited(value, tr, settled)
      }
      return restore(set, tr.state.doc)
    }
    if (tr.annotation(diskChange)) return fromDisk(value, tr)
    // A load that brings no accepted text of its own, even one that leaves
    // the text as it was (one empty entry after another)
    if (tr.annotation(fileLoad)) return NONE
    if (value.accepted === null) return value
    if (!tr.docChanged && settled.length === 0) return value
    return edited(value, tr, settled)
  },
})

/** An entry's record: its text as AE last had it, and the changes in it */
export interface KeptRecord {
  doc: string
  changes: KeptChange[]
  mine: Span[]
}

/**
 * What an entry's record puts back once its text on disk is `content`: its
 * changes, with any difference from the text it was kept for added as a
 * change on disk would add it. A record whose changes don't fit its text
 * puts back nothing
 */
export function fromRecord(record: KeptRecord, content: string): Accepted {
  const doc = textOf(record.doc)
  const changes = sorted(record.changes)
  if (!inOrder(changes, doc)) return { accepted: null, mine: [] }
  const kept = {
    accepted: changes.length > 0 ? putBack(changes, doc) : null,
    mine: record.mine,
    changes,
  }
  let state = EditorState.create({ doc, extensions: changesField }).update({
    effects: setAccepted.of(kept),
  }).state
  if (record.doc !== content) {
    state = state.update({
      changes: proseChanges(record.doc, content),
      annotations: diskChange.of(true),
    }).state
  }
  const value = state.field(changesField)
  return {
    accepted: value.accepted,
    mine: value.mine,
    changes: keptChanges(value),
  }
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
function act(
  view: EditorView,
  effect: StateEffect<unknown>,
  spec: TransactionSpec = {}
) {
  view.dispatch({
    ...spec,
    annotations: [changeAction.of(true), isolateHistory.of('full')],
    effects: [effect, closeHoverTooltips],
  })
}

const settled = (change: Change) =>
  settle.of({ from: change.from, to: change.to })

/** Accepts a change: it goes, and its text stays */
export function acceptChange(view: EditorView, change: Change) {
  act(view, settled(change))
}

/**
 * Reverts a change: the accepted text goes back into the document, as the
 * tooltip shows it, including over anything the writer retyped in it
 */
export function revertChange(view: EditorView, change: Change) {
  const { accepted } = view.state.field(changesField)
  if (accepted === null) return
  act(view, settled(change), {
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
  // A caret counted for this paragraph from an empty line sits outside it,
  // so with no mark inside, it goes to the nearest mark: that caret
  const inside = marks.filter(pos => pos >= next.from && pos <= next.to)
  const away = (pos: number) =>
    pos < next.from ? next.from - pos : pos - next.to
  const anchor =
    inside.length > 0
      ? Math.min(...inside)
      : marks.reduce((a, b) => (away(b) < away(a) ? b : a))
  view.dispatch({ selection: { anchor }, scrollIntoView: true })
  view.focus()
  return true
}

/** Accepts every change */
export function acceptAll(view: EditorView): boolean {
  if (view.state.field(changesField).accepted === null) return false
  act(view, setAccepted.of({ accepted: null, mine: [] }))
  view.focus()
  return true
}

/**
 * Keeps the changes in step with undo: undoing an edit, accepting or
 * reverting puts them back as they were before, and redo as they were
 * before the undo. Without this, undoing typing over a changed word would
 * bring the word back as the writer's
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
  const action =
    tr.annotation(changeAction) === true ||
    tr.effects.some(effect => effect.is(setAccepted) && effect.value.action)
  if (!edit && !fromHistory && !action) return []
  // With nothing marked, the accepted text is the document, kept so undo can
  // tell whether it still fits
  return [
    setAccepted.of({
      accepted: before.accepted ?? tr.startState.doc,
      mine: before.mine,
      changes: keptChanges(before),
      action,
    }),
  ]
})
