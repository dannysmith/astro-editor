/**
 * Properties of outside changes over random prose, random changes on disk and
 * random edits by the writer. The writer types capitals, which nothing on
 * disk does, so their words can be told apart
 */

import { history, undo } from '@codemirror/commands'
import { Transaction } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { makeEditor } from '@/test/editor'
import { diskChange } from '../../disk-sync'
import { proseChanges } from '../../prose-diff'
import {
  acceptChange,
  acceptedHistory,
  changesField,
  keptChanges,
  markedSpans,
  revertChange,
  setAccepted,
  textOf,
} from './state'

const WORDS = ['the', 'cat', 'sat', 'on', 'a', 'mat', 'dog', 'ran', 'far']

/** Paragraphs of words, each a list of words */
const paragraphs = fc.array(
  fc.array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 8 }),
  { minLength: 1, maxLength: 4 }
)

const prose = (paras: string[][]) =>
  paras.map(words => `${words.join(' ')}.`).join('\n\n') + '\n'

/** Edits on disk: words replaced, added and removed */
const diskEdits = fc.array(
  fc.record({
    kind: fc.constantFrom('replace', 'insert', 'delete'),
    at: fc.nat(),
    word: fc.constantFrom(...WORDS),
  }),
  { minLength: 1, maxLength: 6 }
)

interface DiskEdit {
  kind: string
  at: number
  word: string
}

/** `paras` with `edits` made */
function edited(paras: string[][], edits: DiskEdit[]) {
  const out = paras.map(words => [...words])
  for (const { kind, at, word } of edits) {
    const words = out[at % out.length]!
    const i = at % (words.length + 1)
    if (kind === 'insert') words.splice(i, 0, word)
    else if (kind === 'replace' && i < words.length) words[i] = word
    else if (kind === 'delete' && words.length > 1 && i < words.length) {
      words.splice(i, 1)
    }
  }
  return out
}

/** The writer's edits: text deleted at a place, and capitals typed there */
const writerEdits = fc.array(
  fc.record({
    at: fc.double({ min: 0, max: 1, noNaN: true }),
    remove: fc.nat({ max: 6 }),
    type: fc.constantFrom('', 'X', 'YY ', ' ZZZ', 'Q Q'),
  }),
  { minLength: 1, maxLength: 8 }
)

/** A view of `before`, after `after` arrived on disk */
function changedOnDisk(before: string, after: string): EditorView {
  const view = makeEditor(before, {
    extensions: [history(), changesField, acceptedHistory],
  })
  view.dispatch({
    changes: proseChanges(before, after),
    annotations: [diskChange.of(true), Transaction.addToHistory.of(false)],
  })
  return view
}

function write(
  view: EditorView,
  edit: { at: number; remove: number; type: string }
) {
  const length = view.state.doc.length
  const from = Math.min(length, Math.floor(edit.at * (length + 1)))
  const to = Math.min(length, from + edit.remove)
  view.dispatch({
    changes: { from, to, insert: edit.type },
    userEvent: 'input',
  })
}

const marks = (view: EditorView) => {
  const { changes, mine } = view.state.field(changesField)
  return changes.flatMap(c =>
    markedSpans(view.state.doc, c, mine).map(s =>
      view.state.sliceDoc(s.from, s.to)
    )
  )
}

/** The changes are in order, in the document, and put back give the accepted text */
function expectConsistent(view: EditorView) {
  const value = view.state.field(changesField)
  const { doc } = view.state
  if (value.accepted === null) {
    expect(value.changes).toEqual([])
    return
  }
  let pos = 0
  let text = ''
  for (const c of keptChanges(value)) {
    expect(c.from).toBeGreaterThanOrEqual(pos)
    expect(c.to).toBeLessThanOrEqual(doc.length)
    text += doc.sliceString(pos, c.from) + c.removed
    pos = c.to
  }
  text += doc.sliceString(pos)
  expect(text).toBe(value.accepted.toString())
}

const scenario = fc.record({
  paras: paragraphs,
  disk: diskEdits,
  writer: writerEdits,
})

const RUNS = { numRuns: 300 }

