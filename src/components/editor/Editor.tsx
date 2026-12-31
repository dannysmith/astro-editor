import React, { useRef, useEffect, useState, useCallback } from 'react'
import { error as logError } from '@tauri-apps/plugin-log'
import { EditorView } from '@codemirror/view'
import { EditorState, Transaction } from '@codemirror/state'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { useEditorStore } from '../../store/editorStore'
import { useUIStore } from '../../store/uiStore'
import { useComponentBuilderStore } from '../../store/componentBuilderStore'
import { useContentLinkerStore } from '../../store/contentLinkerStore'
import { useProjectStore } from '../../store/projectStore'
import { useEditorSetup, useEditorHandlers } from '../../hooks/editor'
import { useImageHover } from '../../hooks/editor/useImageHover'
import { handleTauriFileDrop } from '../../lib/editor/dragdrop'
import { setCurrentEditorView } from '../../lib/editor/editor-view-ref'
import { loadDocument, readBack } from '../../lib/editor/load-document'
import { diskChange } from '../../lib/editor/disk-sync'
import { proseChanges } from '../../lib/editor/prose-diff'
import { setEditorLanguage } from '../../lib/editor/syntax'
import {
  editability,
  editabilityCompartment,
  isEditable,
  type Editability,
} from '../../lib/editor/editability'
import { ImagePreview } from './ImagePreview'
import { altKeyEffect } from '../../lib/editor/urls'
import { toggleFocusMode } from '../../lib/editor/extensions/focus-mode'
import { toggleTypewriterMode } from '../../lib/editor/extensions/typewriter-mode'
import './Editor.css'
import '../../lib/editor/extensions/copyedit-mode/copyedit-mode.css'

// Extend window to include editor focus tracking
declare global {
  interface Window {
    isEditorFocused: boolean
  }
}

