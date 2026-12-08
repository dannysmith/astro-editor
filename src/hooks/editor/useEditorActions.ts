import { useCallback } from 'react'
import {
  info,
  error as logError,
  warn as logWarn,
} from '@tauri-apps/plugin-log'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { commands, type DirectoryScanResult, type JsonValue } from '@/types'
import type { ProjectScan } from '@/lib/bindings'
import { useEditorStore } from '../../store/editorStore'
import { useProjectStore } from '../../store/projectStore'
import { saveRecoveryData, saveCrashReport } from '../../lib/recovery'
import { toast } from '../../lib/toast'
import { queryKeys } from '../../lib/query-keys'
import {
  deserializeCompleteSchema,
  frontmatterSchema,
  type SchemaField,
} from '../../lib/schema'
import { isBackToBaseline } from '../../lib/files/frontmatter-baseline'
import { openProjectForLink } from '../../lib/projects/actions'
import { renameUnderWay } from '../../lib/files/rename'
import { queueWrite } from '../../lib/files/write-queue'
import {
  applyChanges,
  followDisk,
  mergeChanges,
} from '../../lib/editor/disk-sync'
import { entrySaved } from '../../lib/editor/extensions/outside-changes/records'

/**
 * The entries with saves under way or queued, by the generation they were
 * opened as: how many, and the newest body any of them took with the base it
 * was taken over. The open entry's body and base are the store's, but once
 * it's left, the store holds another entry's, so its saves take them from
 * here
 */
const saving = new Map<number, { saves: number; body: string; base: string }>()

/** The body to write and the base to write it over, as a write runs */
function draftOf(generation: number) {
  const state = useEditorStore.getState()
  if (state.openGeneration === generation) {
    return { body: state.editorContent, base: state.diskContent }
  }
  const { body, base } = saving.get(generation)!
  return { body, base }
}

/**
 * Sets the base of the entry opened as `generation`, as a save wrote it (the
 * body as it reads back). Reads of the open entry that started before then
 * are ignored (see useEditorFileContent)
 */
function setBase(generation: number, base: string) {
  const state = useEditorStore.getState()
  if (state.openGeneration === generation) {
    useEditorStore.setState({
      diskContent: base,
      baseSaves: state.baseSaves + 1,
    })
  } else {
    saving.get(generation)!.base = base
  }
}

/**
 * Saves the open file: writes its body, imports and frontmatter (edited
 * values spliced into the frontmatter's text, see below), marks it clean if
 * nothing changed meanwhile, and refreshes the queries that show it. On
 * failure, writes recovery data and a crash report and keeps the file dirty.
 * It reads the store as soon as it's called, even if its write has to queue,
 * which switching files relies on.
 * Plain function rather than inline in the hook so the React Compiler can
 * compile the hook (it can't handle `throw` inside `try`).
 */
