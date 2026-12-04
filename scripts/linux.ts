// `bun run linux`: runs this checkout's dev app on Linux, in a Docker container
// with an X display, so it can be seen and driven with `bun run app` as on the
// Mac. See "Linux" in docs/developer/agent-tooling.md.
//
//   bun run linux up              # start it, or copy changes in and restart tauri:dev
//   bun run linux app shot        # any `bun run app` command, run in the container
//   bun run linux down            # stop it (--purge removes it)
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { runCommands } from './lib/cli'
import { devIdentity } from './lib/dev-slot'
import { output, root, run } from './lib/files'

const USAGE = `Usage: bun run linux <command> [args] [flags]

Runs this checkout's dev app on Ubuntu in a Docker container, with its own
build, settings and test project copies. Needs Docker (or OrbStack) running.

  up                Start the container (building its image the first time),
                    copy the checkout in, and (re)start tauri:dev there. Run it
                    again after changing code
  app <command>     Run a \`bun run app\` command in the container, e.g.
                    \`app open-project\` or \`app shot\` (shots, with the native
                    title bar and menu bar, land in docs/tasks-todo/temporary)
  down              Stop the container. It keeps its build for the next \`up\`
                    --purge (remove the container and its build, and the image)

Watch or use it over VNC: vnc://localhost:<5900 + dev slot>, password "astro".`

const IMAGE = 'astro-editor-linux'
const SHOT_DIR = path.join(root, 'docs/tasks-todo/temporary')
// What the container's copy leaves out: git history, build output, packages
// installed for macOS, and folders the container makes its own of
const EXCLUDE = [
  '/.git',
  'node_modules',
  '/src-tauri/target',
  '/dist',
  '/temp-test-projects',
  '/website',
  '/docs/tasks-todo/temporary',
  '/dev-slot.local',
]
// What `tauri:dev` runs: the launcher, the Tauri CLI, Vite and the app
const DEV_PROCESSES = 'tauri-dev.sh|tauri dev|vite|target/debug/astro-editor'
// The first build compiles every crate
const START_TIMEOUT_MS = 20 * 60_000

/** This checkout's container and VNC port, named by its dev slot */
async function container() {
  const { slot } = await devIdentity()
  return { name: `astro-editor-linux-${slot}`, vncPort: 5900 + slot }
}

function docker(...args: string[]) {
  return output(['docker', ...args])
}

/** A command to run in the container, in its copy of the checkout */
const inContainer = (name: string, cmd: string[]) => [
  'docker',
  'exec',
  '-w',
  '/work',
  name,
  ...cmd,
]

/** Runs a command in the container and returns whether it succeeded */
const succeeds = (name: string, cmd: string[]) =>
  Bun.spawnSync(inContainer(name, cmd)).success

/** Fails with a useful message when the docker CLI can't reach Docker */
function requireDocker() {
  try {
    docker('info', '--format', '{{.ServerVersion}}')
  } catch {
    throw new Error(
      "couldn't reach Docker. Is Docker (or OrbStack) running? Claude Code's sandbox blocks it, so run this outside the sandbox"
    )
  }
}

/** The container's image, or null if there's no container */
function containerImage(name: string) {
  try {
    return docker('container', 'inspect', '--format', '{{.Image}}', name)
  } catch {
    return null
  }
}

/** Builds the image if it changed, and starts the container on it */
async function startContainer(name: string, vncPort: number) {
  const { packageManager } = (await Bun.file(
    path.join(root, 'package.json')
  ).json()) as { packageManager: string }
  console.log(
    `Building the ${IMAGE} image if it changed (the first build takes a while)`
  )
  docker(
    'build',
    '--quiet',
    '--build-arg',
    `BUN_VERSION=${packageManager.replace(/^bun@/, '')}`,
    '--tag',
    IMAGE,
    path.join(root, 'scripts/linux')
  )

  // A container from an older image is replaced, and builds from scratch
  const current = containerImage(name)
  const latest = docker('image', 'inspect', '--format', '{{.Id}}', IMAGE)
  if (current === latest) {
    docker('start', name)
    return
  }
  if (current) docker('rm', '--force', name)
  await mkdir(SHOT_DIR, { recursive: true })
  docker(
    'run',
    '--detach',
    '--name',
    name,
    '--shm-size=1g',
    '--publish',
    `127.0.0.1:${vncPort}:5900`,
    '--volume',
    `${root}:/src:ro`,
    '--volume',
    `${SHOT_DIR}:/work/docs/tasks-todo/temporary`,
    IMAGE
  )
}

