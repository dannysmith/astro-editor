import { commands } from '@/lib/bindings'
import { getProjectScan } from '@/lib/project-scan'
import { useProjectStore } from '@/store/projectStore'

/**
 * Whether git counts the entry at `path` (absolute) as settled: the open
 * project has the Git tab on, and the entry is committed with nothing changed
 * since. Outside changes accepts a change on disk that leaves an entry like
 * this, since it came from git (a pull, a branch switch, a stash) or was
 * committed by whatever made it. With the Git tab off AE runs no git
 * commands, so nothing counts. Git's answer is the Git tab's (`git_state`)
 */
export async function isCommitted(path: string): Promise<boolean> {
  const { projectPath } = useProjectStore.getState()
  if (!projectPath) return false
  if (getProjectScan()?.projectSettings.gitPanel.value !== true) return false
  const result = await commands.gitState(projectPath, path)
  return (
    result.status === 'ok' && result.data.tree?.entry?.state === 'unchanged'
  )
}
