import { describe, it, expect, vi } from 'vitest'
import { commandError, mockCommands } from '@/test/ipc'
import { saveRecoveryData } from '.'

const data = {
  currentFile: {
    path: '/p/src/content/blog/a.md',
    name: 'a.md',
    collection: 'blog',
  },
  projectPath: '/p',
  editorContent: 'Body',
  frontmatter: { title: 'A' },
}

describe('saveRecoveryData', () => {
  it('resolves true when the recovery files are written', async () => {
    mockCommands({ saveRecoveryData: () => null })
    await expect(saveRecoveryData(data)).resolves.toBe(true)
  })

  it('resolves false when the write fails', async () => {
    mockCommands({ saveRecoveryData: () => commandError('disk full') })
    await expect(saveRecoveryData(data)).resolves.toBe(false)
  })

  it('resolves false without writing when no file is open', async () => {
    const save = vi.fn(() => null)
    mockCommands({ saveRecoveryData: save })
    await expect(
      saveRecoveryData({ ...data, currentFile: null })
    ).resolves.toBe(false)
    expect(save).not.toHaveBeenCalled()
  })
})