/** Waits for the app's bridge and page API, failing early if tauri:dev stops */
async function waitForApp(name: string) {
  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    await Bun.sleep(2000)
    const api = Bun.spawnSync(
      inContainer(name, [
        'bun',
        'scripts/app/cli.ts',
        'eval',
        'typeof window.__agentBridge',
      ])
    )
    if (api.stdout.toString().trim() === 'object') return
    if (!succeeds(name, ['pgrep', '-f', 'tauri-dev.sh'])) {
      run(
        inContainer(name, [
          'bun',
          'scripts/app/cli.ts',
          'logs',
          '--source=dev',
        ]),
        root
      )
      throw new Error(
        'tauri:dev stopped before the app started (its log is above)'
      )
    }
  }
  throw new Error(
    `the app didn't start within ${START_TIMEOUT_MS / 60_000} minutes. See \`bun run linux app logs\``
  )
}

await runCommands('linux', USAGE, {
  up: {
    async run(params) {
      if (params.length) throw new Error("up doesn't take arguments")
      requireDocker()
      const { branch } = await devIdentity()
      const { name, vncPort } = await container()
      await startContainer(name, vncPort)

      console.log('Copying the checkout into the container')
      const exec = (...cmd: string[]) => run(inContainer(name, cmd), root)
      exec(
        'rsync',
        '-a',
        '--delete',
        ...EXCLUDE.map(p => `--exclude=${p}`),
        '/src/',
        '/work/'
      )
      // dev-slot.ts reads the checkout and branch from git; an empty repo on
      // this checkout's branch is enough, and titles the window with it
      exec('git', 'init', '--quiet')
      exec('git', 'symbolic-ref', 'HEAD', `refs/heads/${branch}`)
      exec('bun', 'install', '--frozen-lockfile')
      exec('bun', 'run', 'test-projects', 'missing')

      // `tauri dev` watches files, but restarting it also picks up changes to
      // its config and the dependencies just installed. Vite's port has to be
      // free before the next one starts
      succeeds(name, ['pkill', '-f', DEV_PROCESSES])
      for (let i = 0; i < 20; i++) {
        if (!succeeds(name, ['pgrep', '-f', DEV_PROCESSES])) break
        await Bun.sleep(500)
      }
      run(
        [
          'docker',
          'exec',
          '-d',
          '-w',
          '/work',
          name,
          'bun',
          'run',
          'tauri:dev',
        ],
        root
      )
      console.log('Waiting for the app to start')
      await waitForApp(name)
      console.log(
        `\nThe dev app is running on Linux in the ${name} container.\n` +
          `  bun run linux app <command>   drive it, e.g. \`bun run linux app shot\`\n` +
          `  vnc://localhost:${vncPort}         watch or use it (password "astro")`
      )
    },
  },

  app: {
    passArgs: true,
    async run(args) {
      requireDocker()
      const { name } = await container()
      if (!succeeds(name, ['true'])) {
        throw new Error(
          `the ${name} container isn't running. Start it with \`bun run linux up\``
        )
      }
      const result = Bun.spawnSync(
        inContainer(name, ['bun', 'scripts/app/cli.ts', ...args]),
        { stdio: ['inherit', 'inherit', 'inherit'] }
      )
      // The app CLI has printed its own error
      if (!result.success) process.exit(result.exitCode || 1)
    },
  },

  down: {
    switches: ['purge'],
    async run(params, flags) {
      if (params.length) throw new Error("down doesn't take arguments")
      requireDocker()
      const { name } = await container()
      if (!containerImage(name)) {
        console.log(`There's no ${name} container`)
      } else if (!flags.purge) {
        docker('stop', name)
        console.log(`Stopped the ${name} container. It keeps its build`)
      } else {
        docker('rm', '--force', name)
        console.log(`Removed the ${name} container and its build`)
      }
      if (!flags.purge || !docker('image', 'ls', '--quiet', IMAGE)) return
      try {
        docker('image', 'rm', IMAGE)
        console.log(`Removed the ${IMAGE} image`)
      } catch {
        console.log(
          `Kept the ${IMAGE} image, which another checkout's container uses`
        )
      }
    },
  },
})
