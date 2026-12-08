/**
 * What the editor's hover tooltips share: Harper's issues
 * (`harper/tooltip.ts`) and outside changes (`outside-changes/tooltip.ts`).
 * CodeMirror shows every hover tooltip at a position in one box, styled here,
 * with a small heading saying what it is and a row of quiet actions at the
 * foot.
 */

import { EditorView } from '@codemirror/view'

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  node.append(...children)
  return node
}

/**
 * A text button. A click doesn't take focus from the editor, so it keeps its
 * selection; focused from the keyboard, Enter and Space press it
 */
export function action(className: string, label: string, run: () => void) {
  const button = element('button', className, label)
  button.type = 'button'
  button.addEventListener('mousedown', event => event.preventDefault())
  button.addEventListener('click', run)
  return button
}

export const tooltipTheme = EditorView.theme({
  '.cm-tooltip.cm-tooltip-hover': {
    backgroundColor: 'var(--popover)',
    color: 'var(--popover-foreground)',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    boxShadow: '0 4px 16px var(--editor-color-tooltip-shadow)',
    fontFamily: 'var(--font-ui, -apple-system, sans-serif)',
    fontSize: '13px',
    lineHeight: '1.4',
    width: 'max-content',
    maxWidth: '20rem',
    overflow: 'hidden',
  },
  '.cm-tooltip-kind': {
    padding: '9px 12px 0',
    fontSize: '11px',
    color: 'var(--muted-foreground)',
  },
  '.cm-tooltip-actions': {
    display: 'flex',
    gap: '14px',
    marginTop: '10px',
    padding: '6px 12px 7px',
    borderTop: '1px solid var(--border)',
  },
  '.cm-tooltip-action': {
    font: 'inherit',
    fontSize: '12px',
    color: 'var(--muted-foreground)',
    background: 'none',
    border: 'none',
    padding: '0',
    cursor: 'pointer',
  },
  '.cm-tooltip-action:hover': { color: 'var(--popover-foreground)' },
})
