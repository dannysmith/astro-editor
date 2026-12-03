// The test projects in test-projects/, and copies of them to open in the dev app
// and change freely.
//
//   bun run test-projects reset              # replace every copy in temp-test-projects/
//   bun run test-projects reset dummy demo   # replace only these
//   bun run test-projects missing            # copy only projects without a copy
//   bun run test-projects external demo      # an external copy, as a git repo
//   bun run test-projects external dummy --no-git
//
// Copies in temp-test-projects/ (gitignored) are the everyday ones. External
// copies go in temp-external-test-projects-for-astro-editor/ next to the main
// checkout, outside it, so the Git tab sees their own repo (or, with --no-git,
// none) rather than astro-editor's. Every worktree shares that one folder.
// Each external copy is a git repo with a bare remote in `remotes/`, and
// history from the project's .git-history.sh (see scripts/git-history.sh).
//
// Every copy leaves out node_modules and .git-history.sh, then gets
// `bun install` and `astro sync`, so it opens in AE and runs like a real site.
// Re-running replaces a copy; copies whose project has gone are left alone.
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { checkout } from './dev-slot'

const root = path.join(import.meta.dirname, '..')
const PROJECTS_DIR = path.join(root, 'test-projects')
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

export const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false
  )

/** Runs a command with its output shown, and throws if it fails */
export function run(
  cmd: string[],
  cwd: string,
  env?: Record<string, string | undefined>
) {
  console.log(`$ ${cmd.join(' ')}  (in ${cwd})`)
  const result = Bun.spawnSync(cmd, {
    cwd,
    env,
    stdout: 'inherit',
    stderr: 'inherit',
  })
  if (!result.success) throw new Error(`${cmd.join(' ')} failed in ${cwd}`)
}

/** The names of the projects in test-projects/, sorted */
async function projectNames(): Promise<string[]> {
  const entries = await readdir(PROJECTS_DIR, { withFileTypes: true })
  return entries
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort()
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
async function copyExternal(name: string, git: boolean) {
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

const USAGE = `Usage:
  bun run test-projects reset [project...]        replace copies in temp-test-projects/ (all by default)
  bun run test-projects missing                   copy projects without a copy in temp-test-projects/
  bun run test-projects external <project> [--no-git]
                                                  replace the copy in ${EXTERNAL_DIR}`

if (import.meta.main) {
  const args = process.argv.slice(2)
  const [command, ...names] = args.filter(arg => !arg.startsWith('--'))
  const all = await projectNames()
  const unknown = names.filter(name => !all.includes(name))
  if (unknown.length > 0) {
    console.error(
      `No such test project: ${unknown.join(', ')}. There are: ${all.join(', ')}`
    )
    process.exit(1)
  }

  if (command === 'reset') {
    for (const name of names.length > 0 ? names : all) await resetCopy(name)
  } else if (command === 'missing') {
    await copyMissing()
  } else if (command === 'external' && names.length === 1 && names[0]) {
    await copyExternal(names[0], !args.includes('--no-git'))
  } else {
    console.error(USAGE)
    process.exit(command === undefined || command === 'help' ? 0 : 1)
  }
}
