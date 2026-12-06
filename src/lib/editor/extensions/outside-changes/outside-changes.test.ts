import { history, redo, undo } from '@codemirror/commands'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { makeEditor } from '@/test/editor'
import { storedReview, storeReview } from './records'
import {
  acceptAll,
  acceptChange,
  carryMine,
  markedSpans,
  reviewField,
  revertChange,
  setReview,
  type Span,
  undoReview,
} from './state'

/** A state whose document is `doc`, reviewed against `baseline` */
function review(baseline: string, doc: string, mine: Span[] = []) {
  const state = EditorState.create({ doc, extensions: [reviewField] })
  return state.update({ effects: setReview.of({ baseline, mine }) }).state
}

function edit(state: EditorState, spec: TransactionSpec) {
  return state.update(spec).state
}

/** Replaces the first `text` in the document, as typing over a selection does */
function typeOver(state: EditorState, text: string, insert: string) {
  const from = state.doc.toString().indexOf(text)
  return edit(state, {
    changes: { from, to: from + text.length, insert },
    selection: { anchor: from + insert.length },
  })
}

/** Types `text` a key at a time at the cursor */
function typeKeys(state: EditorState, text: string) {
  for (const key of text) {
    const at = state.selection.main.head
    state = edit(state, {
      changes: { from: at, insert: key },
      selection: { anchor: at + 1 },
    })
  }
  return state
}

const cursorAfter = (state: EditorState, text: string) =>
  edit(state, {
    selection: { anchor: state.doc.toString().indexOf(text) + text.length },
  })

/** The paragraphs left to review */
const open = (state: EditorState) =>
  state.field(reviewField).paragraphs.map(p => state.sliceDoc(p.from, p.to))

/** The text marked as changed */
const marked = (state: EditorState) => {
  const { changes, mine } = state.field(reviewField)
  return changes.flatMap(c =>
    markedSpans(state.doc, c, mine).map(s => state.sliceDoc(s.from, s.to))
  )
}

describe('outside changes', () => {
  it('marks the paragraphs changed since the baseline', () => {
    const state = review('One cat.\n\nTwo.\n', 'One dog.\n\nTwo.\n')
    expect(open(state)).toEqual(['One dog.'])
    expect(marked(state)).toEqual(['dog'])
  })

  it("never marks the writer's own typing outside changed text", () => {
    let state = review('One cat.\n\nTwo.\n', 'One dog.\n\nTwo.\n')
    state = typeKeys(cursorAfter(state, 'Two.'), ' Three.')
    expect(state.doc.toString()).toBe('One dog.\n\nTwo. Three.\n')
    expect(open(state)).toEqual(['One dog.'])
  })

  it('keeps a removal marked until it is accepted or restored', () => {
    let state = review('One. Two.\n\nThree.\n', 'One.\n\nThree.\n')
    state = typeKeys(cursorAfter(state, 'Three.'), ' Four.')
    expect(open(state)).toEqual(['One.'])
  })

  it('counts a removal on an empty line, so the review can end', () => {
    expect(open(review('A.\n\nB.\n', 'A.\n'))).toEqual(['A.'])
    expect(review('A.\n', '').field(reviewField).paragraphs).toHaveLength(1)
  })

  it('has nothing to review when only whitespace changed', () => {
    for (const [baseline, doc] of [
      ['Hello world', 'Hello world\n'],
      ['One.\n\nTwo\n', 'One.\n\n\nTwo\n'],
      ['One two.\n', 'One\ntwo.\n'],
    ]) {
      expect(review(baseline!, doc!).field(reviewField).baseline).toBeNull()
    }
  })

  it('marks only the changed words when a paragraph is also split', () => {
    const state = review('One two old.\n', 'One\ntwo new.\n')
    expect(marked(state)).toEqual(['new'])
    expect(state.field(reviewField).baseline).toBe('One\ntwo old.\n')
  })
})

