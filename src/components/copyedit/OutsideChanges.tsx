import React from 'react'
import type { EditorView } from '@codemirror/view'
import { useOutsideChangesStore } from '../../store/outsideChangesStore'
import { useProjectStore } from '../../store/projectStore'
import { getCurrentEditorView } from '../../lib/editor/editor-view-ref'
import {
  acceptAll,
  showNextChange,
  readOutsideChanges,
  setOutsideChanges,
} from '../../lib/editor/extensions/outside-changes'
import { FieldLabel } from '../ui/field'
import { Switch } from '../ui/switch'

/**
 * The switch for outside changes, a global setting, with a dot in the colour
 * they're marked in
 */
export const OutsideChangesSwitch: React.FC = () => {
  const on = useProjectStore(state => readOutsideChanges(state.globalSettings))
  const id = React.useId()

  return (
    <section className="flex items-center justify-between gap-3">
      <FieldLabel htmlFor={id} className="flex items-center gap-2">
        <span
          className="size-2 rounded-full"
          style={{ backgroundColor: 'var(--outside-changes-accent)' }}
        />
        Outside changes
      </FieldLabel>
      <Switch
        id={id}
        checked={on}
        onCheckedChange={checked => void setOutsideChanges(checked)}
      />
    </section>
  )
}

function withView(run: (view: EditorView) => unknown) {
  const view = getCurrentEditorView()
  if (view) run(view)
}

/**
 * How many paragraphs of the open document changed on disk and haven't been
 * accepted, with a way to step through them or accept them all
 */
export const OutsideChangesSummary: React.FC = () => {
  const paragraphs = useOutsideChangesStore(state => state.paragraphs)

  if (paragraphs === 0) return null

  return (
    <div className="space-y-0.5 pb-1">
      <p className="text-foreground">
        {paragraphs} {paragraphs === 1 ? 'paragraph' : 'paragraphs'} changed on
        disk
      </p>
      <p className="flex flex-wrap gap-x-3">
        <button
          type="button"
          className="hover:text-foreground"
          onClick={() => withView(showNextChange)}
        >
          Next
        </button>
        <button
          type="button"
          className="hover:text-foreground"
          onClick={() => withView(acceptAll)}
        >
          Accept all
        </button>
      </p>
    </div>
  )
}
