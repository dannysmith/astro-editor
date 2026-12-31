import { useEffect } from 'react'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'
import { queryClient } from '../lib/query-client'
import { isFileListing, queryKeys } from '../lib/query-keys'
import { info } from '@tauri-apps/plugin-log'
import { events } from '@/lib/bindings'

// Events for the open file this soon after our own save are probably that
// save, so they don't refresh the file lists
const OWN_SAVE_WINDOW_MS = 3000

/**
 * Handles file-changed events from the Rust watcher
 *
 * Responsibilities:
 * 1. Refresh the sidebar and entry pickers when any content file is added,
 *    removed, renamed or edited outside the app
 * 2. Re-read the open file whenever it changes on disk, even with unsaved
 *    edits. An event from our own save reads back the same text, so the
 *    editor isn't touched; anything else is a real change, merged into any
 *    unsaved edits (see useEditorFileContent)
 */
export function useFileChangeHandler() {
  useEffect(() => {
    const handleFileChanged = (path: string) => {
      const { currentFile, isDirty, lastSaveTimestamp } =
        useEditorStore.getState()
      const { projectPath } = useProjectStore.getState()
      if (!projectPath) return

      const isOpenFile = currentFile?.path === path
      const timeSinceLastSave =
        lastSaveTimestamp === null ? Infinity : Date.now() - lastSaveTimestamp
      const isOwnSave = isOpenFile && timeSinceLastSave < OWN_SAVE_WINDOW_MS

      // Our own saves already update the file list (useEditorActions). Only
      // queries on screen refetch, and scans don't write, so this can't loop
      if (!isOwnSave) {
        void queryClient.invalidateQueries({
          predicate: ({ queryKey }) => isFileListing(queryKey, projectPath),
        })
      }

      // The rest only concerns the open file
      if (!currentFile || !isOpenFile) {
        return
      }

      // Read again, even with unsaved edits: a change to the body is merged
      // into them (useEditorFileContent). Logged only when it's unlikely to
      // be our own save, which happens every few seconds while writing
      if (!isOwnSave) {
        void info(
          `External change detected on ${path} - reading it${isDirty ? ' to merge with unsaved edits' : ''}`
        )
      }
      void queryClient.invalidateQueries({
        queryKey: queryKeys.fileContent(projectPath, currentFile.path),
      })
    }

    const unlisten = events.fileChanged.listen(event => {
      handleFileChanged(event.payload.path)
    })
    return () => void unlisten.then(stop => stop())
  }, [])
}
