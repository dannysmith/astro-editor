import React from 'react'
import { useEditorStore } from '../../store/editorStore'
import { HarperChecks } from './HarperChecks'
import { HarperIssues } from './HarperIssues'
import { HighlightsMenu } from './HighlightsMenu'
import { OutsideChangesSummary, OutsideChangesSwitch } from './OutsideChanges'
import { WordCount } from './WordCount'

/**
 * The right sidebar's Copyedit tab: the part-of-speech highlights, the
 * outside changes switch, Harper's checks, and the issues Harper found, with
 * the outside changes and the word count kept below them.
 */
export const CopyeditPanel: React.FC = () => {
  const hasFile = useEditorStore(state => state.currentFile !== null)

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        <HighlightsMenu />
        <OutsideChangesSwitch />
        <HarperChecks />
        <HarperIssues />
      </div>
      {hasFile && (
        <footer className="space-y-1 border-t px-4 py-2 text-xs text-muted-foreground">
          <OutsideChangesSummary />
          <WordCount />
        </footer>
      )}
    </div>
  )
}
