import { describe, it, expect } from 'vitest'
import { makeEditor } from '@/test/editor'
import { useUIStore } from '@/store/uiStore'
import { CommandRegistry } from './CommandRegistry'
import { createEditorCommandRegistry } from './editorCommands'
import type { EditorCommandRegistry } from './types'

describe('CommandRegistry', () => {
  /** A registry of the editor's commands on a view of 'Hello world' */
  const registered = (selection: { anchor: number; head?: number }) => {
    const view = makeEditor('Hello world', { selection })
    const registry = new CommandRegistry()
    registry.register(createEditorCommandRegistry(), view)
    return { registry, view }
  }

  it.each([
    ['toggleBold', [], '**Hello** world'],
    ['toggleItalic', [], '*Hello* world'],
    ['createLink', [], '[Hello]() world'],
    ['formatHeading', [2], '## Hello world'],
  ] as const)('runs %s %j on the registered view', (command, args, after) => {
    const { registry, view } = registered({ anchor: 0, head: 5 })

    expect(registry.execute(command, ...args)).toBe(true)
    expect(view.state.doc.toString()).toBe(after)
  })

  it('toggles focus and typewriter mode', () => {
    const { registry } = registered({ anchor: 0 })

    registry.execute('toggleFocusMode')
    registry.execute('toggleTypewriterMode')

    expect(useUIStore.getState().focusModeEnabled).toBe(true)
    expect(useUIStore.getState().typewriterModeEnabled).toBe(true)
  })

  it('runs nothing until registered or after unregistering', () => {
    const view = makeEditor('Hello world', {
      selection: { anchor: 0, head: 5 },
    })
    const registry = new CommandRegistry()
    expect(registry.isReady()).toBe(false)
    expect(registry.execute('toggleBold')).toBe(false)

    registry.register(createEditorCommandRegistry(), view)
    expect(registry.isReady()).toBe(true)
    expect(registry.getEditorView()).toBe(view)

    registry.unregister()
    expect(registry.isReady()).toBe(false)
    expect(registry.getEditorView()).toBeNull()
    expect(registry.execute('toggleBold')).toBe(false)
    expect(view.state.doc.toString()).toBe('Hello world')
  })

  it('returns false for a command the registry lacks', () => {
    const commands: Partial<EditorCommandRegistry> =
      createEditorCommandRegistry()
    delete commands.toggleBold
    const registry = new CommandRegistry()
    registry.register(
      commands as EditorCommandRegistry,
      makeEditor('Hello world')
    )

    expect(registry.execute('toggleBold')).toBe(false)
  })

  it('returns false instead of throwing when a command fails', () => {
    const registry = new CommandRegistry()
    registry.register(
      {
        ...createEditorCommandRegistry(),
        toggleBold: () => {
          throw new Error('Broken command')
        },
      },
      makeEditor('Hello world')
    )

    expect(registry.execute('toggleBold')).toBe(false)
  })
})
