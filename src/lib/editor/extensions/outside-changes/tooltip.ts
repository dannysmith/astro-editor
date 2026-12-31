/**
 * The tooltip for an outside change, shown when the pointer rests on it: what
 * the text was, and buttons to accept or revert the change. Editing the text
 * is the other way to deal with it, so the tooltip waits a little longer
 * than Harper's before it shows.
 */

import {
  activateHover,
  closeHoverTooltips,
  EditorView,
  hoverTooltip,
} from '@codemirror/view'
import { action, element, tooltipTheme as sharedTheme } from '../tooltips'
import {
  acceptChange,
  type Change,
  changeAt,
  changesField,
  nextParagraph,
  revertChange,
} from './state'

/** How long the pointer rests on a change before its tooltip shows, in ms */
const HOVER_TIME = 400

function renderChange(view: EditorView, change: Change) {
  const { accepted } = view.state.field(changesField)
  const was =
    accepted?.sliceString(change.acceptedFrom, change.acceptedTo).trim() ?? ''
  const added = view.state.sliceDoc(change.from, change.to).trim() !== ''
  const kind = !added ? 'Removed' : was ? 'Was' : 'Added'
  const dom = element(
    'div',
    'cm-outside-change',
    element('div', 'cm-tooltip-kind', kind),
    ...(was ? [element('div', 'cm-outside-change-was', was)] : []),
    element(
      'div',
      'cm-tooltip-actions',
      // Either way, focus goes back to the text (from the button, if the
      // tooltip was shown from the keyboard)
      action('cm-tooltip-action', 'Accept', () => {
        acceptChange(view, change)
        view.focus()
      }),
      action(
        'cm-tooltip-action',
        !added ? 'Restore' : was ? 'Revert' : 'Remove',
        () => {
          revertChange(view, change)
          view.focus()
        }
      )
    )
  )
  // Shown from the keyboard, Escape goes back to the text
  dom.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    view.dispatch({ effects: closeHoverTooltips })
    view.focus()
  })
  return dom
}

/**
 * Shows the tooltip of the change at the cursor, until the selection moves
 * or the text changes. With `focus`, its Accept button takes focus, so it
 * can be used from the keyboard
 */
export function showChangeTooltip(view: EditorView, focus = false): boolean {
  const pos = view.state.selection.main.head
  const found = changeAt(view.state, pos, 1) ?? changeAt(view.state, pos, -1)
  if (!found) return false
  activateHover(view, found.span.from, 1, {
    tooltip: changeTooltip,
    until: tr => tr.docChanged || tr.selection !== undefined,
  })
  if (focus) {
    view.dom
      .querySelector<HTMLButtonElement>('.cm-outside-change .cm-tooltip-action')
      ?.focus()
  }
  return true
}

/** Goes to the next paragraph with changes, and shows its first change */
export function showNextChange(view: EditorView): boolean {
  if (!nextParagraph(view)) return false
  showChangeTooltip(view)
  return true
}

export const changeTooltip = hoverTooltip(
  (view, pos, side) => {
    const found = changeAt(view.state, pos, side)
    if (!found) return null
    // Over the marked text the pointer is on, which in a change of several
    // paragraphs may be far from where the change starts
    return {
      pos: found.span.from,
      end: found.span.to,
      above: true,
      create: () => ({ dom: renderChange(view, found.change) }),
    }
  },
  // A tooltip left open would act on a change that has since moved
  { hoverTime: HOVER_TIME, hideOnChange: true }
)

export const tooltipTheme = [
  sharedTheme,
  EditorView.theme({
    // What the text was, in the editor's typeface, cut short after a few lines
    '.cm-outside-change-was': {
      padding: '4px 12px 0',
      fontFamily: 'var(--editor-font-family)',
      fontVariationSettings: 'var(--editor-font-variation-settings)',
      fontSize: '15px',
      whiteSpace: 'pre-wrap',
      display: '-webkit-box',
      WebkitLineClamp: '4',
      WebkitBoxOrient: 'vertical',
      overflow: 'hidden',
    },
    // Accept, in the text colour; reverting is quieter
    '.cm-outside-change .cm-tooltip-action:first-child': {
      color: 'var(--popover-foreground)',
    },
  }),
]
