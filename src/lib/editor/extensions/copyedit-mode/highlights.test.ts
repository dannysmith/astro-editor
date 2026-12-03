import { describe, it, expect, beforeEach } from 'vitest'
import type { Highlights } from '@/lib/bindings'
import { useProjectStore } from '@/store/projectStore'
import { makeGlobalSettings } from '@/test/fixtures'
import { mockCommands } from '@/test/ipc'
import {
  readHighlights,
  toggleAllHighlights,
  toggleHighlight,
} from './highlights'

const off: Highlights = makeGlobalSettings().general.highlights

function withHighlights(highlights: Partial<Highlights>) {
  useProjectStore.setState({
    globalSettings: makeGlobalSettings({
      highlights: { ...off, ...highlights },
    }),
  })
}

// updateGlobalSettings sets the store before it saves, so these read it at once
const current = () => readHighlights(useProjectStore.getState().globalSettings)

describe('copyedit highlights', () => {
  beforeEach(() => {
    mockCommands({ saveGlobalSettings: () => null })
    withHighlights({})
  })

  it('treats every highlight as off until the settings have loaded', () => {
    expect(readHighlights(null)).toEqual(off)
  })

  it('toggles one highlight and leaves the others', () => {
    withHighlights({ verbs: true })
    toggleHighlight('nouns')
    expect(current()).toEqual({ ...off, nouns: true, verbs: true })
  })

  it('hides them all when any is on', () => {
    withHighlights({ adverbs: true })
    toggleAllHighlights()
    expect(current()).toEqual(off)
  })

  it('shows them all when none is on', () => {
    toggleAllHighlights()
    expect(Object.values(current()).every(Boolean)).toBe(true)
  })
})
