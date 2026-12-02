import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EditorView } from '@codemirror/view'
import { EditorState, EditorSelection } from '@codemirror/state'
import { transformLineToHeading } from './headings'

// Mock dispatch function
const mockDispatch = vi.fn()

const createMockView = (content: string, cursorPos?: number) => {
  const state = EditorState.create({
    doc: content,
    selection: cursorPos ? EditorSelection.cursor(cursorPos) : undefined,
  })

  return {
    state,
    dispatch: mockDispatch,
  } as unknown as EditorView
}

describe('Markdown Headings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('transformLineToHeading', () => {
    it('should convert plain text to H1', () => {
      const view = createMockView('Hello world', 5)

      const result = transformLineToHeading(view, 1)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 11,
          insert: '# Hello world',
        },
        selection: EditorSelection.cursor(13),
      })
    })

    it('should convert plain text to H2', () => {
      const view = createMockView('Hello world', 5)

      const result = transformLineToHeading(view, 2)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 11,
          insert: '## Hello world',
        },
        selection: EditorSelection.cursor(14),
      })
    })

    it('should convert plain text to H3', () => {
      const view = createMockView('Hello world', 5)

      const result = transformLineToHeading(view, 3)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 11,
          insert: '### Hello world',
        },
        selection: EditorSelection.cursor(15),
      })
    })

    it('should convert plain text to H4', () => {
      const view = createMockView('Hello world', 5)

      const result = transformLineToHeading(view, 4)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 11,
          insert: '#### Hello world',
        },
        selection: EditorSelection.cursor(16),
      })
    })

    it('should convert H1 to plain text', () => {
      const view = createMockView('# Hello world', 5)

      const result = transformLineToHeading(view, 0)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 13,
          insert: 'Hello world',
        },
        selection: EditorSelection.cursor(11),
      })
    })

    it('should convert H2 to H1', () => {
      const view = createMockView('## Hello world', 5)

      const result = transformLineToHeading(view, 1)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 14,
          insert: '# Hello world',
        },
        selection: EditorSelection.cursor(13),
      })
    })

    it('should convert H1 to H3', () => {
      const view = createMockView('# Hello world', 5)

      const result = transformLineToHeading(view, 3)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 13,
          insert: '### Hello world',
        },
        selection: EditorSelection.cursor(15),
      })
    })

    it('should handle heading with multiple hash symbols', () => {
      const view = createMockView('##### Hello world', 5)

      const result = transformLineToHeading(view, 2)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 17,
          insert: '## Hello world',
        },
        selection: EditorSelection.cursor(14),
      })
    })

    it('should handle heading without space after hash', () => {
      const view = createMockView('#Hello world', 5)

      const result = transformLineToHeading(view, 2)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 12,
          insert: '## Hello world',
        },
        selection: EditorSelection.cursor(14),
      })
    })

    it('should handle empty line', () => {
      const view = createMockView('', 0)

      const result = transformLineToHeading(view, 1)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 0,
          insert: '# ',
        },
        selection: EditorSelection.cursor(2),
      })
    })

    it('should handle line with only whitespace', () => {
      const view = createMockView('   ', 1)

      const result = transformLineToHeading(view, 1)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 0,
          to: 3,
          insert: '# ',
        },
        selection: EditorSelection.cursor(2),
      })
    })

    it('should handle multiline document', () => {
      const view = createMockView('Line 1\nLine 2\nLine 3', 8) // cursor on "Line 2"

      const result = transformLineToHeading(view, 2)

      expect(result).toBe(true)
      expect(mockDispatch).toHaveBeenCalledWith({
        changes: {
          from: 7,
          to: 13,
          insert: '## Line 2',
        },
        selection: EditorSelection.cursor(16),
      })
    })
  })
})
