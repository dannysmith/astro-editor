// `bun run app`: drives the running dev app through its debug-only agent bridge
// (bridge.ts). Needs `bun run tauri:dev` to be running, except for `logs` and
// `diff`.
//
//   bun run app shot sidebar                  # light + dark PNGs in docs/tasks-todo/temporary
//   bun run app open-project                  # open temp-test-projects/kitchen-sink
//   bun run app open articles/first-post.md   # open a file in the current project
//   bun run app tree                          # outline of the visible UI, with refs to click
//
// Run `bun run app help` for every command.
import path from 'node:path'
import type { Target } from '../../src/lib/agent-bridge/page'
import { type Flags, option, print, runCommands } from '../lib/cli'
import { devIdentity } from '../lib/dev-slot'
import { exists, root } from '../lib/files'
import { COPIES_DIR, resetCopy } from '../lib/test-projects'
import {
  type AppState,
  call,
  callApi,
  navigate,
  type WindowInfo,
} from './bridge'
import { diffShots } from './diff'
import {
  parseDuration,
  parseLevel,
  parseSource,
  readCrashes,
  readLogs,
} from './logs'
import { SHOTS, type Theme } from './shot-list'
import {
  restoreAfterSetUp,
  setUpListedShot,
  SHOT_DIR,
  type ShotOptions,
  takeListedShots,
  takeShots,
} from './shots'

const USAGE = `Usage: bun run app <command> [args] [flags]

Looking
  status                  App name, version, window size and theme, and the
                          checkout, branch and dev slot it belongs to
  state                   Project, file, panels, theme, editor, dialogs and toasts
  tree                    Outline of the visible UI. Controls get [n] refs for click/fill
  shot [name]             PNGs of the window, light then dark, in docs/tasks-todo/temporary
                          --theme=light|dark|both  --size=<W>x<H>  --out=<dir>
  shots [name...]         Retake the website's screenshots (all by default), light and
                          dark, from the shot list in scripts/app/shot-list.ts, into
                          website/src/assets, and a contact sheet of them all in
                          docs/tasks-todo/temporary. Uses demo's external copy
                          (bun run test-projects external demo), and the
                          Starlight shots temp-test-projects/starlight
                          --list  --out=<dir>  --setup (set up one shot and stop, to
                          capture native UI by hand; --theme=dark for its dark one)
                          --restore (undo --setup)

Doing
  open-project [path]     Open a project folder. Defaults to temp-test-projects/kitchen-sink,
                          copied from test-projects/ if it's missing
  reset                   Recreate temp-test-projects/kitchen-sink from test-projects/
  open <file>             Open a file: absolute, or relative to the project or its
                          src/content (the extension is optional)
  run <command-id>        Run a command palette command. --list shows the ids
  type <text>             Type at the editor's cursor
  cursor <solid|blink>    Keep the editor's cursor visible and still for screenshots,
                          even while the window is in the background, until reload
  key <combo>             Send a key combo to the focused element, e.g. mod+b, escape
  click <target>          Click @<ref>, a CSS selector, or --text=<label>
  fill <target> <value>   Set an input's value. Target as for click
  resize <W>x<H>          Resize the window, in logical pixels
  reload                  Reload the webview, e.g. when HMR hasn't picked up a change
  goto <path>             Load another dev-server page in the window, e.g. /styleguide.html.
                          \`goto /\` returns to the app
  styleguide [section...] Screenshot styleguide sections (all by default) with shot's
                          flags, then return to the app
  eval <js>               Run JS in the webview and print the result. An expression,
                          or a function body if it contains "return". --timeout=<ms>

Logs (don't need the app running)
  logs                    Recent warnings and errors from Rust, the webview (including
                          console.*) and the tauri:dev terminal, repeats collapsed
                          --source=rust|js|dev  --level=debug|info|warn|error (warn)
                          --since=<30s|5m|2h|1d> (30m)  --grep=<regex>  --limit=<n> (50)
                          --full (don't truncate)
  logs --crashes          Recent crash reports, and a summary of the newest

Comparing (doesn't need the app running)
  diff <a> <b>            Pixel diff of two PNGs, or of every shot in folder a against the
                          newest shot with the same name in folder b (timestamps ignored),
                          e.g. diff docs/tasks-todo/temporary/baseline docs/tasks-todo/temporary.
                          Any changed pixel counts. Boxes are in image pixels (2x on retina).
                          Writes a diff image for each pair that differs
                          --out=<dir> (docs/tasks-todo/temporary/diff)`

// The project `open-project` and `reset` default to
const DEFAULT_PROJECT = 'kitchen-sink'
const DEFAULT_COPY = path.join(COPIES_DIR, DEFAULT_PROJECT)

/** Reads a positive whole number from a flag's value. */
function parsePositiveInt(name: string, value: string): number {
  const number = Number(value)
  if (!Number.isInteger(number) || number <= 0) {
    throw new Error(`--${name} must be a positive whole number, got "${value}"`)
  }
  return number
}

