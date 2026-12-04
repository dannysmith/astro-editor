// `bun run linux`: runs this checkout's dev app on Linux, in a Docker container
// with an X display, so it can be seen and driven with `bun run app` as on the
// Mac. See "Linux" in docs/developer/agent-tooling.md.
//
//   bun run linux up              # start it, or copy changes in and restart tauri:dev
//   bun run linux app shot        # any `bun run app` command, run in the container
//   bun run linux down --purge    # remove it, and its cached builds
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
  down              Remove the container. Its build stays cached for the next \`up\`
                    --purge (also remove the cached build and the image)

Watch or use it over VNC: vnc://localhost:<5900 + dev slot>, password "astro".`

const IMAGE = 'astro-editor-linux'
const CARGO_VOLUME = 'astro-editor-linux-cargo'
const SCRIPTS_DIR = path.join(root, 'scripts/linux')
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

/** This checkout's container, its volume and VNC port, named by its dev slot */
async function container() {
  const { slot } = await devIdentity()
  const name = `astro-editor-linux-${slot}`
  return { name, work: `${name}-work`, vncPort: 5900 + slot }
}

function docker(...args: string[]) {
  return output(['docker', ...args])
}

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

/** The container's image, or null if there isn't one */
function containerImage(name: string) {
  try {
    return docker('container', 'inspect', '--format', '{{.Image}}', name)
  } catch {
    return null
  }
}

/** Runs a command in the container, its output showing */
function exec(name: string, cmd: string[], detach = false) {
  run(
    ['docker', 'exec', ...(detach ? ['-d'] : []), '-w', '/work', name, ...cmd],
    root
  )
}

/** Runs a command in the container and returns whether it succeeded */
function check(name: string, cmd: string[]) {
  return Bun.spawnSync(['docker', 'exec', '-w', '/work', name, ...cmd]).success
}

/** Builds the image if it changed, and starts this checkout's container on it */
async function startContainer() {
  const { name, work, vncPort } = await container()
  const { packageManager } = (await Bun.file(
    path.join(root, 'package.json')
  ).json()) as { packageManager: string }
  const bunVersion = packageManager.replace(/^bun@/, '')
  console.log(
    `Building the ${IMAGE} image if it changed (the first build takes a while)`
  )
  docker(
    'build',
    '--quiet',
    '--build-arg',
    `BUN_VERSION=${bunVersion}`,
    '--tag',
    IMAGE,
    SCRIPTS_DIR
  )

  // A container from an older image is replaced; its volume keeps the build
  const current = containerImage(name)
  const latest = docker('image', 'inspect', '--format', '{{.Id}}', IMAGE)
  if (current && current !== latest) docker('rm', '--force', name)
  if (current !== latest) {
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
      `${work}:/work`,
      '--volume',
      `${SHOT_DIR}:/work/docs/tasks-todo/temporary`,
      '--volume',
      `${CARGO_VOLUME}:/usr/local/cargo/registry`,
      IMAGE
    )
  } else {
    docker('start', name)
  }
  return name
}

/** Waits for the app's bridge and page API, failing early if tauri:dev stops */
async function waitForApp(name: string) {
  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    await Bun.sleep(2000)
    const ready = Bun.spawnSync([
      'docker',
      'exec',
      '-w',
      '/work',
      name,
      'bun',
      'scripts/app/cli.ts',
      'eval',
      'typeof window.__agentBridge',
    ])
    if (ready.stdout.toString().trim() === 'object') return
    if (!check(name, ['pgrep', '-f', 'tauri-dev.sh'])) {
      exec(name, ['bun', 'scripts/app/cli.ts', 'logs', '--source=dev'])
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
      const { vncPort } = await container()
      const name = await startContainer()

      console.log('Copying the checkout into the container')
      exec(name, [
        'rsync',
        '-a',
        '--delete',
        ...EXCLUDE.map(p => `--exclude=${p}`),
        '/src/',
        '/work/',
      ])
      // dev-slot.ts reads the checkout and branch from git; an empty repo on
      // this checkout's branch is enough, and titles the window with it
      exec(name, ['git', 'init', '--quiet'])
      exec(name, ['git', 'symbolic-ref', 'HEAD', `refs/heads/${branch}`])
      exec(name, ['bun', 'install', '--frozen-lockfile'])
      exec(name, ['bun', 'run', 'test-projects', 'missing'])

      // `tauri dev` watches files, but restarting it also picks up changes to
      // its config and the dependencies just installed
      check(name, ['pkill', '-f', DEV_PROCESSES])
      for (
        let i = 0;
        i < 20 && check(name, ['pgrep', '-f', DEV_PROCESSES]);
        i++
      ) {
        await Bun.sleep(500)
      }
      exec(name, ['bun', 'run', 'tauri:dev'], true)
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
      if (!check(name, ['true'])) {
        throw new Error(
          `the ${name} container isn't running. Start it with \`bun run linux up\``
        )
      }
      const result = Bun.spawnSync(
        [
          'docker',
          'exec',
          '-w',
          '/work',
          name,
          'bun',
          'scripts/app/cli.ts',
          ...args,
        ],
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
      const { name, work } = await container()
      if (containerImage(name)) {
        docker('rm', '--force', name)
        console.log(`Removed the ${name} container`)
      }
      if (!flags.purge) return
      docker('volume', 'rm', '--force', work)
      console.log(`Removed its build (the ${work} volume)`)
      // The image and the crate cache are shared by every checkout's container
      const others = docker(
        'ps',
        '--all',
        '--filter',
        'name=^astro-editor-linux-',
        '--format',
        '{{.Names}}'
      )
      if (others) {
        console.log(
          `Kept the image and crate cache, which ${others.split('\n').join(', ')} use`
        )
        return
      }
      docker('volume', 'rm', '--force', CARGO_VOLUME)
      if (docker('image', 'ls', '--quiet', IMAGE)) docker('image', 'rm', IMAGE)
      console.log(`Removed the ${IMAGE} image and the crate cache`)
    },
  },
})
