// The test projects in test-projects/ and their working copies in
// temp-test-projects/ (gitignored), which are the ones to open in the dev app
// and change freely.
//
//   bun run test-projects reset              # replace every copy with a fresh one
//   bun run test-projects reset dummy demo   # replace only these
//   bun run test-projects missing            # copy only projects without a copy
//
// Each copy leaves out node_modules and .git-history.sh, then gets `bun install`
// and `astro sync`, so it opens in AE and runs like a real site. A copy whose
// project has gone from test-projects/ is left alone.
import { cp, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'

const root = path.join(import.meta.dir, '..')
const PROJECTS_DIR = path.join(root, 'test-projects')
const COPIES_DIR = path.join(root, 'temp-test-projects')

// Not copied: installed afresh, or only for building external git copies
const LEFT_OUT = new Set(['node_modules', '.git-history.sh', '.DS_Store'])

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false
  )

function run(cmd: string[], cwd: string) {
  console.log(`$ ${cmd.join(' ')}  (in ${path.relative(root, cwd)})`)
  const result = Bun.spawnSync(cmd, {
    cwd,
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

/** Replaces the project's copy in temp-test-projects/ with a fresh, installed one */
async function resetCopy(name: string) {
  const from = path.join(PROJECTS_DIR, name)
  const to = path.join(COPIES_DIR, name)
  await rm(to, { recursive: true, force: true })
  await cp(from, to, {
    recursive: true,
    filter: source => !LEFT_OUT.has(path.basename(source)),
  })
  run(['bun', 'install'], to)
  run(['bun', 'run', 'astro', 'sync'], to)
}

/** Copies each project that has no copy yet, leaving existing copies as they are */
export async function copyMissing() {
  for (const name of await projectNames()) {
    if (!(await exists(path.join(COPIES_DIR, name)))) await resetCopy(name)
  }
}

if (import.meta.main) {
  const [command, ...names] = process.argv.slice(2)
  const all = await projectNames()

  if (command === 'reset') {
    const unknown = names.filter(name => !all.includes(name))
    if (unknown.length > 0) {
      console.error(
        `No such test project: ${unknown.join(', ')}. There are: ${all.join(', ')}`
      )
      process.exit(1)
    }
    for (const name of names.length > 0 ? names : all) await resetCopy(name)
  } else if (command === 'missing') {
    await copyMissing()
  } else {
    console.error(
      'Usage: bun run test-projects reset [project...]  replace copies (all by default)\n' +
        '       bun run test-projects missing             copy projects without a copy'
    )
    process.exit(command === undefined || command === 'help' ? 0 : 1)
  }
}
