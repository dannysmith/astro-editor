import { describe, it, expect } from 'vitest'
import { makeEditor } from '@/test/editor'
import { transformLineToHeading } from './headings'

describe('transformLineToHeading', () => {
  // `|` is the cursor
  it.each([
    [1, 'Hel|lo world', '# Hello world|'],
    [4, 'Hel|lo world', '#### Hello world|'],
    [0, '# Hel|lo world', 'Hello world|'],
    [1, '##### Hel|lo world', '# Hello world|'],
    [2, '#Hel|lo world', '## Hello world|'],
    [1, '|', '# |'],
    [1, ' | ', '# |'],
    [2, 'Line 1\nLi|ne 2\nLine 3', 'Line 1\n## Line 2|\nLine 3'],
  ] as const)('level %i: %j → %j', (level, before, after) => {
    const view = makeEditor(before.replaceAll('|', ''), {
      selection: { anchor: before.indexOf('|') },
    })

    expect(transformLineToHeading(view, level)).toBe(true)
    const text = view.state.doc.toString()
    const cursor = view.state.selection.main.head
    expect(`${text.slice(0, cursor)}|${text.slice(cursor)}`).toBe(after)
  })
})
