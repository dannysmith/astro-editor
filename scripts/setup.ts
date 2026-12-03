// `bun run setup`: gets this checkout ready to work in. Safe to rerun.
//
// Everywhere: installs dependencies (the website's too, then syncs its content
// types), creates docs/tasks-todo/temporary if it's missing, and copies any
// test project without a copy into temp-test-projects/ (scripts/lib/test-projects.ts),
// never replacing one.
// In a git worktree it also:
//   - claims a dev slot (scripts/lib/dev-slot.ts) and empties that slot's app data,
//     so the dev app doesn't start with the last user's preferences or recovery files
//   - clones the main checkout's Rust build (copy-on-write), so the first
//     `tauri:dev` only rebuilds the app crate instead of every dependency
//
// worktrunk runs it when it creates a worktree (.config/wt.toml).
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  type Checkout,
  checkout,
  devIdentity,
  git,
  lowestFreeSlot,
  MAX_SLOT,
  readSlotFile,
  SLOT_FILE,
  slotIdentity,
} from './lib/dev-slot'
import { runScript } from './lib/cli'
import { exists, run } from './lib/files'
import { copyMissing } from './lib/test-projects'

const USAGE = `Usage: bun run setup

Gets this checkout ready to work in: installs dependencies, and copies the test
projects that have no copy. In a worktree it also claims a dev slot and clones
the main checkout's Rust build. Safe to rerun.`

// Gitignored folders cloned from the main checkout when a worktree doesn't have them
const CLONED = ['src-tauri/target', '.serena']

/** Paths of the other worktrees of this repo, main checkout included. */
function otherWorktrees(root: string): string[] {
  return git(root, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter(line => line.startsWith('worktree '))
    .map(line => line.slice('worktree '.length))
    .filter(p => p !== root)
}

/**
 * Whether anything listens on a localhost port. Vite listens on `localhost`,
 * which on macOS is IPv6 (::1), so both addresses are tried.
 */
async function portInUse(port: number): Promise<boolean> {
  for (const hostname of ['127.0.0.1', '::1']) {
    const open = await Bun.connect({ hostname, port, socket: { data() {} } })
      .then(socket => (socket.end(), true))
      .catch(() => false)
    if (open) return true
  }
  return false
}

/**
 * Picks the lowest free slot, empties its app data, then records it in the
 * slot file. Recording it last means an interrupted run empties it again.
 */
async function claimSlot(current: Checkout) {
  const recorded = (
    await Promise.all(otherWorktrees(current.root).map(readSlotFile))
  ).filter(slot => slot !== null)
  // A removed worktree's dev app can still be running on its slot
  const running: number[] = []
  for (let slot = 1; slot <= MAX_SLOT; slot++) {
    if (recorded.includes(slot)) continue
    const { port } = await slotIdentity(slot, current)
    if (await portInUse(port)) running.push(slot)
  }
  const slot = lowestFreeSlot([...recorded, ...running])
  if (slot === null) {
    throw new Error(
      `all ${MAX_SLOT} dev slots are taken (worktrees: ${recorded.join(', ') || 'none'}, ` +
        `still running: ${running.join(', ') || 'none'}). Remove a worktree or stop its tauri:dev first`
    )
  }

  const { identifier } = await slotIdentity(slot, current)
  const dataDir = path.join(
    homedir(),
    'Library/Application Support',
    identifier
  )
  const leftovers = await readdir(dataDir).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    }
  )
  await Promise.all(
    leftovers.map(name =>
      rm(path.join(dataDir, name), { recursive: true, force: true })
    )
  )
  await writeFile(path.join(current.root, SLOT_FILE), `${slot}\n`)
}

async function setup() {
  const current = checkout()
  const { root } = current

  run(['bun', 'install'], root)
  const website = path.join(root, 'website')
  run(['bun', 'install'], website)
  run(['bun', 'run', 'astro', 'sync'], website)
  await mkdir(path.join(root, 'docs/tasks-todo/temporary'), {
    recursive: true,
  })

  if (!current.isMain) {
    if ((await readSlotFile(root)) === null) await claimSlot(current)

    for (const dir of CLONED) {
      const from = path.join(current.mainRoot, dir)
      const to = path.join(root, dir)
      if ((await exists(to)) || !(await exists(from))) continue
      // -c clones with APFS clonefile, so the copy shares disk until files change
      run(['cp', '-cR', from, to], root)
    }
  }

  // Last, so a failed install here still leaves the worktree with its slot
  await copyMissing()

  const identity = await devIdentity(current)
  console.log(
    `\nReady: slot ${identity.slot}, ${identity.productName} on port ${identity.port}. ` +
      'Start it with `bun run tauri:dev`.'
  )
}

await runScript('setup', USAGE, {
  async run(params) {
    if (params.length) throw new Error("doesn't take any arguments")
    await setup()
  },
})
