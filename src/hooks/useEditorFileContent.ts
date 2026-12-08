import { useEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'
import { useFileContentQuery } from './queries/useFileContentQuery'
import { followDisk } from '../lib/editor/disk-sync'

/**
 * Hook that bridges TanStack Query (server state) with Zustand (local editing state)
 *
 * Responsibilities:
 * 1. Fetch file content when currentFile changes
 * 2. Sync query data to store ONLY when appropriate
 * 3. Never overwrite the writer's unsaved edits: a change to the body on disk
 *    is merged into them, and unsaved frontmatter and imports win over disk
 */
export function useEditorFileContent() {
  // Object subscription needs shallow
  const currentFile = useEditorStore(useShallow(state => state.currentFile))
  const projectPath = useProjectStore(state => state.projectPath)

  // Query fetches content based on current file
  const { data, dataUpdatedAt, isLoading, isError, error } =
    useFileContentQuery(projectPath, currentFile?.path || null)

  // Sync query data to local editing state when it arrives
  useEffect(() => {
    if (!data || !currentFile) return

    const {
      isDirty,
      isLoaded,
      frontmatterBaseline,
      rawFrontmatter,
      savedBaseAt,
    } = useEditorStore.getState()

    // A read that started before a save set the base holds older text than
    // the editor, which would look like a change on disk undoing it. The
    // save's own reload brings what's on disk now
    if (savedBaseAt !== null && data.readAt < savedBaseAt) return

    // A change to the body on disk comes into the editor as edits, merged
    // into any unsaved ones (see lib/editor/disk-sync.ts)
    if (isLoaded) followDisk(data.content)

    // Unsaved edits to the frontmatter or imports win over disk
    if (isDirty) return

    // Safe to update - file is saved and matches disk. The first load after
    // opening becomes the baseline. So does a load whose frontmatter isn't
    // what the store last knew was on disk (as loaded, or as our last save
    // wrote it), since that's a change made outside the app. Loads after our
    // own saves leave it alone
    const changedOutside = data.raw_frontmatter !== rawFrontmatter
    useEditorStore.setState({
      editorContent: data.content,
      diskContent: data.content,
      frontmatter: data.frontmatter,
      heldFrontmatter: null,
      rawFrontmatter: data.raw_frontmatter,
      frontmatterBaseline:
        frontmatterBaseline === null || changedOutside
          ? { values: data.frontmatter, raw: data.raw_frontmatter }
          : frontmatterBaseline,
      imports: data.imports,
      isFrontmatterDirty: false, // Reset when loading from disk
      isLoaded: true,
      loadError: null,
      frontmatterError: data.frontmatter_error,
    })
  }, [data, dataUpdatedAt, currentFile])

  // A file that can't be loaded can't be edited, since the editor would only
  // hold an empty placeholder. A failed reload of a loaded file changes
  // nothing: what's in the editor is still the file
  useEffect(() => {
    if (!error || useEditorStore.getState().isLoaded) return
    useEditorStore.setState({
      loadError: error.message,
      heldFrontmatter: null,
    })
  }, [error])

  return { isLoading, isError, error }
}
