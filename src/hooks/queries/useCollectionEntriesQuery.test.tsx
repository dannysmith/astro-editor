import React from 'react'
import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { commandError, mockCommands } from '../../test/ipc'
import { makeCollection, makeFileEntry, makeScan } from '../../test/fixtures'
import { useProjectStore } from '../../store/projectStore'
import { useCollectionEntriesQuery } from './useCollectionEntriesQuery'

function entries(collection: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return renderHook(() => useCollectionEntriesQuery(collection), { wrapper })
}

describe('useCollectionEntriesQuery', () => {
  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/site' })
    mockCommands({
      scanProject: () => makeScan([makeCollection({ name: 'articles' })]),
      // Rust's answer for any name that isn't a file-based collection
      loadFileBasedCollection: () =>
        commandError('not a file-based collection'),
    })
  })

  it("gives a collection's files Astro's ids", async () => {
    mockCommands({
      scanCollectionFilesRecursive: () => [
        makeFileEntry('articles/2024/My Post', {
          frontmatter: { title: 'My post' },
        }),
        makeFileEntry('articles/second', {
          frontmatter: { title: 'Second', slug: 'advanced' },
        }),
      ],
    })
    const { result } = entries('articles')
    await waitFor(() => expect(result.current.options).toHaveLength(2))
    expect(result.current.options).toEqual([
      { value: '2024/my-post', label: 'My post' },
      { value: 'advanced', label: 'Second' },
    ])
    expect(result.current.found).toBe(true)
  })

  it("gives a file-based collection's entries their own ids", async () => {
    mockCommands({
      loadFileBasedCollection: () => [
        makeFileEntry('authors/jane-doe', {
          frontmatter: { name: 'Jane Doe' },
        }),
      ],
    })
    const { result } = entries('authors')
    await waitFor(() => expect(result.current.options).toHaveLength(1))
    expect(result.current.options).toEqual([
      { value: 'jane-doe', label: 'Jane Doe' },
    ])
    expect(result.current.found).toBe(true)
  })

  it("isn't found when no collection has the name", async () => {
    const { result } = entries('missing')
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.found).toBe(false)
    expect(result.current.options).toEqual([])
  })
})