describe('editing through outside changes', () => {
  it('clears a paragraph once its changed words are retyped', () => {
    let state = review('The cat sat.\n', 'The dog sat.\n')
    state = typeOver(state, 'dog', 'hound')
    expect(open(state)).toEqual([])
    expect(state.field(reviewField).baseline).toBeNull()
  })

  it('clears a paragraph retyped a word at a time', () => {
    let state = review('Old text.\n', 'A brand new sentence.\n')
    state = typeOver(state, 'brand', 'quite')
    expect(open(state)).toEqual(['A quite new sentence.'])
    state = typeOver(state, 'A', 'One')
    state = typeOver(state, 'new', 'fresh')
    state = typeOver(state, 'sentence', 'line')
    expect(open(state)).toEqual([])
  })

  it('clears a paragraph retyped a key at a time', () => {
    let state = review('The cat sat on the mat.\n', 'The dog lay on the rug.\n')
    state = typeKeys(typeOver(state, 'dog lay', 'h'), 'ound sat')
    expect(open(state)).toEqual(['The hound sat on the rug.'])
    state = typeOver(state, 'rug', 'mat')
    expect(open(state)).toEqual([])
  })

  it('clears a paragraph retyped across changed and unchanged words', () => {
    let state = review(
      'It felt productive, but looking back, it was not.\n',
      'It felt productive. Looking back, it was not.\n'
    )
    state = typeOver(state, '. Looking back,', '. In hindsight,')
    expect(open(state)).toEqual([])
  })

  it('clears a paragraph whose changed words are deleted, then retyped', () => {
    let state = review(
      'It felt productive, but looking back, it was not.\n',
      'It felt productive. Looking back, it was not.\n'
    )
    state = typeKeys(typeOver(state, '. Looking back,', ''), '. In hindsight,')
    expect(state.doc.toString()).toBe(
      'It felt productive. In hindsight, it was not.\n'
    )
    expect(open(state)).toEqual([])
  })

  it('clears a paragraph whose new text is deleted', () => {
    let state = review('Start.\n', 'Start. Added by the agent.\n')
    state = typeOver(state, ' Added by the agent.', '')
    expect(open(state)).toEqual([])
  })

  it('keeps other paragraphs marked when one clears', () => {
    let state = review(
      'The cat sat.\n\nIt was fine.\n',
      'The dog sat.\n\nIt was good.\n'
    )
    state = typeOver(state, 'dog', 'hound')
    expect(open(state)).toEqual(['It was good.'])
  })

  it('keeps the next paragraph against its own text when a new one before it is retyped', () => {
    let state = review(
      'Intro.\nThe dog sat on the mat today.\n',
      'Intro.\nA whole new line was written here.\nThe cat lay on a rug yesterday.\n'
    )
    state = typeOver(
      state,
      'A whole new line was written here.',
      'Mine entirely.'
    )
    expect(state.field(reviewField).baseline).toContain(
      'The dog sat on the mat today.'
    )
    expect(open(state)).toEqual(['The cat lay on a rug yesterday.'])
  })

  it("doesn't mark new paragraphs the writer types after an outside one", () => {
    let state = review('Intro.\n', 'Intro.\n\nAgent para.\n')
    state = typeKeys(cursorAfter(state, 'Agent para.'), '\n\nMine.\n\nMore.')
    expect(open(state)).toEqual(['Agent para.'])
  })

  it('takes pasted paragraphs over a changed word as the writer’s', () => {
    let state = review('A cat sat.\n\nEnd.\n', 'A dog sat.\n\nEnd.\n')
    state = typeOver(state, 'dog', 'bird.\n\nNew para')
    expect(marked(state)).toEqual([])
  })
})

