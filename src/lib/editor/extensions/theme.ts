/**
 * Editor Theme Extension
 *
 * Defines the visual styling for the CodeMirror editor instance. This includes
 * both core editor styling and extension-specific class definitions.
 *
 * THEMING ARCHITECTURE:
 * All colors and typography use CSS custom properties: colours from the
 * --editor-color-* tokens in src/App.css, typography from
 * src/components/editor/Editor.css. This allows the theme to adapt to
 * light/dark mode without rebuilding the extension.
 *
 * KEY CSS VARIABLES USED:
 * - --editor-color-* : Colors (background, text, heading, mdtag, etc.)
 * - --editor-font-* : Typography (family, size, weight, line-height)
 * - --editor-content-max-width : Content width constraint
 *
 * SECTIONS:
 * 1. Core editor styling (container, content, cursor, selection)
 * 2. Snippet field styling
 * 3. Syntax mark overrides (heading, emphasis, strong marks)
 * 4. Code block background styling
 *
 * NOTE ON !important:
 * Some rules use !important to override dynamically-generated highlight classes.
 * This is intentional and scoped to specific elements we control.
 */

import { EditorView } from '@codemirror/view'

/**
 * Create the editor theme extension
 */
export const createEditorTheme = () => {
  return EditorView.theme({
    '&': {
      backgroundColor: 'var(--editor-color-background)',
      color: 'var(--editor-color-text)',
      containerType: 'inline-size',
      containerName: 'editor',
      height: '100%',
    },
    '.cm-editor': {
      backgroundColor: 'var(--editor-color-background)',
      borderRadius: '0',
      outline: 'none',
    },
    '.cm-content': {
      fontSize: 'var(--editor-font-size)',
      fontFamily: 'var(--editor-font-family)',
      fontWeight: 'var(--editor-font-weight-normal)',
      fontVariationSettings: 'var(--editor-font-variation-settings)',
      letterSpacing: 'var(--editor-letter-spacing)',
      WebkitFontSmoothing: 'antialiased',
      fontSmoothing: 'antialiased',
      lineHeight: 'var(--editor-line-height)',
      // Fills the editor, so a click below the last line still lands in it
      minHeight: '100%',
      maxWidth: 'var(--editor-content-max-width)',
      margin: '0 auto',
      // Room below the text to scroll its end up to the middle of the window
      padding: '40px 0 50vh',
    },
    '.cm-scroller': {
      fontVariantLigatures: 'none', // Disable ligatures to fix cursor positioning with iA Writer Duo
      backgroundColor: 'var(--editor-color-background)',
      // Inside the scroller, so the scrollbar sits at the pane's edge and the
      // margins scroll the text too
      paddingInline: '24px',
    },
    '.cm-focused': {
      outline: 'none',
    },
    '.cm-editor.cm-focused': {
      outline: 'none !important',
    },
    '.cm-line': {
      padding: '0',
    },
    '.cm-cursor': {
      borderLeftColor: 'var(--editor-color-carat)',
      borderLeftWidth: '3px',
      height: '1.1em',
    },
    '.cm-selectionBackground': {
      backgroundColor: 'var(--editor-color-selectedtext-background) !important',
    },
    '.cm-focused .cm-selectionBackground': {
      backgroundColor: 'var(--editor-color-selectedtext-background) !important',
    },
    // URL Alt+Click hover styling
    '&.alt-pressed .cm-content': {
      cursor: 'default',
    },
    '.cm-snippetField': {
      border: '1px solid var(--editor-color-snippet-border)',
      backgroundColor: 'var(--editor-color-background)',
      borderRadius: '1px',
      padding: '1px',
      color: 'var(--editor-color-text)',
    },
    '.cm-snippetFieldPosition': {
      borderLeft: '1px solid var(--editor-color-snippet-border)',
    },
    // Active/focused snippet field
    '.cm-snippetField.cm-focused': {
      backgroundColor: 'var(--editor-color-background)',
      border: '1px solid var(--editor-color-snippet-border-active)',
    },
    // Syntax mark styling - overrides default processingInstruction from @lezer/markdown
    // See syntax-mark-decorations.ts for why this is needed
    '.cm-heading-mark': {
      color: 'var(--editor-color-heading)',
      fontWeight: 'var(--editor-font-weight-bold)',
    },
    '.cm-heading-mark span': {
      color: 'inherit !important',
    },
    '.cm-emphasis-mark': {
      fontStyle: 'italic',
      fontFamily: 'var(--editor-font-family-italic)',
    },
    '.cm-emphasis-mark span': {
      fontStyle: 'inherit !important',
      fontFamily: 'inherit !important',
    },
    '.cm-strong-mark': {
      fontWeight: 'var(--editor-font-weight-bold)',
    },
    '.cm-strong-mark span': {
      fontWeight: 'inherit !important',
    },
    // Fenced code block background
    // Uses semi-transparent background to allow selection layer to show through.
    // The selection layer is positioned behind text content, so opaque backgrounds
    // would completely hide the selection. Transparency maintains visual hierarchy:
    // selection layer (bottom) → line background (middle) → text (top)
    '.cm-codeblock-line': {
      backgroundColor: 'var(--editor-color-codeblock-background)',
    },
    // Rounded corners for first/last lines of code blocks
    '.cm-codeblock-first': {
      borderRadius: '2px 2px 0 0',
    },
    '.cm-codeblock-last': {
      borderRadius: '0 0 2px 2px',
    },
    '.cm-codeblock-only': {
      borderRadius: '2px',
    },
    // Code is highlighted only in the block holding the cursor. Elsewhere its
    // highlight spans take the line's text style. The fence lines keep their
    // mark colours, and opacity (focus mode) is left alone
    '.cm-codeblock-line:not(.cm-codeblock-active, .cm-codeblock-fence) span': {
      color: 'inherit',
      fontWeight: 'inherit',
      fontStyle: 'inherit',
      textDecoration: 'none',
    },
  })
}
