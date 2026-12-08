import { describe, expect, it, onTestFinished } from 'vitest'
import { makeEditor } from '@/test/editor'
import { changesField, setAccepted, textOf } from './state'
import { changeTooltip, showChangeTooltip } from './tooltip'

/** A view of `doc` on the page, with `accepted` as its accepted text */
function changedView(accepted: string, doc: string) {
  const view = makeEditor(doc, { extensions: [changesField, changeTooltip] })
  document.body.append(view.dom)
  onTestFinished(() => view.dom.remove())
  view.dispatch({
    effects: setAccepted.of({ accepted: textOf(accepted), mine: [] }),
  })
  return view
}

const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('.cm-tooltip-action')].find(
    b => b.textContent === label
  )

describe('an outside change from the keyboard', () => {
  it('shows the change at the cursor with Accept focused, and accepts it', () => {
    const view = changedView('A cat sat.\n', 'A dog sat.\n')
    view.dispatch({ selection: { anchor: 3 } })

    expect(showChangeTooltip(view, true)).toBe(true)
    expect(document.activeElement).toBe(button('Accept'))

    // Enter and Space press a focused button with a click
    button('Accept')!.click()
    expect(view.state.field(changesField).accepted).toBeNull()
  })

  it('reverts with the second button', () => {
    const view = changedView('A cat sat.\n', 'A dog sat.\n')
    view.dispatch({ selection: { anchor: 3 } })
    showChangeTooltip(view, true)
    button('Revert')!.click()
    expect(view.state.doc.toString()).toBe('A cat sat.\n')
  })

  it('goes back to the text with Escape', () => {
    const view = changedView('A cat sat.\n', 'A dog sat.\n')
    view.dispatch({ selection: { anchor: 3 } })
    showChangeTooltip(view, true)
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )
    expect(view.hasFocus).toBe(true)
    expect(button('Accept')).toBeUndefined()
  })

  it('shows nothing away from a change', () => {
    const view = changedView('A cat sat.\n', 'A dog sat.\n')
    view.dispatch({ selection: { anchor: 9 } })
    expect(showChangeTooltip(view, true)).toBe(false)
  })
})
