// src/hooks/queries/useFileContentQuery.ts

import { useQuery } from '@tanstack/react-query'
import { commands, type MarkdownContent } from '@/types'
import { queryKeys } from '@/lib/query-keys'
import { writesFinished } from '@/lib/files/write-queue'
import { useEditorStore } from '@/store/editorStore'

/**
 * A file's content, and how many times a save had set the open file's base
 * when it was read (`baseSaves`): a read that started before the latest
 * holds an older body
 */
export type FileContent = MarkdownContent & { baseSaves: number }

const fetchFileContent = async (
  filePath: string,
  projectPath: string
): Promise<FileContent> => {
  if (!filePath) {
    throw new Error('File path is required to fetch content.')
  }
  if (!projectPath) {
    throw new Error('Project path is required to fetch content.')
  }
  // A read that overtakes a queued save would bring back the older text
  await writesFinished()
  const baseSaves = useEditorStore.getState().baseSaves
  // Note: filePath must be absolute path for Rust command
  const result = await commands.parseMarkdownContent(filePath, projectPath)
  if (result.status === 'error') {
    throw new Error(result.error)
  }
  return { ...result.data, baseSaves }
}

export const useFileContentQuery = (
  projectPath: string | null,
  filePath: string | null
) => {
  return useQuery({
    queryKey: queryKeys.fileContent(projectPath || '', filePath || ''),
    queryFn: () => fetchFileContent(filePath!, projectPath!),
    enabled: !!projectPath && !!filePath,
    // Stale time: consider data fresh for 30 seconds
    staleTime: 30 * 1000,
    // Cache time: keep data in cache for 5 minutes after component unmounts
    gcTime: 5 * 60 * 1000,
    // A file that can't be read fails the same way every time, so the error
    // shows at once rather than after retries
    retry: false,
  })
}
