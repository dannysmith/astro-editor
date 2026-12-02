import { beforeEach, describe, expect, it, vi } from 'vitest'
import { queryClient } from '@/lib/query-client'
import { queryKeys } from '@/lib/query-keys'
import { mockCommands } from '@/test/ipc'
import { useProjectStore } from '../../store/projectStore'
import { makeCollection, makeScan } from '../../test/fixtures'
import { fetchCollectionFiles } from './useCollectionFilesQuery'

describe('fetchCollectionFiles', () => {
  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/site' })
  })

  it('lists the collection as the latest scan has it', async () => {
    const scanCollectionFilesRecursive = vi.fn(() => [])
    mockCommands({ scanCollectionFilesRecursive })
    const before = makeCollection({ name: 'blog' })
    const after = { ...before, path: '/site/writing/blog' }
    queryClient.setQueryData(queryKeys.collections('/site'), makeScan([after]))

    await fetchCollectionFiles(before, '/site')
    expect(scanCollectionFilesRecursive).toHaveBeenCalledWith(after, '/site')
  })
})
