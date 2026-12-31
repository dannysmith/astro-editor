import { history, isolateHistory, redo, undo } from '@codemirror/commands'
import {
  EditorState,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { makeEditor } from '@/test/editor'
import { diskChange } from '../../disk-sync'
import { fileLoad } from '../../load-document'
import {
  acceptAll,
  acceptChange,
  type KeptRecord,
  acceptedHistory,
  fromRecord,
  changeAt,
  changesField,
  markedSpans,
  nextParagraph,
  revertChange,
  setAccepted,
  textOf,
  type Span,
} from './state'

/** A state whose document is `doc`, with `accepted` as its accepted text */
function changed(accepted: string, doc: string, mine: Span[] = []) {
  const state = EditorState.create({ doc, extensions: [changesField] })
  return state.update({
    effects: setAccepted.of({ accepted: textOf(accepted), mine }),
  }).state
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

/** The paragraphs with changes not yet accepted */
const open = (state: EditorState) =>
  state.field(changesField).paragraphs.map(p => state.sliceDoc(p.from, p.to))

/** The text marked as changed */
const marked = (state: EditorState) => {
  const { changes, mine } = state.field(changesField)
  return changes.flatMap(c =>
    markedSpans(state.doc, c, mine).map(s => state.sliceDoc(s.from, s.to))
  )
}

describe('outside changes', () => {
  it('marks the paragraphs changed since the accepted text', () => {
    const state = changed('One cat.\n\nTwo.\n', 'One dog.\n\nTwo.\n')
    expect(open(state)).toEqual(['One dog.'])
    expect(marked(state)).toEqual(['dog'])
  })

  it("never marks the writer's own typing outside changed text", () => {
    let state = changed('One cat.\n\nTwo.\n', 'One dog.\n\nTwo.\n')
    state = typeKeys(cursorAfter(state, 'Two.'), ' Three.')
    expect(state.doc.toString()).toBe('One dog.\n\nTwo. Three.\n')
    expect(open(state)).toEqual(['One dog.'])
  })

  it('keeps a removal marked until it is accepted or restored', () => {
    let state = changed('One. Two.\n\nThree.\n', 'One.\n\nThree.\n')
    state = typeKeys(cursorAfter(state, 'Three.'), ' Four.')
    expect(open(state)).toEqual(['One.'])
  })

  it('counts a removal on an empty line, so it can be accepted', () => {
    expect(open(changed('A.\n\nB.\n', 'A.\n'))).toEqual(['A.'])
    expect(changed('A.\n', '').field(changesField).paragraphs).toHaveLength(1)
  })

  it('has nothing to accept when only whitespace changed', () => {
    for (const [accepted, doc] of [
      ['Hello world', 'Hello world\n'],
      ['One.\n\nTwo\n', 'One.\n\n\nTwo\n'],
      ['One two.\n', 'One\ntwo.\n'],
    ]) {
      expect(changed(accepted!, doc!).field(changesField).accepted).toBeNull()
    }
  })

  it('marks only the changed words when a paragraph is also split', () => {
    const state = changed('One two old.\n', 'One\ntwo new.\n')
    expect(marked(state)).toEqual(['new'])
    expect(state.field(changesField).accepted?.toString()).toBe(
      'One\ntwo old.\n'
    )
  })

  it('finds a removal from a character either side of it', () => {
    const state = changed('One. Two.\n', 'One.\n')
    expect(changeAt(state, 4, 1)).toBeDefined()
    expect(changeAt(state, 3, 1)).toBeDefined()
    expect(changeAt(state, 1, 1)).toBeUndefined()
  })

  it('finds a changed word before a removal right next to it', () => {
    const state = changed('Old\nOriginal\n', '\nNew\n')
    const found = changeAt(state, 1, 1)
    expect(found && state.sliceDoc(found.span.from, found.span.to)).toBe('New')
  })

  it('makes each inserted paragraph a change of its own', () => {
    const state = changed('Intro.\n', 'Intro.\n\nOne.\n\nTwo.\n')
    expect(state.field(changesField).changes).toHaveLength(2)
    expect(marked(state)).toEqual(['One.', 'Two.'])
  })
})

describe("the writer's typing next to outside changes", () => {
  it('keeps a removal marked when the writer types where it was', () => {
    let state = changed('One. Two.\n', 'One.\n')
    state = typeKeys(cursorAfter(state, 'One.'), ' Three.')
    expect(open(state)).toEqual(['One. Three.'])
    expect(state.field(changesField).accepted?.toString()).toBe(
      'One. Two. Three.\n'
    )
  })

  it('keeps a word typed against a changed word out of the change', () => {
    let state = changed('A cat sat.\n', 'A dog sat.\n')
    state = typeKeys(cursorAfter(state, 'A '), 'big')
    expect(marked(state)).toEqual(['dog'])
    // So reverting the change keeps it
    expect(state.field(changesField).accepted?.toString()).toBe(
      'A bigcat sat.\n'
    )
  })

  it("carries on the writer's own text in a change as they type", () => {
    let state = changed(
      'The cat sat on the mat.\n',
      'The dog lay on the rug.\n'
    )
    state = typeKeys(typeOver(state, 'lay', 'h'), 'ound')
    expect(state.field(changesField).mine).toHaveLength(1)
    expect(marked(state)).toEqual(['dog', 'rug'])
    expect(state.field(changesField).accepted?.toString()).toBe(
      'The cat sat on the mat.\n'
    )
  })
})

describe('composing with an input method', () => {
  /**
   * Composes `steps` at `at`, as an input method does: each step replaces
   * what the one before composed
   */
  function compose(state: EditorState, at: number, steps: string[]) {
    let length = 0
    for (const step of steps) {
      state = edit(state, {
        changes: { from: at, to: at + length, insert: step },
        selection: { anchor: at + step.length },
        userEvent: 'input.type.compose',
      })
      length = step.length
    }
    return state
  }
  const steps = ['k', 'か', 'かn', 'かな', '仮名']

  it('keeps what is composed inside a change as the writer’s', () => {
    let state = changed('A cat sat.\n', 'A big dog sat.\n')
    state = compose(state, state.doc.toString().indexOf('dog'), steps)
    expect(state.doc.toString()).toBe('A big 仮名dog sat.\n')
    expect(marked(state)).toEqual(['big', 'dog'])
    expect(state.field(changesField).accepted?.toString()).toBe('A cat sat.\n')
  })

  it('keeps what is composed against a change out of it', () => {
    let state = changed('A cat sat.\n', 'A dog sat.\n')
    state = compose(state, 2, steps)
    expect(marked(state)).toEqual(['dog'])
    expect(state.field(changesField).accepted?.toString()).toBe(
      'A 仮名cat sat.\n'
    )
  })
})

describe('editing through outside changes', () => {
  it('clears a paragraph once its changed words are retyped', () => {
    let state = changed('The cat sat.\n', 'The dog sat.\n')
    state = typeOver(state, 'dog', 'hound')
    expect(open(state)).toEqual([])
    expect(state.field(changesField).accepted).toBeNull()
  })

  it('clears a paragraph retyped a word at a time', () => {
    let state = changed('Old text.\n', 'A brand new sentence.\n')
    state = typeOver(state, 'brand', 'quite')
    expect(open(state)).toEqual(['A quite new sentence.'])
    state = typeOver(state, 'A', 'One')
    state = typeOver(state, 'new', 'fresh')
    state = typeOver(state, 'sentence', 'line')
    expect(open(state)).toEqual([])
  })

  it('clears a paragraph retyped a key at a time', () => {
    let state = changed(
      'The cat sat on the mat.\n',
      'The dog lay on the rug.\n'
    )
    state = typeKeys(typeOver(state, 'dog lay', 'h'), 'ound sat')
    expect(open(state)).toEqual(['The hound sat on the rug.'])
    state = typeOver(state, 'rug', 'mat')
    expect(open(state)).toEqual([])
  })

  it('clears a paragraph retyped across changed and unchanged words', () => {
    let state = changed(
      'It felt productive, but looking back, it was not.\n',
      'It felt productive. Looking back, it was not.\n'
    )
    state = typeOver(state, '. Looking back,', '. In hindsight,')
    expect(open(state)).toEqual([])
  })

  it('clears a paragraph whose changed words are deleted, then retyped', () => {
    let state = changed(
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
    let state = changed('Start.\n', 'Start. Added on disk.\n')
    state = typeOver(state, ' Added on disk.', '')
    expect(open(state)).toEqual([])
  })

  it('keeps other paragraphs marked when one clears', () => {
    let state = changed(
      'The cat sat.\n\nIt was fine.\n',
      'The dog sat.\n\nIt was good.\n'
    )
    state = typeOver(state, 'dog', 'hound')
    expect(open(state)).toEqual(['It was good.'])
  })

  it('keeps the next paragraph against its own text when a new one before it is retyped', () => {
    let state = changed(
      'Intro.\nThe dog sat on the mat today.\n',
      'Intro.\nA whole new line was written here.\nThe cat lay on a rug yesterday.\n'
    )
    state = typeOver(
      state,
      'A whole new line was written here.',
      'Mine entirely.'
    )
    expect(state.field(changesField).accepted?.toString()).toContain(
      'The dog sat on the mat today.'
    )
    expect(open(state)).toEqual(['The cat lay on a rug yesterday.'])
  })

  it("doesn't mark new paragraphs the writer types after a changed one", () => {
    let state = changed('Intro.\n', 'Intro.\n\nNew on disk.\n')
    state = typeKeys(cursorAfter(state, 'New on disk.'), '\n\nMine.\n\nMore.')
    expect(open(state)).toEqual(['New on disk.'])
  })

  it('takes pasted paragraphs over a changed word as the writer’s', () => {
    let state = changed('A cat sat.\n\nEnd.\n', 'A dog sat.\n\nEnd.\n')
    state = typeOver(state, 'dog', 'bird.\n\nNew para')
    expect(marked(state)).toEqual([])
  })
})

describe('accepting, reverting and undo', () => {
  /** A view of `doc` with `accepted` as its accepted text, with undo */
  function changedView(accepted: string, doc: string) {
    const view = makeEditor(doc, {
      extensions: [history(), changesField, acceptedHistory],
    })
    view.dispatch({
      effects: setAccepted.of({ accepted: textOf(accepted), mine: [] }),
    })
    return view
  }

  const changes = (view: EditorView) => view.state.field(changesField).changes

  /** Types `text` a key at a time after the first `after` */
  function typeAfter(view: EditorView, after: string, text: string) {
    let at = view.state.doc.toString().indexOf(after) + after.length
    for (const key of text) {
      view.dispatch({
        changes: { from: at, insert: key },
        selection: { anchor: ++at },
      })
    }
  }

  it('accepts a single change, leaving the rest marked', () => {
    const view = changedView(
      'A cat sat. It was fine.\n',
      'A dog sat. It was good.\n'
    )
    acceptChange(view, changes(view)[0]!)
    expect(marked(view.state)).toEqual(['good'])
  })

  it('reverts a single change, and undo brings it back marked', () => {
    const view = changedView(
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

  it("keeps the writer's sentence typed after a changed one when that's removed", () => {
    const view = changedView('Start.\n', 'Start. Added on disk.\n')
    typeAfter(view, 'Added on disk.', ' I wrote this.')
    revertChange(view, changes(view)[0]!)
    expect(view.state.doc.toString()).toBe('Start. I wrote this.\n')
  })

  it("keeps the writer's sentence typed before a changed one when that's removed", () => {
    const view = changedView('Start.\n', 'Start. Added on disk.\n')
    typeAfter(view, 'Start.', ' I wrote this.')
    revertChange(view, changes(view)[0]!)
    expect(view.state.doc.toString()).toBe('Start. I wrote this.\n')
  })

  it('goes to the first mark in the next paragraph with changes', () => {
    const view = changedView('A.\n\nThe cat sat.\n', 'A.\n\nThe dog sat.\n')
    nextParagraph(view)
    expect(view.state.selection.main.head).toBe(
      view.state.doc.toString().indexOf('dog')
    )
  })

  it('goes to a removed last paragraph’s caret, counted for the one before it', () => {
    const view = changedView('Intro\n\nGone', 'Intro\n\n')
    nextParagraph(view)
    const at = view.state.selection.main.head
    expect(changeAt(view.state, at, 1)).toBeDefined()
  })

  it('reverts two removals left at one place as one', () => {
    const view = changedView('A.\nB.\nC.\nD.\n', 'A.\nC.\n')
    expect(changes(view)).toHaveLength(2)
    // Deleting the line between the two removals leaves them together
    view.dispatch({ changes: { from: 3, to: 6 } })
    expect(changes(view)).toHaveLength(1)
    const accepted = view.state.field(changesField).accepted?.toString()

    revertChange(view, changes(view)[0]!)
    expect(view.state.doc.toString()).toBe(accepted)
  })

  it('keeps text a revert put back out of the change next to it', () => {
    const view = changedView('ran the sat.\n', 'the the.\n')
    // Retyping across the second change makes the writer's own text start
    // where the removed "ran " goes back
    view.dispatch({ changes: { from: 0, to: 5, insert: ' ZZZ' } })
    for (let change; (change = changes(view)[0]);) revertChange(view, change)
    expect(view.state.doc.toString()).toBe('ran the sat.\n')
  })

  it('reverts a partly retyped change to what was there', () => {
    const view = changedView('The cat sat.\n', 'The dog lay.\n')
    const from = view.state.doc.toString().indexOf('dog')
    view.dispatch({ changes: { from, to: from + 3, insert: 'hound' } })
    revertChange(view, changes(view)[0]!)
    expect(view.state.doc.toString()).toBe('The cat sat.\n')
  })

  it('keeps unchanged words next to a change when it is reverted', () => {
    const view = changedView('The big cat.\n', 'The big dog.\n')
    view.dispatch({ changes: { from: 4, to: 8 } })
    undo(view)
    revertChange(view, changes(view)[0]!)
    expect(view.state.doc.toString()).toBe('The big cat.\n')
  })

  it('marks a changed word again when typing over it is undone', () => {
    const view = changedView('The cat sat.\n', 'The dog sat.\n')
    const from = view.state.doc.toString().indexOf('dog')
    view.dispatch({ changes: { from, to: from + 3, insert: 'hound' } })
    expect(marked(view.state)).toEqual([])
    undo(view)
    expect(marked(view.state)).toEqual(['dog'])
    redo(view)
    expect(marked(view.state)).toEqual([])
  })

  it('undoes accepting everything', () => {
    const view = changedView('A cat sat.\n', 'A dog sat.\n')
    acceptAll(view)
    expect(view.state.field(changesField).accepted).toBeNull()
    undo(view)
    expect(marked(view.state)).toEqual(['dog'])
    redo(view)
    expect(view.state.field(changesField).accepted).toBeNull()
  })

  it("doesn't let undo take back the changes themselves", () => {
    const view = changedView('A cat sat.\n', 'A dog sat.\n')
    expect(undo(view)).toBe(false)
    expect(marked(view.state)).toEqual(['dog'])
  })
})

describe('changes on disk', () => {
  /** A view of `doc` with nothing changed yet, with undo */
  function view(doc: string) {
    return makeEditor(doc, {
      extensions: [history(), changesField, acceptedHistory],
    })
  }

  /** Replaces the first `text` as a change on disk does */
  function onDisk(view: EditorView, text: string, insert: string) {
    const from = view.state.doc.toString().indexOf(text)
    view.dispatch({
      changes: { from, to: from + text.length, insert },
      annotations: [diskChange.of(true), Transaction.addToHistory.of(false)],
    })
  }

  it('marks a change against the text from before it, and adds up changes in a row', () => {
    const editor = view('A cat sat. It was fine.\n')
    onDisk(editor, 'cat', 'dog')
    onDisk(editor, 'fine', 'good')
    expect(marked(editor.state)).toEqual(['dog', 'good'])
    expect(editor.state.field(changesField).accepted?.toString()).toBe(
      'A cat sat. It was fine.\n'
    )
  })

  it("never marks the writer's unsaved typing from before it", () => {
    const editor = view('A cat sat.\n')
    editor.dispatch({ changes: { from: 10, insert: ' Mine.' } })
    onDisk(editor, 'cat', 'dog')
    expect(marked(editor.state)).toEqual(['dog'])
  })

  it('marks what it writes inside the writer’s words', () => {
    const editor = view('A cat sat.\n')
    onDisk(editor, 'cat', 'dog')
    const dog = editor.state.doc.toString().indexOf('dog')
    editor.dispatch({ changes: { from: dog, to: dog + 3, insert: 'my own' } })
    expect(marked(editor.state)).toEqual([])
    onDisk(editor, 'own', 'new')
    expect(marked(editor.state)).toEqual(['new'])
  })

  /** The writer's edit, as its own step to undo */
  function write(view: EditorView, from: number, to: number, insert: string) {
    view.dispatch({
      changes: { from, to, insert },
      userEvent: 'input',
      annotations: isolateHistory.of('full'),
    })
  }

  it('never marks the writer’s letters when undoing past a change on disk', () => {
    const editor = view('A cat sat. It was fine.\n')
    onDisk(editor, 'cat', 'dog')
    // A letter typed against the changed word, and another edit after it
    write(editor, 2, 2, 'Z')
    write(editor, 0, 0, 'Q')
    onDisk(editor, 'fine', 'good')

    undo(editor)
    expect(editor.state.doc.toString()).toBe('A Zdog sat. It was good.\n')
    expect(marked(editor.state)).toEqual(['dog', 'good'])
  })

  it('marks what an undone Revert puts back, after a later change on disk', () => {
    const editor = view('A cat sat. It was fine.\n')
    onDisk(editor, 'cat', 'dog')
    revertChange(editor, editor.state.field(changesField).changes[0]!)
    onDisk(editor, 'fine', 'good')

    undo(editor)
    expect(editor.state.doc.toString()).toBe('A dog sat. It was good.\n')
    expect(marked(editor.state)).toEqual(['dog', 'good'])
  })

  it('keeps a later change on disk when redoing typing over a changed word', () => {
    const editor = view('A cat sat. It was fine.\n')
    onDisk(editor, 'cat', 'dog')
    write(editor, 2, 5, 'cow')
    expect(marked(editor.state)).toEqual([])
    undo(editor)
    expect(marked(editor.state)).toEqual(['dog'])
    onDisk(editor, 'fine', 'good')

    redo(editor)
    expect(editor.state.doc.toString()).toBe('A cow sat. It was good.\n')
    expect(marked(editor.state)).toEqual(['good'])
  })

  it('clears the marks when another entry loads with the same text', () => {
    // An entry whose whole body was removed on disk
    const editor = view('')
    editor.dispatch({
      effects: setAccepted.of({ accepted: textOf('Gone.\n'), mine: [] }),
    })
    expect(editor.state.field(changesField).changes).toHaveLength(1)

    editor.dispatch({ annotations: fileLoad.of(true) })
    expect(editor.state.field(changesField).accepted).toBeNull()
  })

  it('leaves it marked when undoing the writer’s edits from before it', () => {
    const editor = view('A cat sat. It was fine.\n')
    onDisk(editor, 'cat', 'dog')
    acceptChange(editor, editor.state.field(changesField).changes[0]!)
    onDisk(editor, 'fine', 'good')
    expect(marked(editor.state)).toEqual(['good'])

    undo(editor)
    expect(marked(editor.state)).toEqual(['dog', 'good'])
    expect(editor.state.doc.toString()).toBe('A dog sat. It was good.\n')
  })
})

describe('outside changes over time', () => {
  /** The marks once `kept`, for an entry whose text was `before`, opens as `after` */
  /** The marks once `record` puts back its changes on `content` */
  function opened(record: KeptRecord, content: string) {
    const state = EditorState.create({ doc: content, extensions: changesField })
    return marked(
      state.update({ effects: setAccepted.of(fromRecord(record, content)) })
        .state
    )
  }

  it("carries the writer's words through a later change elsewhere", () => {
    const record = {
      doc: 'The big hound sat.\n\nIt was fine.\n',
      changes: [{ from: 4, to: 13, removed: 'cat' }],
      mine: [{ from: 8, to: 13 }],
    }
    const content = 'The big hound sat.\n\nIt was good.\n'
    expect(opened(record, record.doc)).toEqual(['big'])
    expect(opened(record, content)).toEqual(['big', 'good'])
  })

  it('marks what a later change writes inside the writer’s words', () => {
    const record = {
      doc: 'New my own words.\n',
      changes: [{ from: 0, to: 17, removed: 'Old text.' }],
      mine: [{ from: 4, to: 17 }],
    }
    expect(opened(record, 'New my new words.\n')).toEqual(['New', 'new'])
  })

  it('puts back nothing from a record whose changes don’t fit its text', () => {
    const record = {
      doc: 'Short.\n',
      changes: [{ from: 4, to: 40, removed: 'x' }],
      mine: [],
    }
    expect(opened(record, 'Short.\n')).toEqual([])
  })
})
