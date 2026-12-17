import { create } from 'zustand'

interface OutsideChangesState {
  /** Paragraphs in the open document with outside changes not yet accepted */
  paragraphs: number
  setParagraphs: (paragraphs: number) => void
}

/**
 * The open document's outside changes. The editor extension
 * (`lib/editor/extensions/outside-changes/`) publishes them and the Copyedit
 * panel shows them.
 */
export const useOutsideChangesStore = create<OutsideChangesState>()(set => ({
  paragraphs: 0,
  setParagraphs: paragraphs => set({ paragraphs }),
}))