async function saveCurrentFile(
  queryClient: QueryClient,
  showToast: boolean
): Promise<void> {
  const {
    currentFile,
    editorContent,
    diskContent,
    frontmatter,
    rawFrontmatter,
    frontmatterBaseline,
    isFrontmatterDirty,
    imports,
    isLoaded,
    openGeneration,
  } = useEditorStore.getState()
  // Until the file has loaded, the store holds an empty placeholder, which
  // must never be written over it
  if (!currentFile || !isLoaded) return

  // Get project path using direct store access pattern
  const { projectPath } = useProjectStore.getState()

  if (!projectPath) {
    throw new Error('No project path available')
  }

  // The newest body of this entry, for its saves still to write if it's left
  const entry = saving.get(openGeneration) ?? {
    saves: 0,
    body: editorContent,
    base: diskContent,
  }
  entry.saves++
  entry.body = editorContent
  entry.base = diskContent
  saving.set(openGeneration, entry)

  try {
    // The collection's schema fields, from the query cache, for their order,
    // which hold dates, and to compare with the baseline
    let fields: SchemaField[] | null = null
    const scan = queryClient.getQueryData<ProjectScan>(
      queryKeys.collections(projectPath)
    )
    const collection = scan?.collections.find(
      c => c.name === currentFile.collection
    )
    // Only with the whole schema: without it, the keys would just be sorted
    // alphabetically
    const reorderFrontmatter =
      (scan?.projectSettings.reorderFrontmatter.value ?? false) &&
      collection?.schemaStatus === 'complete'
    try {
      const schema = collection?.completeSchema
        ? deserializeCompleteSchema(collection.completeSchema)
        : null
      fields = schema?.fields ?? null
    } catch (error) {
      void logWarn(`Could not get schema fields: ${String(error)}`)
    }

    // If the file is being renamed, save to its new path, not the old one,
    // waiting for it in the write queue (below), so this save still writes
    // in the order it was asked for. The rename never waits on the queue
    const rename = renameUnderWay(currentFile.path)

    // Unedited frontmatter is written back as it is on disk. Edited, its
    // values are spliced into the baseline's text (the frontmatter as the
    // file was opened, or last changed outside the app), so the file only
    // ever differs from that by the edits, however many saves came between:
    // a key cleared and retyped goes back where it was, and how one looked
    // halfway through typing doesn't stick. Edited back to the baseline's
    // values, the baseline's text is written as it is
    const backToBaseline =
      isFrontmatterDirty &&
      frontmatterBaseline !== null &&
      isBackToBaseline(frontmatter, frontmatterBaseline, fields ?? [])
    const writeValues = isFrontmatterDirty && !backToBaseline
    const text =
      isFrontmatterDirty && frontmatterBaseline !== null
        ? frontmatterBaseline.raw
        : rawFrontmatter

    // The body is written only over the base, the body AE last read from or
    // wrote to the file. If the body there is anything else, it changed on
    // disk: it's merged in (into the editor, if the file is still open) and
    // the merge is written instead. All of that happens in one turn in the
    // write queue, and each try writes the newest body over the newest base
    // (`draftOf`), so no other save can land between finding a change and
    // writing it, and no save writes an older body over a newer one.
    // Frontmatter and imports are written as held
    const written = await queueWrite(async () => {
      const path = rename ? await rename : currentFile.path
      for (let attempt = 1; attempt <= 3; attempt++) {
        const { body, base } = draftOf(openGeneration)
        const result = await commands.saveMarkdownContent(
          path,
          writeValues ? (frontmatter as Record<string, JsonValue>) : null,
          text,
          body,
          base,
          imports,
          frontmatterSchema(fields ?? []),
          reorderFrontmatter,
          projectPath
        )
        if (result.status === 'error') throw new Error(result.error)
        if (result.data.kind === 'written') {
          setBase(openGeneration, result.data.content)
          return { path, body, block: result.data.frontmatter }
        }
        void info(
          `Save of ${path} found the body changed on disk; merging and saving again`
        )
        const disk = result.data.content
        if (useEditorStore.getState().openGeneration === openGeneration) {
          followDisk(disk)
          setBase(openGeneration, disk)
        } else {
          // The newest body, which a save that started since may have taken
          const entry = saving.get(openGeneration)!
          const merged = mergeChanges(entry.base, entry.body, disk)
          entry.body = applyChanges(merged.changes, entry.body)
          entry.base = disk
          if (merged.conflict) {
            toast.warning(`${currentFile.name} changed on disk as it saved`, {
              description:
                'Where you both changed the same words, both versions are kept.',
            })
          }
        }
      }
      throw new Error('it kept changing on disk')
    })
    const { path } = written
    const content = written.body
    const block = written.block
    entrySaved(path)

    // If a file was opened during the save (openFile saves the outgoing file),
    // the store now holds that file's state: leave it alone. That includes
    // switching away and back, where it holds this file's unloaded placeholder
    const currentState = useEditorStore.getState()
    if (currentState.openGeneration === openGeneration) {
      // Clear auto-save timeout since we just saved
      if (currentState.autoSaveTimeoutId) {
        clearTimeout(currentState.autoSaveTimeoutId)
      }

      // Only mark as clean if content hasn't changed during save (race condition protection)
      // Check the body, imports and frontmatter to avoid dropping unsaved edits
      const contentUnchanged =
        currentState.editorContent === content &&
        currentState.imports === imports
      const frontmatterUnchanged =
        JSON.stringify(currentState.frontmatter) === JSON.stringify(frontmatter)

      const stillDirty = !contentUnchanged || !frontmatterUnchanged
      useEditorStore.setState({
        autoSaveTimeoutId: null,
        isDirty: stillDirty,
        isFrontmatterDirty:
          currentState.isFrontmatterDirty || !frontmatterUnchanged,
        lastSaveTimestamp: Date.now(),
        // What's on disk now. A load that brings anything else is a change
        // made outside the app (see useEditorFileContent)
        rawFrontmatter: block,
        // Edits made during the save start the clock again
        dirtySince: stillDirty ? Date.now() : null,
      })
      // Their auto-save timer was cleared above, so they need another
      if (stillDirty) useEditorStore.getState().scheduleAutoSave()
    }

    // Invalidate queries to update UI
    if (projectPath) {
      // Invalidate file content query to refresh cached content
      void queryClient.invalidateQueries({
        queryKey: queryKeys.fileContent(projectPath, path),
      })

      // The collection's folder listings (root + all subdirectories)
      const directories = [
        ...queryKeys.all,
        projectPath,
        currentFile.collection,
        'directory',
      ]
      if (isFrontmatterDirty) {
        // The sidebar and entry pickers show titles, dates and ids, which come
        // from the frontmatter (a `slug` is the id)
        void queryClient.invalidateQueries({ queryKey: directories })
        void queryClient.invalidateQueries({
          queryKey: queryKeys.collectionFiles(
            projectPath,
            currentFile.collection
          ),
        })
      } else {
        // A body-only save changes only the file's modified time, which the
        // sidebar can sort by. Updating it in place saves re-reading every
        // file in the folder on each auto-save. A write marks a listing fresh,
        // so listings waiting to be re-read (after a change outside the app)
        // and listings without the file are left alone
        const lastModified = Math.floor(Date.now() / 1000)
        queryClient.setQueriesData<DirectoryScanResult>(
          {
            queryKey: directories,
            predicate: query => !query.state.isInvalidated,
          },
          data => {
            if (!data?.files.some(file => file.path === path)) return undefined
            return {
              ...data,
              files: data.files.map(file =>
                file.path === path
                  ? { ...file, last_modified: lastModified }
                  : file
              ),
            }
          }
        )
      }
    }

    // Show success toast only if requested
    if (showToast) {
      toast.success('File saved successfully')
    }
  } catch (error) {
    void logError(`Save failed: ${String(error)}`)
    void info('Attempting to save recovery data...')

    // Save recovery data for the file that failed: the store's latest edits
    // if it's still open, otherwise what this save tried to write
    const state = useEditorStore.getState()
    const stillOpen = state.openGeneration === openGeneration
    const recovered = await saveRecoveryData(
      stillOpen
        ? {
            currentFile: state.currentFile,
            projectPath,
            editorContent: state.editorContent,
            frontmatter: state.frontmatter,
          }
        : {
            currentFile,
            projectPath,
            // The newest body this entry's saves had, with anything merged
            editorContent: entry.body,
            frontmatter,
          }
    )

    const reason =
      error instanceof Error ? error.message : 'Unknown error occurred'
    // One toast, replaced by each failure, while saving keeps failing
    toast.error('Save failed', {
      id: 'save-failed',
      description: `Could not save file: ${reason}.${recovered ? ' Recovery data has been saved.' : ''}`,
    })

    // Save crash report
    await saveCrashReport(error as Error, {
      currentFile: currentFile.path,
      projectPath: projectPath || undefined,
      action: 'save',
    })

    // Keep the file marked as dirty since save failed. Restarting the clock
    // for the forced save means it's retried every 10 seconds while the
    // writer types, not on every keystroke. Another file may have opened
    // while the recovery data was written
    if (useEditorStore.getState().openGeneration === openGeneration) {
      useEditorStore.setState({ isDirty: true, dirtySince: Date.now() })
    }
  } finally {
    if (--entry.saves === 0) saving.delete(openGeneration)
  }
}