function parseSize(value: string | undefined) {
  const match = /^(\d+)x(\d+)$/.exec(value ?? '')
  if (!match) throw new Error(`expected a size like 1200x800, got "${value}"`)
  return { width: Number(match[1]), height: Number(match[2]) }
}

/** Reads `--theme`, `--size` and `--out` for `shot` and `styleguide`. */
function parseShotOptions(flags: Flags): ShotOptions {
  const theme = option(flags, 'theme') ?? 'both'
  if (theme !== 'light' && theme !== 'dark' && theme !== 'both') {
    throw new Error(`--theme must be light, dark or both, got "${theme}"`)
  }
  const size = option(flags, 'size')
  return {
    themes: theme === 'both' ? ['light', 'dark'] : [theme],
    size: size === undefined ? undefined : parseSize(size),
    out: option(flags, 'out') ?? SHOT_DIR,
  }
}

/** Reads a click/fill target from `--text=…` or the first param (`@12` or a selector). */
function parseTarget(
  params: string[],
  flags: Flags
): { target: Target; rest: string[] } {
  const text = option(flags, 'text')
  if (text !== undefined) return { target: { text }, rest: params }
  const [first, ...rest] = params
  if (!first)
    throw new Error('needs a target: @<ref>, a CSS selector, or --text=<label>')
  const ref = /^@(\d+)$/.exec(first)
  return { target: ref ? { ref: Number(ref[1]) } : { selector: first }, rest }
}