describe('outside changes, for any prose and edits', () => {
  it("never marks the writer's typing, and keeps the changes consistent", () => {
    fc.assert(
      fc.property(scenario, ({ paras, disk, writer }) => {
        const view = changedOnDisk(prose(paras), prose(edited(paras, disk)))
        expectConsistent(view)
        for (const edit of writer) {
          write(view, edit)
          expectConsistent(view)
        }
        for (const mark of marks(view)) expect(mark).not.toMatch(/[A-Z]/)
      }),
      RUNS
    )
  })

  it("keeps the writer's typing unmarked through a later change on disk", () => {
    fc.assert(
      fc.property(
        scenario,
        fc.constantFrom(...WORDS),
        fc.constantFrom(...WORDS),
        ({ paras, disk, writer }, word, replacement) => {
          const view = changedOnDisk(prose(paras), prose(edited(paras, disk)))
          writer.forEach(edit => write(view, edit))
          const doc = view.state.doc.toString()
          const later = doc.replace(new RegExp(`\\b${word}\\b`), replacement)
          view.dispatch({
            changes: proseChanges(doc, later),
            annotations: [
              diskChange.of(true),
              Transaction.addToHistory.of(false),
            ],
          })
          expectConsistent(view)
          for (const mark of marks(view)) expect(mark).not.toMatch(/[A-Z]/)

          // Undo reaches past it to the writer's edits
          while (undo(view)) expectConsistent(view)
          for (const mark of marks(view)) expect(mark).not.toMatch(/[A-Z]/)
        }
      ),
      RUNS
    )
  })

  it('leaves the other changes as they were after an edit outside them', () => {
    fc.assert(
      fc.property(scenario, ({ paras, disk, writer }) => {
        const view = changedOnDisk(prose(paras), prose(edited(paras, disk)))
        for (const edit of writer) {
          const before = keptChanges(view.state.field(changesField))
          const length = view.state.doc.length
          const from = Math.min(length, Math.floor(edit.at * (length + 1)))
          const to = Math.min(length, from + edit.remove)
          // Not touching a change, even at its edges
          if (before.some(c => from <= c.to && c.from <= to)) continue
          write(view, edit)
          const delta = edit.type.length - (to - from)
          expect(keptChanges(view.state.field(changesField))).toEqual(
            before.map(c =>
              c.from > to ? { ...c, from: c.from + delta, to: c.to + delta } : c
            )
          )
        }
      }),
      RUNS
    )
  })

  it('leaves the accepted text as the document once every change is accepted', () => {
    fc.assert(
      fc.property(scenario, ({ paras, disk, writer }) => {
        const view = changedOnDisk(prose(paras), prose(edited(paras, disk)))
        writer.forEach(edit => write(view, edit))
        const doc = view.state.doc.toString()
        for (
          let change;
          (change = view.state.field(changesField).changes[0]);
        ) {
          acceptChange(view, change)
        }
        expect(view.state.doc.toString()).toBe(doc)
        expect(view.state.field(changesField).accepted).toBeNull()
      }),
      RUNS
    )
  })

  it('leaves the document as the accepted text once every change is reverted', () => {
    fc.assert(
      fc.property(scenario, ({ paras, disk, writer }) => {
        const view = changedOnDisk(prose(paras), prose(edited(paras, disk)))
        writer.forEach(edit => write(view, edit))
        const accepted =
          view.state.field(changesField).accepted?.toString() ??
          view.state.doc.toString()
        for (
          let change;
          (change = view.state.field(changesField).changes[0]);
        ) {
          revertChange(view, change)
        }
        expect(view.state.doc.toString()).toBe(accepted)
      }),
      RUNS
    )
  })

  it('gives the marks from before the writer’s edits once they’re undone', () => {
    fc.assert(
      fc.property(scenario, ({ paras, disk, writer }) => {
        const view = changedOnDisk(prose(paras), prose(edited(paras, disk)))
        const doc = view.state.doc.toString()
        const before = keptChanges(view.state.field(changesField))
        writer.forEach(edit => write(view, edit))
        while (undo(view));
        expect(view.state.doc.toString()).toBe(doc)
        expect(keptChanges(view.state.field(changesField))).toEqual(before)
      }),
      RUNS
    )
  })

  it('gives the same marks when what was kept is set again on the same text', () => {
    fc.assert(
      fc.property(scenario, ({ paras, disk, writer }) => {
        const view = changedOnDisk(prose(paras), prose(edited(paras, disk)))
        writer.forEach(edit => write(view, edit))
        const value = view.state.field(changesField)
        const again = makeEditor(view.state.doc.toString(), {
          extensions: changesField,
        })
        again.dispatch({
          effects: setAccepted.of({
            accepted: value.accepted && textOf(value.accepted.toString()),
            mine: value.mine,
            changes: keptChanges(value),
          }),
        })
        expect(again.state.field(changesField)).toEqual(value)
      }),
      RUNS
    )
  })
})