describe('accepting and reverting', () => {
  /** A view of `doc` reviewed against `baseline`, with undo */
  function reviewView(baseline: string, doc: string) {
    const view = makeEditor(doc, {
      extensions: [history(), reviewField, undoReview],
    })
    view.dispatch({ effects: setReview.of({ baseline, mine: [] }) })
    return view
  }

  const changes = (view: EditorView) => view.state.field(reviewField).changes

  it('accepts a single change, leaving the rest marked', () => {
    const view = reviewView(
      'A cat sat. It was fine.\n',
      'A dog sat. It was good.\n'
    )
    acceptChange(view, changes(view)[0]!)
    expect(marked(view.state)).toEqual(['good'])
  })

  it('reverts a single change, and undo brings it back marked', () => {
    const view = reviewView(
      'A cat sat. It was fine.\n',
      'A dog sat. It was good.\n'
    )
    revertChange(view, changes(view)[0]!)
    expect(view.state.doc.toString()).toBe('A cat sat. It was good.\n')
    expect(marked(view.state)).toEqual(['good'])

    undo(view)
    expect(view.state.doc.toString()).toBe('A dog sat. It was good.\n')
    expect(marked(view.state)).toEqual(['dog', 'good'])

    redo(view)
    expect(view.state.doc.toString()).toBe('A cat sat. It was good.\n')
  })

  it("keeps the writer's sentence typed after an outside one when that's removed", () => {
    const view = reviewView('Start.\n', 'Start. Agent said this.\n')
    const end = view.state.doc.line(1).to
    view.dispatch({ selection: { anchor: end } })
    for (const key of ' I wrote this.') {
      const at = view.state.selection.main.head
      view.dispatch({
        changes: { from: at, insert: key },
        selection: { anchor: at + 1 },
      })
    }
    revertChange(view, changes(view)[0]!)
    expect(view.state.doc.toString()).toBe('Start. I wrote this.\n')
  })

  it('keeps unchanged words next to a change when it is reverted', () => {
    const view = reviewView('The big cat.\n', 'The big dog.\n')
    view.dispatch({ changes: { from: 4, to: 8 } })
    undo(view)
    revertChange(view, changes(view)[0]!)
    expect(view.state.doc.toString()).toBe('The big cat.\n')
  })

  it('undoes marking everything reviewed', () => {
    const view = reviewView('A cat sat.\n', 'A dog sat.\n')
    acceptAll(view)
    expect(view.state.field(reviewField).baseline).toBeNull()
    undo(view)
    expect(marked(view.state)).toEqual(['dog'])
    redo(view)
    expect(view.state.field(reviewField).baseline).toBeNull()
  })

  it("doesn't let undo take back the review itself", () => {
    const view = reviewView('A cat sat.\n', 'A dog sat.\n')
    expect(undo(view)).toBe(false)
    expect(marked(view.state)).toEqual(['dog'])
  })
})

describe('outside changes over time', () => {
  it("carries the writer's words through a later outside change elsewhere", () => {
    const before = 'The hound sat.\n\nIt was fine.\n'
    const after = 'The hound sat.\n\nIt was good.\n'
    const mine = [{ from: 4, to: 9 }]
    expect(carryMine(mine, before, after)).toEqual(mine)
  })

  it('marks what an outside change writes inside the writer’s words', () => {
    const mine = carryMine(
      [{ from: 0, to: 13 }],
      'My own words.\n',
      'My new words.\n'
    )
    const state = review('Old text.\n', 'My new words.\n', mine)
    expect(marked(state)).toEqual(['new'])
  })

  it('keeps and restores a review, dropping a record that can’t be read', () => {
    storeReview('/site/a.md', 'A dog.\n', { baseline: 'A cat.\n', mine: [] })
    expect(storedReview('/site/a.md')).toEqual({
      doc: 'A dog.\n',
      review: { baseline: 'A cat.\n', mine: [] },
    })
    localStorage.setItem('outside-changes:/site/b.md', '{"baseline":')
    expect(storedReview('/site/b.md')).toBeNull()
    expect(localStorage.getItem('outside-changes:/site/b.md')).toBeNull()
  })
})
