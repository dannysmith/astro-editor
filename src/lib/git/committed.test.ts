import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitEntryState, GitState } from '@/lib/bindings'
import { queryClient } from '@/lib/query-client'
import { queryKeys } from '@/lib/query-keys'
import { useProjectStore } from '@/store/projectStore'
import { makeScan } from '@/test/fixtures'
import { mockCommands } from '@/test/ipc'
import { isCommitted } from './committed'

/** What git says of the entry */
const gitState = (state: GitEntryState) =>
  ({
    problem: null,
    tree: { entry: { path: 'src/content/a.md', state, lastCommit: null } },
  }) as unknown as GitState

function project(gitPanel: boolean) {
  queryClient.setQueryData(
    queryKeys.collections('/site'),
    makeScan([], { gitPanel: { value: gitPanel, source: 'project' } })
  )
}

describe('isCommitted', () => {
  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/site' })
  })

  it('says an entry committed with nothing changed since is settled', async () => {
    project(true)
    mockCommands({ gitState: () => gitState('unchanged') })
    expect(await isCommitted('/site/src/content/a.md')).toBe(true)
    mockCommands({ gitState: () => gitState('modified') })
    expect(await isCommitted('/site/src/content/a.md')).toBe(false)
  })

  it('runs no git with the Git tab off', async () => {
    project(false)
    const state = vi.fn(() => gitState('unchanged'))
    mockCommands({ gitState: state })
    expect(await isCommitted('/site/src/content/a.md')).toBe(false)
    expect(state).not.toHaveBeenCalled()
  })
})
