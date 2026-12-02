import { EditorView } from '@codemirror/view'
import { EditorSelection } from '@codemirror/state'
import { HeadingLevel } from './types'

/**
 * Transform current line to a specific heading level or plain text
 * @param view - CodeMirror editor view
 * @param level - Heading level (0 for plain text, 1-4 for headings)
 * @returns true if the command was handled
 */
export const transformLineToHeading = (
  view: EditorView,
  level: HeadingLevel
): boolean => {
  const { state } = view
  const { from } = state.selection.main
  const line = state.doc.lineAt(from)
  const lineText = line.text

  // Remove existing heading markers (if any)
  const cleanedText = lineText.replace(/^#+\s*/, '').trim()

  // Create new text based on desired level
  let newLineText: string
  if (level === 0) {
    // Plain text - just the cleaned text
    newLineText = cleanedText
  } else {
    // Add heading markers
    const markers = '#'.repeat(level)
    newLineText = cleanedText ? `${markers} ${cleanedText}` : `${markers} `
  }

  // Replace the entire line
  view.dispatch({
    changes: {
      from: line.from,
      to: line.to,
      insert: newLineText,
    },
    selection: EditorSelection.cursor(line.from + newLineText.length),
  })

  return true
}
