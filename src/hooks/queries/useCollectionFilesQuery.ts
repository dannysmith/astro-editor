// src/hooks/queries/useCollectionFilesQuery.ts

import { useQuery } from '@tanstack/react-query'
import { commands, type Collection, type FileEntry } from '@/types'
import { queryKeys } from '@/lib/query-keys'
import { getCollection } from '@/lib/project-scan'

/**
 * Every entry in a collection, including its subfolders. Files the pattern
 * leaves out aren't entries, so they're never here. Also the Content Finder's
 * queryFn, which shares this cache.
 *
 * Reads the collection from the latest scan, not the one it was given: a
 * settings change rescans and then refetches, which can happen before
 * components re-render with the new folder and pattern.
 */
export const fetchCollectionFiles = async (
  collection: Collection,
  projectPath: string
): Promise<FileEntry[]> => {
  const current = getCollection(collection.name) ?? collection
  const result = await commands.scanCollectionFilesRecursive(
    current,
    projectPath
  )
  if (result.status === 'error') {
    throw new Error(result.error)
  }
  return result.data
}

/**
 * `enabled: false` reads only what's cached, and isn't re-read when a save
 * marks it out of date. The listing reads every file in the collection and goes
 * out of date on each save that changes frontmatter, so UI that stays mounted
 * beside the open file enables it only while in use (the tag input's
 * suggestions, while it has focus).
 */
export const useCollectionFilesQuery = (
  projectPath: string | null,
  collection: Collection | undefined,
  { enabled = true }: { enabled?: boolean } = {}
) => {
  return useQuery({
    queryKey: queryKeys.collectionFiles(
      projectPath || '',
      collection?.name || ''
    ),
    queryFn: () => fetchCollectionFiles(collection!, projectPath!),
    enabled: enabled && !!projectPath && !!collection,
  })
}
