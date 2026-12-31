import { describe, it, expect } from 'vitest'
import { editability, editabilityCompartment } from './editability'
import { diskChange } from './disk-sync'
import { loadDocument, readBack, undoHistory } from './load-document'
import { makeEditor } from '@/test/editor'

const editor = (editingPaused: boolean) =>
  makeEditor('before', {
    extensions: [
      undoHistory(),
      editabilityCompartment.of(editability({ isLoaded: true, editingPaused })),
    ],
  })

describe('editability', () => {
  it('refuses changes while editing is paused, but not a file load', () => {
    const view = editor(true)
    expect(view.state.readOnly).toBe(true)
    // What a formatting command, drop or fix does
    view.dispatch({ changes: { from: 0, insert: 'typed ' } })
    expect(view.state.doc.toString()).toBe('before')

    loadDocument(view, 'pulled')
    expect(view.state.doc.toString()).toBe('pulled')
  })

  it('lets a change on disk and the file read back through while paused', () => {
    const view = editor(true)
    view.dispatch({
      changes: { from: 0, insert: 'theirs ' },
      annotations: diskChange.of(true),
    })
    expect(view.state.doc.toString()).toBe('theirs before')
    view.dispatch({
      changes: { from: 0, to: 7 },
      annotations: readBack.of(true),
    })
    expect(view.state.doc.toString()).toBe('before')
  })

  it('allows changes again when the pause ends', () => {
    const view = editor(true)
    view.dispatch({
      effects: editabilityCompartment.reconfigure(
        editability({ isLoaded: true, editingPaused: false })
      ),
    })
    expect(view.state.readOnly).toBe(false)
    view.dispatch({ changes: { from: 0, insert: 'typed ' } })
    expect(view.state.doc.toString()).toBe('typed before')
  })
})
