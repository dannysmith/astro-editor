import type { FileEntry, Collection } from '@/types'
import type { GlobalSettings } from '@/lib/bindings'

/**
 * Command system types for the application command palette
 */

export interface CommandContext {
  // Current application state
  currentFile: FileEntry | null
  selectedCollection: string | null
  collections: Collection[]
  projectPath: string | null
  globalSettings: GlobalSettings | null
  /** Paragraphs in the open file with outside changes not yet accepted */
  outsideChangedParagraphs: number

  // Store actions
  createNewFile: () => void
  setSelectedCollection: (collection: string | null) => void
  setProject: (path: string) => void
  /** Saves the open file, then closes it */
  closeFile: () => Promise<void>
  /** Refetches everything read from the project; resolves once it's done */
  reloadCollections: () => Promise<void>
  openPreferences: () => void
  toggleFocusMode: () => void
  toggleTypewriterMode: () => void
}

export interface AppCommand {
  id: string
  label: string
  description?: string
  icon?: React.ComponentType<{ className?: string }>
  group:
    | 'file'
    | 'navigation'
    | 'project'
    | 'ide'
    | 'settings'
    | 'copyedit'
    | 'help'
  execute: (context: CommandContext) => void | Promise<void>
  isAvailable: (context: CommandContext) => boolean
}

export interface CommandGroup {
  heading: string
  commands: AppCommand[]
}