const EditorViewComponent: React.FC = () => {
  const currentFilePath = useEditorStore(state => state.currentFile?.path)
  const projectPath = useProjectStore(state => state.projectPath)
  const focusModeEnabled = useUIStore(state => state.focusModeEnabled)
  const typewriterModeEnabled = useUIStore(state => state.typewriterModeEnabled)
  const editorRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const [isAltPressed, setIsAltPressed] = useState(false)
  const altDispatchedRef = useRef(false) // Track whether we've dispatched Alt effect
  const isProgrammaticUpdate = useRef(false)

  // Typing detection for distraction-free mode
  const typingCharCount = useRef(0)
  const typingResetTimeout = useRef<number | null>(null)

  // Initialize global focus flag (menu state managed in Layout)
  useEffect(() => {
    window.isEditorFocused = false
  }, [])

  const { handleChange, handleFocus, handleBlur } = useEditorHandlers()

  const componentBuilderHandler = useCallback((view: EditorView) => {
    // Only open component builder for .mdx files
    const { currentFile } = useEditorStore.getState()
    if (currentFile?.path.endsWith('.mdx')) {
      useComponentBuilderStore.getState().open(view)
      return true // Indicates we handled the command
    }
    return false // Let CodeMirror handle it (insert comment)
  }, [])

  const contentLinkerHandler = useCallback((view: EditorView) => {
    useContentLinkerStore.getState().open(view)
    return true
  }, [])

  const { extensions, setupCommands, cleanupCommands } = useEditorSetup(
    handleFocus,
    handleBlur,
    {
      componentBuilder: componentBuilderHandler,
      contentLinker: contentLinkerHandler,
    }
  )

  // Track hovered image URLs when Alt is pressed
  const hoveredImage = useImageHover(viewRef, isAltPressed)

  // Handle mode changes - use stable callback with getState() pattern
  const handleModeChange = useCallback(() => {
    // Get fresh values from store using getState() pattern per architecture guide
    const {
      focusModeEnabled: currentFocusMode,
      typewriterModeEnabled: currentTypewriterMode,
    } = useUIStore.getState()

    if (viewRef.current) {
      viewRef.current.dispatch({
        effects: [
          toggleFocusMode.of(currentFocusMode),
          toggleTypewriterMode.of(currentTypewriterMode),
        ],
      })
    }
  }, []) // Stable dependency array per architecture guide

  // Subscribe to mode changes using the stable callback
  useEffect(() => {
    handleModeChange()
  }, [handleModeChange, focusModeEnabled, typewriterModeEnabled])

  // Track Alt key state for URL highlighting
  // Uses ref for dispatch tracking (stable listener) + state for React rendering (useImageHover)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !altDispatchedRef.current) {
        setIsAltPressed(true)
        altDispatchedRef.current = true
        if (viewRef.current) {
          viewRef.current.dispatch({
            effects: altKeyEffect.of(true),
          })
        }
      }
    }

    const handleKeyUp = (e: KeyboardEvent) => {
      if (!e.altKey && altDispatchedRef.current) {
        setIsAltPressed(false)
        altDispatchedRef.current = false
        if (viewRef.current) {
          viewRef.current.dispatch({
            effects: altKeyEffect.of(false),
          })
        }
      }
    }

    // Handle window blur to reset Alt state
    const handleBlur = () => {
      if (altDispatchedRef.current) {
        setIsAltPressed(false)
        altDispatchedRef.current = false
        if (viewRef.current) {
          viewRef.current.dispatch({
            effects: altKeyEffect.of(false),
          })
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleBlur)

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('keyup', handleKeyUp)
      window.removeEventListener('blur', handleBlur)
    }
  }, []) // Stable: ref tracks dispatch state, useState triggers React re-renders

  // Initialize the CodeMirror editor once
  useEffect(() => {
    if (!editorRef.current || viewRef.current) return

    // Get current handlers - capture them at effect creation time
    const currentHandleChange = handleChange
    const currentSetupCommands = setupCommands
    const currentCleanupCommands = cleanupCommands

    // Get initial content directly from store, not from subscription
    const { editorContent } = useEditorStore.getState()

    const startState = EditorState.create({
      doc: editorContent,
      extensions: [
        ...extensions,
        editabilityCompartment.of(editability(useEditorStore.getState())),
        EditorView.updateListener.of(update => {
          // A change on disk puts its text in the store itself
          const fromDisk = update.transactions.some(tr =>
            tr.annotation(diskChange)
          )
          if (update.docChanged && !isProgrammaticUpdate.current && !fromDisk) {
            const newContent = update.state.doc.toString()
            // Use captured handler to avoid infinite loops
            currentHandleChange(newContent)

            // Typing detection for distraction-free mode
            typingCharCount.current++

            // Clear existing timeout
            if (typingResetTimeout.current) {
              clearTimeout(typingResetTimeout.current)
            }

            // Reset counter after 500ms of no typing
            typingResetTimeout.current = window.setTimeout(() => {
              typingCharCount.current = 0
            }, 500)

            // Hide bars after 4 characters
            if (typingCharCount.current >= 4) {
              useUIStore.getState().handleTypingInEditor()
              typingCharCount.current = 0
            }
          }
        }),
      ],
    })

    const view = new EditorView({
      state: startState,
      parent: editorRef.current,
    })

    viewRef.current = view
    setCurrentEditorView(view)

    // Set up commands once the view is ready
    currentSetupCommands(view)

    // Set up Tauri event listeners now that view is ready
    let unlistenDrop: UnlistenFn | null = null
    const setupTauriListeners = async () => {
      try {
        unlistenDrop = await listen('tauri://drag-drop', event => {
          void handleTauriFileDrop(event.payload, view)
        })
      } catch (error) {
        void logError(
          `Failed to setup Tauri drag-drop listener: ${String(error)}`
        )
      }
    }
    void setupTauriListeners()

    return () => {
      view.destroy()
      viewRef.current = null
      setCurrentEditorView(null)
      currentCleanupCommands()

      // Clean up Tauri listeners
      if (unlistenDrop) {
        unlistenDrop()
      }

      // Clean up typing detection timeout
      if (typingResetTimeout.current) {
        clearTimeout(typingResetTimeout.current)
        typingResetTimeout.current = null
      }
    }
    // CRITICAL: Empty dependency array - only create once!
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Load content when file changes (initial empty content from openFile)
  useEffect(() => {
    if (!viewRef.current || !currentFilePath) return

    setEditorLanguage(viewRef.current, currentFilePath)

    // Get current content from store using getState() pattern (architecture guide: performance patterns)
    const { editorContent } = useEditorStore.getState()

    // Check if view needs updating
    if (viewRef.current.state.doc.toString() !== editorContent) {
      // Mark this as a programmatic update to prevent triggering the update listener
      isProgrammaticUpdate.current = true

      loadDocument(viewRef.current, editorContent)

      // Reset the flag after the update is complete
      setTimeout(() => {
        isProgrammaticUpdate.current = false
      }, 0)
    }
  }, [currentFilePath]) // Only depend on file changes to avoid unnecessary re-renders

  // Follow the store's text without re-rendering. A file opening (its empty
  // placeholder, then its text once loaded) always loads, even when the text
  // is what the editor already holds, so nothing of the previous file, such
  // as its undo history or outside changes, carries over. A change on disk
  // comes in as edits (lib/editor/disk-sync.ts), so the editor already holds
  // it by the time the store does. Anything else is the open file's own text
  // read back differently from how it was saved, such as an MDX import typed
  // at the top of the body, which reads back into the hidden import block:
  // it comes in as edits too, outside the undo history, and is the writer's
  useEffect(() => {
    return useEditorStore.subscribe((state, prev) => {
      const view = viewRef.current
      if (!view) return
      const content = state.editorContent
      const opened =
        state.openGeneration !== prev.openGeneration ||
        state.isLoaded !== prev.isLoaded
      // Most store updates (a frontmatter field, the dirty flag) leave the text
      if (!opened && content === prev.editorContent) return
      const doc = view.state.doc.toString()
      if (!opened && doc === content) return

      isProgrammaticUpdate.current = true
      if (opened) {
        // The cursor stays where it was, as far as the new text allows
        const cursorPos = view.state.selection.main.anchor
        loadDocument(view, content, {
          anchor: Math.min(cursorPos, content.length),
        })
      } else {
        view.dispatch({
          changes: proseChanges(doc, content),
          annotations: [readBack.of(true), Transaction.addToHistory.of(false)],
        })
      }
      setTimeout(() => {
        isProgrammaticUpdate.current = false
      }, 0)
    })
  }, [])

  // Follow whether the open file can be edited without re-rendering
  useEffect(() => {
    const key = (state: Editability) =>
      `${isEditable(state)}:${state.editingPaused}`
    let applied = key(useEditorStore.getState())
    return useEditorStore.subscribe(state => {
      const view = viewRef.current
      if (!view || key(state) === applied) return
      applied = key(state)
      view.dispatch({
        effects: editabilityCompartment.reconfigure(editability(state)),
      })
    })
  }, [])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupCommands()
    }
  }, [cleanupCommands])

  return (
    <div className="editor-view">
      <div
        ref={editorRef}
        className={`editor-codemirror h-full ${isAltPressed ? 'alt-pressed' : ''}`}
        data-editor-container
      />
      {projectPath && (
        <ImagePreview
          hoveredImage={hoveredImage}
          projectPath={projectPath}
          currentFilePath={currentFilePath || null}
        />
      )}
    </div>
  )
}

// Memoised so the editor never re-renders when editorContent changes
// Only re-render when UI state actually changes, not on every keystroke
const MemoizedEditor = React.memo(EditorViewComponent, () => {
  // Custom comparison - Editor has no props, so always equal unless React forces update
  return true
})

export { MemoizedEditor as EditorViewComponent }