/**
 * Editor action hooks following the Hybrid Action Hooks pattern.
 *
 * User-triggered actions (like save, delete) live in hooks, which have natural
 * access to both Zustand stores (via getState()) and TanStack Query data.
 * State-triggered actions (like auto-save) live in stores and call these hooks
 * via registered callbacks, which read query data directly rather than
 * firing events for a hook to pick up.
 */
export function useEditorActions() {
  const queryClient = useQueryClient()

  const saveFile = useCallback(
    (showToast = true) => saveCurrentFile(queryClient, showToast),
    [queryClient]
  )

  /**
   * Opens a file by absolute path. Used by `astro-editor://open?path=...` deep
   * links (which focus the window first) and the dev-only agent bridge.
   *
   * Resolves the file against the *known* projects (the registry), switching
   * projects if needed, then reuses `openFile` — the same path the sidebar uses.
   */
  const openFileByPath = useCallback(async (filePath: string) => {
    // Only Markdown/MDX files are openable.
    const lower = filePath.toLowerCase()
    if (!lower.endsWith('.md') && !lower.endsWith('.mdx')) {
      toast.error('Astro Editor can only open .md or .mdx files')
      return
    }

    const projectPath = await openProjectForLink(filePath)
    if (!projectPath) return

    // Resolve the file to a FileEntry within the project (reuses the Rust scan).
    const result = await commands.resolveFileEntry(filePath, projectPath)

    if (result.status === 'error') {
      toast.error("Couldn't open that file", { description: result.error })
      await logError(`Deep link resolve failed: ${result.error}`)
      return
    }

    if (!result.data) {
      // Project is now open, but the file isn't part of a loadable collection.
      toast.warning("Couldn't find that file in the project", {
        description: 'It may not be part of a content collection.',
      })
      return
    }

    useEditorStore.getState().openFile(result.data)
    await info(`Deep link opened file: ${result.data.id}`)
  }, [])

  return { saveFile, openFileByPath }
}
