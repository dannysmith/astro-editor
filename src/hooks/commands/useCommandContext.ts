import { useShallow } from 'zustand/react/shallow'
import { useEditorStore } from '../../store/editorStore'
import { useProjectStore } from '../../store/projectStore'
import { useOutsideChangesStore } from '../../store/outsideChangesStore'
import { useCollectionsQuery } from '../queries/useCollectionsQuery'
import { CommandContext } from '../../lib/commands/types'
import { queryClient } from '../../lib/query-client'
import { queryKeys } from '../../lib/query-keys'

/**
 * Creates command context from current app state
 * This provides all the information and actions commands need
 */
export function useCommandContext(): CommandContext {
  // Object subscriptions need shallow
  const currentFile = useEditorStore(useShallow(state => state.currentFile))
  const globalSettings = useProjectStore(
    useShallow(state => state.globalSettings)
  )

  // Primitive subscriptions
  const closeFile = useEditorStore(state => state.closeFile)

  const selectedCollection = useProjectStore(state => state.selectedCollection)
  const projectPath = useProjectStore(state => state.projectPath)
  const setSelectedCollection = useProjectStore(
    state => state.setSelectedCollection
  )
  const setProject = useProjectStore(state => state.setProject)
  const outsideChangedParagraphs = useOutsideChangesStore(
    state => state.paragraphs
  )

  // Get collections data from TanStack Query
  const { data: collections = [] } = useCollectionsQuery(projectPath)

  return {
    currentFile,
    selectedCollection,
    collections,
    projectPath,
    globalSettings,
    outsideChangedParagraphs,
    createNewFile: () => {
      // Dispatch a custom event that Layout can listen to
      window.dispatchEvent(new CustomEvent('create-new-file'))
    },
    setSelectedCollection,
    setProject,
    closeFile,
    reloadCollections: async () => {
      const { projectPath } = useProjectStore.getState()
      if (!projectPath) return
      // Everything read from the project: schemas, file lists and file content.
      // A refetch never replaces unsaved edits (see useEditorFileContent)
      await queryClient.invalidateQueries({
        queryKey: [...queryKeys.all, projectPath],
      })
    },
    openPreferences: () => {
      // Dispatch a custom event that Layout can listen to
      window.dispatchEvent(new CustomEvent('open-preferences'))
    },
    toggleFocusMode: () => {
      window.dispatchEvent(new CustomEvent('toggle-focus-mode'))
    },
    toggleTypewriterMode: () => {
      window.dispatchEvent(new CustomEvent('toggle-typewriter-mode'))
    },
  }
}
