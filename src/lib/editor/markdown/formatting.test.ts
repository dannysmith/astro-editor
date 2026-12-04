import { describe, it, expect } from 'vitest'
import { editorWith, marked } from '@/test/editor'
import { toggleMarkdown, createMarkdownLink } from './formatting'

describe('toggleMarkdown', () => {
  it.each([
    ['**', '«Hello» world', '**«Hello»** world'],
    ['*', 'Hello «world»', 'Hello *«world»*'],
    ['**', 'Hello| world', 'Hello**|** world'],
    ['**', 'Hello **«world»** test', 'Hello «world» test'],
    ['*', 'Hello *«world»* test', 'Hello «world» test'],
    ['**', '**«Hello»**', '«Hello»'],
  ])('toggles %s: %s → %s', (marker, before, after) => {
    const view = editorWith(before)

    expect(toggleMarkdown(view, marker)).toBe(true)
    expect(marked(view)).toBe(after)
  })
})

describe('createMarkdownLink', () => {
  it('links the selected text with the cursor ready for the URL', () => {
    const view = editorWith('«Hello» world')

    expect(createMarkdownLink(view)).toBe(true)
    expect(marked(view)).toBe('[Hello](|) world')
  })

  it('inserts a link with its text selected when nothing is selected', () => {
    const view = editorWith('Hello| world')

    expect(createMarkdownLink(view)).toBe(true)
    expect(marked(view)).toBe('Hello[«text»]() world')
  })

  it.each([
    [
      'Visit [Google](https://go|ogle.com) today',
      'Visit [Google](«https://google.com») today',
    ],
    [
      'Visit [Go|ogle](https://google.com) today',
      'Visit [Google](«https://google.com») today',
    ],
    [
      'Visit |[Google](https://google.com) today',
      'Visit [Google](«https://google.com») today',
    ],
    [
      'Visit [Google](https://google.com)| today',
      'Visit [Google](«https://google.com») today',
    ],
    [
      'Visit [Google](https://google.com) and [GitHub](https://git|hub.com)',
      'Visit [Google](https://google.com) and [GitHub](«https://github.com»)',
    ],
    ['Visit [Go|ogle]()', 'Visit [Google](|)'],
  ])('selects the URL of the link at the cursor: %s', (before, after) => {
    const view = editorWith(before)

    expect(createMarkdownLink(view)).toBe(true)
    expect(marked(view)).toBe(after)
  })
})
