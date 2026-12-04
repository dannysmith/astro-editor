// The test projects in test-projects/, and copies of them to open in the dev app
// and change freely. `bun run test-projects` (scripts/test-projects.ts) makes
// them, and `setup` and `app` use them.
//
// Copies in temp-test-projects/ (gitignored) are the everyday ones. External
// copies go in temp-external-test-projects-for-astro-editor/ next to the main
// checkout, outside it, so the Git tab sees their own repo (or none) rather
// than astro-editor's. Every worktree shares that one folder. Each external
// copy is a git repo with a bare remote in `remotes/`, and history from the
// project's .git-history.sh (see git-history.sh).
//
// Every copy leaves out node_modules and .git-history.sh, then gets
// `bun install` and `astro sync`, so it opens in AE and runs like a real site.
// Re-running replaces a copy; copies whose project has gone are left alone.
import { cp, mkdir, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { checkout } from './dev-slot'
import { exists, root, run } from './files'

export const PROJECTS_DIR = path.join(root, 'test-projects')

/**
 * Test projects pinned to an older Astro, whose dependencies are never
 * updated. When a new Astro major comes out, `version-astro-<n>` joins them
 * (its README says how).
 */
export const FROZEN_PROJECTS = [
  'version-astro-5',
  'version-astro-5-legacy',
  'version-astro-6',
  'version-starlight-astro-5',
]
/** This checkout's copies of the test projects */
export const COPIES_DIR = path.join(root, 'temp-test-projects')
/** The external copies, next to the main checkout so every worktree shares them */
export const EXTERNAL_DIR = path.join(
  checkout().mainRoot,
  '..',
  'temp-external-test-projects-for-astro-editor'
)
const HISTORY_FILE = '.git-history.sh'

/**
 * The time external copies' git histories count back from, rather than the
 * time they're made, so their commits always have the same dates. The
 * website's shots set the app's clock to it too, so the Git tab says the same
 * "5 days ago" whenever they're retaken.
 */
export const HISTORY_DATE = '2026-11-28T10:00:00'

// Inherited, these would point git at another repository, such as this checkout
const REPO_POINTERS = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
]

// Not copied: installed afresh, or only for building the git history
const LEFT_OUT = new Set(['node_modules', HISTORY_FILE, '.DS_Store'])

/** The names of the projects in test-projects/, sorted */
export async function projectNames(): Promise<string[]> {
  const entries = await readdir(PROJECTS_DIR, { withFileTypes: true })
  return (
    entries
      // Hidden folders, such as one an editor or agent leaves, aren't projects
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(entry => entry.name)
      .sort()
  )
}

/** Replaces `to` with a fresh, installed and synced copy of the project */
async function copyProject(name: string, to: string) {
  await rm(to, { recursive: true, force: true })
  await cp(path.join(PROJECTS_DIR, name), to, {
    recursive: true,
    filter: source => !LEFT_OUT.has(path.basename(source)),
  })
  run(['bun', 'install'], to)
  run(['bun', 'run', 'astro', 'sync'], to)
}

/** Replaces the project's copy in temp-test-projects/ */
export async function resetCopy(name: string) {
  await copyProject(name, path.join(COPIES_DIR, name))
}

/** Copies each project that has no copy yet, leaving existing copies as they are */
export async function copyMissing() {
  for (const name of await projectNames()) {
    const to = path.join(COPIES_DIR, name)
    if (!(await exists(to))) await copyProject(name, to)
  }
}

/** Replaces the project's external copy and its remote, then makes its git history */
export async function copyExternal(name: string, git: boolean) {
  const to = path.join(EXTERNAL_DIR, name)
  const remotes = path.join(EXTERNAL_DIR, 'remotes')
  await rm(path.join(remotes, `${name}.git`), { recursive: true, force: true })
  await mkdir(remotes, { recursive: true })
  await copyProject(name, to)
  if (!git) return

  const env = { ...process.env }
  for (const key of REPO_POINTERS) delete env[key]
  run(['bash', path.join(import.meta.dirname, 'git-history.sh')], to, {
    ...env,
    NAME: name,
    REMOTES: remotes,
    HISTORY_DATE,
    HISTORY: path.join(PROJECTS_DIR, name, HISTORY_FILE),
    // No git command may climb out of the copy into a parent repo
    GIT_CEILING_DIRECTORIES: EXTERNAL_DIR,
    // Setup commits are never signed and never run the user's hooks
    GIT_CONFIG_PARAMETERS:
      "'commit.gpgsign=false' 'core.hooksPath=/dev/null' 'init.defaultBranch=main' 'protocol.file.allow=always'",
  })
}
