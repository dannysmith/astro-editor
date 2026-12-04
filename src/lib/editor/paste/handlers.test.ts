import { describe, it, expect } from 'vitest'
import { EditorState, EditorSelection } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import { editorWith, marked } from '@/test/editor'
import { handlePaste, isClipboardUrl, markdownToPaste } from './handlers'

/** A paste of plain text as WebKit gives it, or of nothing */
const paste = (text: string | null) =>
  ({
    clipboardData:
      text === null
        ? null
        : {
            types: ['text/plain'],
            files: [],
            getData: (type: string) => (type === 'text/plain' ? text : ''),
          },
  }) as unknown as ClipboardEvent

describe('isClipboardUrl', () => {
  it.each([
    ['https://example.com', true],
    ['  https://example.com  ', true],
    ['not a url', false],
    ['', false],
    [null, false],
  ])('%j: %s', (text, expected) => {
    expect(isClipboardUrl(text)).toBe(expected)
  })
})

describe('handlePaste', () => {
  it.each([
    [
      'https://example.com',
      '«Hello» world',
      '[Hello](«https://example.com») world',
    ],
    [
      '  https://example.com\n',
      '«Hello» world',
      '[Hello](«https://example.com») world',
    ],
    [
      'https://example.com',
      '«Hello\nworld»',
      '[Hello\nworld](«https://example.com»)',
    ],
    // Spaces selected around the text stay outside the link
    [
      'https://example.com',
      'Read «this awesome »post',
      'Read [this awesome](«https://example.com») post',
    ],
    [
      'https://example.com',
      'Read« this» post',
      'Read [this](«https://example.com») post',
    ],
  ])(
    'pasting %j over selected text links it and selects the URL: %j',
    (clipboard, before, after) => {
      const view = editorWith(before)

      expect(handlePaste(view, paste(clipboard))).toBe(true)
      expect(marked(view)).toBe(after)
    }
  )

  it.each([
    ['text that is not a URL', 'just text', '«Hello» world'],
    ['a URL with nothing selected', 'https://example.com', 'Hello| world'],
    ['a URL over selected spaces', 'https://example.com', 'Hello«   »world'],
    ['an empty clipboard', '', '«Hello» world'],
    ['no clipboard', null, '«Hello» world'],
  ])('leaves %s to the default paste', (_, clipboard, markup) => {
    const view = editorWith(markup)

    expect(handlePaste(view, paste(clipboard))).toBe(false)
    expect(marked(view)).toBe(markup)
  })
})

describe('markdownToPaste', () => {
  const state = (doc: string, cursor: number) =>
    EditorState.create({
      doc,
      selection: EditorSelection.cursor(cursor),
      extensions: markdown(),
    })
  const clipboard = (data: Record<string, string>) =>
    ({
      types: Object.keys(data),
      getData: (type: string) => data[type] ?? '',
    }) as unknown as DataTransfer

  const rich = {
    'text/html': '<p>Some <b>bold</b> text</p>',
    'text/plain': 'Some bold text',
  }

  it('converts copied rich text', () => {
    expect(markdownToPaste(state('', 0), clipboard(rich))).toBe(
      'Some **bold** text'
    )
  })

  it('pastes the plain text when there is no formatting to keep', () => {
    const html = { 'text/html': '<p>5 * 3</p>', 'text/plain': '5 * 3' }
    expect(markdownToPaste(state('', 0), clipboard(html))).toBeNull()
    expect(
      markdownToPaste(state('', 0), clipboard({ 'text/plain': 'Text' }))
    ).toBeNull()
  })

  it('pastes the plain text of code copied from VS Code', () => {
    const vscode = { ...rich, 'vscode-editor-data': '{"mode":"typescript"}' }
    expect(markdownToPaste(state('', 0), clipboard(vscode))).toBeNull()
  })

  it('pastes the plain text into code', () => {
    const doc = 'Text\n\n```js\nconst a = 1\n```\n'
    expect(markdownToPaste(state(doc, 12), clipboard(rich))).toBeNull()
    expect(markdownToPaste(state(doc, 2), clipboard(rich))).not.toBeNull()
  })
})
