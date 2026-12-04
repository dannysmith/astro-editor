import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { GlobalSettings } from '@/lib/bindings'
import { commandError, mockCommands } from '@/test/ipc'
import { makeGlobalSettings } from '@/test/fixtures'
import { useProjectStore } from './projectStore'

/** Saves that wait until told to finish, each with its own outcome */
function heldSaves() {
  const finishers: ((ok: boolean) => void)[] = []
  const save = vi.fn(
    (_settings: GlobalSettings) =>
      new Promise<null>(resolve => {
        finishers.push(ok => resolve(ok ? null : commandError('disk full')))
      })
  )
  mockCommands({ saveGlobalSettings: save })
  return { save, finishers }
}

const general = () => useProjectStore.getState().globalSettings?.general

describe('updateGlobalSettings', () => {
  beforeEach(() => {
    useProjectStore.setState({
      globalSettings: makeGlobalSettings({ ideCommand: 'code' }),
    })
  })

  it('keeps both of two overlapping changes, and saves them in order', async () => {
    const { save, finishers } = heldSaves()
    const { updateGlobalSettings } = useProjectStore.getState()

    const first = updateGlobalSettings({ general: { ideCommand: 'cursor' } })
    const second = updateGlobalSettings({ general: { autoSaveDelay: 5 } })
    expect(general()).toMatchObject({ ideCommand: 'cursor', autoSaveDelay: 5 })

    await vi.waitFor(() => expect(finishers).toHaveLength(1))
    finishers[0]?.(true)
    await vi.waitFor(() => expect(finishers).toHaveLength(2))
    finishers[1]?.(true)
    await Promise.all([first, second])

    expect(save.mock.calls.at(-1)?.[0].general).toMatchObject({
      ideCommand: 'cursor',
      autoSaveDelay: 5,
    })
  })

  it('rolls back a failed change', async () => {
    const { finishers } = heldSaves()
    const { updateGlobalSettings } = useProjectStore.getState()

    const failing = updateGlobalSettings({ general: { ideCommand: 'cursor' } })
    await vi.waitFor(() => expect(finishers).toHaveLength(1))
    finishers[0]?.(false)
    await failing

    expect(general()?.ideCommand).toBe('code')
  })
})
