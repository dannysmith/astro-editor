import { describe, it, expect } from 'vitest'
import { undo, undoDepth } from '@codemirror/commands'
import { loadDocument, undoHistory } from './load-document'
import { makeEditor } from '@/test/editor'

const editor = (doc: string) => makeEditor(doc, { extensions: undoHistory() })

describe('loadDocument', () => {
  it("keeps undo from reaching the previous file's text", () => {
    const view = editor('File A')
    view.dispatch({ changes: { from: 6, insert: ' typed' } })
    expect(undoDepth(view.state)).toBe(1)

    loadDocument(view, 'File B')
    expect(undoDepth(view.state)).toBe(0)
    undo(view)

    expect(view.state.doc.toString()).toBe('File B')
  })

  it('records edits made after the load', () => {
    const view = editor('')
    loadDocument(view, 'File B')
    view.dispatch({ changes: { from: 6, insert: '!' } })

    undo(view)

    expect(view.state.doc.toString()).toBe('File B')
  })

  it('places the cursor where asked', () => {
    const view = editor('Old')
    loadDocument(view, 'New text', { anchor: 3 })
    expect(view.state.selection.main.anchor).toBe(3)
  })
})