await runCommands('app', USAGE, {
  status: {
    async run() {
      const health = await call<{ app: string; version: string; pid: number }>(
        'GET',
        '/health'
      )
      const window = await call<WindowInfo>('GET', '/window')
      const identity = await devIdentity()
      print(
        `${health.app} ${health.version} (pid ${health.pid})\n` +
          `window ${window.width}x${window.height} @${window.scale}x, ${window.theme}\n` +
          `slot ${identity.slot}, port ${identity.port}, ${identity.branch} in ${identity.root}`
      )
    },
  },

  state: {
    async run() {
      print(await callApi('state'))
    },
  },

  tree: {
    async run() {
      print(await callApi('tree'))
    },
  },

  shot: {
    options: ['theme', 'size', 'out'],
    async run(params, flags) {
      await takeShots(params[0] ?? 'app', parseShotOptions(flags))
    },
  },

  shots: {
    options: ['out', 'theme'],
    switches: ['list', 'setup', 'restore'],
    async run(params, flags) {
      if (flags.list) {
        print(SHOTS.map(s => s.name).join('\n'))
      } else if (flags.restore) {
        await restoreAfterSetUp()
      } else if (flags.setup) {
        if (params.length !== 1) {
          throw new Error('--setup needs exactly one shot name')
        }
        const theme: Theme =
          option(flags, 'theme') === 'dark' ? 'dark' : 'light'
        await setUpListedShot(params[0]!, theme)
      } else {
        await takeListedShots(
          params,
          option(flags, 'out') ?? 'website/src/assets'
        )
      }
    },
  },

  'open-project': {
    async run(params) {
      const project = params[0] ? path.resolve(params[0]) : DEFAULT_COPY
      if (project === DEFAULT_COPY && !(await exists(DEFAULT_COPY))) {
        await resetCopy(DEFAULT_PROJECT)
      }
      const state = await callApi<AppState>('openProject', project)
      print(`opened ${state.project}`)
    },
  },

  reset: {
    async run() {
      await resetCopy(DEFAULT_PROJECT)
      const state = await callApi<AppState>('state')
      if (state.project === DEFAULT_COPY) await callApi('refreshProject')
      print(`recreated ${path.relative(root, DEFAULT_COPY)}`)
    },
  },

  open: {
    async run(params) {
      const file = params[0]
      if (!file)
        throw new Error('open needs a file, e.g. articles/first-post.md')
      const { project } = await callApi<AppState>('state')
      const bases = path.isAbsolute(file)
        ? ['']
        : project
          ? [project, path.join(project, 'src/content')]
          : [process.cwd()]
      const candidates = bases.flatMap(base => {
        const full = path.resolve(base, file)
        return path.extname(file) ? [full] : [`${full}.md`, `${full}.mdx`]
      })
      let found: string | undefined
      for (const candidate of candidates) {
        if (await exists(candidate)) {
          found = candidate
          break
        }
      }
      if (!found)
        throw new Error(`no such file. Tried:\n  ${candidates.join('\n  ')}`)
      await callApi('openFile', found)
      print(`opened ${project ? path.relative(project, found) : found}`)
    },
  },

  cursor: {
    async run(params) {
      const setting = params[0]
      if (setting !== 'solid' && setting !== 'blink') {
        throw new Error('cursor needs solid or blink')
      }
      await callApi('solidCursor', setting === 'solid')
      print(`cursor: ${setting}`)
    },
  },

  run: {
    switches: ['list'],
    async run(params, flags) {
      if (flags.list) {
        const list = await callApi<{ id: string; label: string }[]>('commands')
        print(list.map(c => `${c.id.padEnd(32)} ${c.label}`).join('\n'))
        return
      }
      if (!params[0])
        throw new Error('run needs a command id. `run --list` shows them')
      await callApi('run', params[0])
      print(`ran ${params[0]}`)
    },
  },

  type: {
    async run(params) {
      const text = params.join(' ')
      if (!text) throw new Error('type needs some text')
      await callApi('type', text)
      print(`typed ${text.length} characters`)
    },
  },

  key: {
    async run(params) {
      if (!params[0]) throw new Error('key needs a combo, e.g. mod+b')
      const result = await callApi<{ target: string; handled: boolean }>(
        'key',
        params[0]
      )
      print(
        `${params[0]} → ${result.target}${result.handled ? ' (handled)' : ''}`
      )
    },
  },

  click: {
    options: ['text'],
    async run(params, flags) {
      const { target } = parseTarget(params, flags)
      print(`clicked ${await callApi<string>('click', target)}`)
    },
  },

  fill: {
    options: ['text'],
    async run(params, flags) {
      const { target, rest } = parseTarget(params, flags)
      print(`filled ${await callApi<string>('fill', target, rest.join(' '))}`)
    },
  },

  reload: {
    async run() {
      await navigate({ reload: true })
      print('reloaded')
    },
  },

  goto: {
    async run(params) {
      const target = params[0]
      if (!target?.startsWith('/')) {
        throw new Error(
          'goto needs a path on the dev server, e.g. /styleguide.html'
        )
      }
      await navigate({ url: target })
      print(`at ${target}`)
    },
  },

  styleguide: {
    options: ['theme', 'size', 'out'],
    async run(params, flags) {
      const shotOptions = parseShotOptions(flags)
      // Loading the styleguide reloads the app, so note what was open to restore it
      const before = await callApi<AppState>('state').catch(() => null)
      // The index page links to every section
      await navigate({ url: '/styleguide.html' })
      const all = await call<string[]>('POST', '/eval', {
        js: 'return [...document.querySelectorAll("[data-section]")].map(a => a.dataset.section)',
      })
      const unknown = params.filter(id => !all.includes(id))
      try {
        if (unknown.length) {
          throw new Error(
            `unknown sections: ${unknown.join(', ')}. Sections: ${all.join(', ')}`
          )
        }
        for (const id of params.length ? params : all) {
          await navigate({ url: `/styleguide.html?section=${id}` })
          await takeShots(`styleguide-${id}`, shotOptions)
        }
      } finally {
        await navigate({ url: '/' })
        if (before?.project) await callApi('openProject', before.project)
        if (before?.file) await callApi('openFile', before.file.path)
      }
    },
  },

  resize: {
    async run(params) {
      const window = await call<WindowInfo>(
        'POST',
        '/window',
        parseSize(params[0])
      )
      print(`window ${window.width}x${window.height}`)
    },
  },

  logs: {
    options: ['source', 'level', 'since', 'grep', 'limit'],
    switches: ['full', 'crashes'],
    async run(_params, flags) {
      const { identifier, productName } = await devIdentity()
      if (flags.crashes) {
        print(await readCrashes([productName, 'Astro Editor']))
        return
      }
      const source = option(flags, 'source')
      const grep = option(flags, 'grep')
      print(
        await readLogs(identifier, productName, {
          source: source === undefined ? undefined : parseSource(source),
          level: parseLevel(option(flags, 'level') ?? 'warn'),
          sinceMs: parseDuration(option(flags, 'since') ?? '30m'),
          grep: grep ? new RegExp(grep, 'i') : undefined,
          limit: parsePositiveInt('limit', option(flags, 'limit') ?? '50'),
          full: Boolean(flags.full),
        })
      )
    },
  },

  diff: {
    options: ['out'],
    async run(params, flags) {
      const [a, b] = params
      if (!a || !b) {
        throw new Error(
          'diff needs two PNGs or two folders of shots, e.g. docs/tasks-todo/temporary/baseline docs/tasks-todo/temporary'
        )
      }
      const out = option(flags, 'out') ?? `${SHOT_DIR}/diff`
      print(
        await diffShots(
          path.resolve(a),
          path.resolve(b),
          path.resolve(root, out),
          root
        )
      )
    },
  },

  eval: {
    options: ['timeout'],
    async run(params, flags) {
      const js = params.join(' ')
      if (!js)
        throw new Error(
          'eval needs some JS, e.g. `bun run app eval document.title`'
        )
      const timeout = option(flags, 'timeout')
      const timeoutMs =
        timeout === undefined ? undefined : parsePositiveInt('timeout', timeout)
      const body = /\breturn\b/.test(js) ? js : `return (${js})`
      print(await call('POST', '/eval', { js: body, timeoutMs }))
    },
  },
})
