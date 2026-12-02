// Drives the running dev app through its debug-only agent bridge
// (src-tauri/src/agent_bridge) and the `window.__agentBridge` API it calls in the webview
// (src/lib/agent-bridge). Needs `bun run tauri:dev` to be running.
//
//   bun run app shot sidebar                  # light + dark PNGs in docs/tasks-todo/temporary
//   bun run app open-project                  # open temp-test-projects/kitchen-sink
//   bun run app open articles/first-post.md   # open a file in the current project
//   bun run app tree                          # outline of the visible UI, with refs to click
//
// Run `bun run app help` for every command.
import { mkdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { Scene } from '../src/lib/agent-bridge/api'
import type { Target } from '../src/lib/agent-bridge/page'
import { diffShots } from './app-diff'
import {
  contactSheets,
  DEFAULT_SCENE,
  DEFAULT_SIZE,
  cropSnapshot,
  DEMO_COPY,
  DEMO_PROJECT,
  frameCrop,
  frameWindow,
  LISTED_PROJECTS_DIR,
  selectShots,
  SHOT_PANEL_LAYOUT,
  shotFileName,
  SHOTS,
  THEMES,
  type ContactSheetRow,
  type ListedProjectSpec,
  type Shot,
  type ShotStep,
  type Theme,
} from './app-shots'
import { devIdentity } from './dev-slot'
import { parseDuration, parseLevel, readCrashes, readLogs } from './app-logs'
import { COPIES_DIR, exists, HISTORY_DATE, resetCopy } from './test-projects'

const USAGE = `Usage: bun run app <command> [args] [flags]

Looking
  status                  App name, version, window size and theme, and the
                          checkout, branch and dev slot it belongs to
  state                   Project, file, panels, theme, editor, dialogs and toasts
  tree                    Outline of the visible UI. Controls get [n] refs for click/fill
  shot [name]             PNGs of the window, light then dark, in docs/tasks-todo/temporary
                          --theme=light|dark|both  --size=<W>x<H>  --out=<dir>
  shots [name...]         Retake the website's screenshots (all by default), light and
                          dark, from the shot list in scripts/app-shots.ts, into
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

type BridgeInfo = { port: number; token: string; pid: number }
type WindowInfo = {
  width: number
  height: number
  scale: number
  theme: string
}
type AppState = { project: string | null; file: { path: string } | null }

const root = path.join(import.meta.dir, '..')
// The project `open-project` and `reset` default to
const DEFAULT_PROJECT = 'kitchen-sink'
const DEFAULT_COPY = path.join(COPIES_DIR, DEFAULT_PROJECT)
const SHOT_DIR = 'docs/tasks-todo/temporary'
// Long enough for openProject, which waits for collections to load
const API_TIMEOUT_MS = 30_000

const args = process.argv.slice(2)
const flags = Object.fromEntries(
  args
    .filter(a => a.startsWith('--'))
    .map(a => {
      const [k, ...v] = a.slice(2).split('=')
      return [k, v.length ? v.join('=') : true]
    })
) as Record<string, string | true>
const [command, ...params] = args.filter(a => !a.startsWith('--'))

// The flags each command takes; anything else is rejected rather than ignored
const COMMAND_FLAGS: Record<string, string[]> = {
  shot: ['theme', 'size', 'out'],
  shots: ['list', 'out', 'setup', 'restore', 'theme'],
  styleguide: ['theme', 'size', 'out'],
  diff: ['out'],
  run: ['list'],
  click: ['text'],
  fill: ['text'],
  eval: ['timeout'],
  logs: ['source', 'level', 'since', 'grep', 'limit', 'full', 'crashes'],
}
// The only flags that can be given without a value
const SWITCHES = ['list', 'full', 'crashes', 'setup', 'restore']

function print(value: unknown) {
  console.log(
    typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  )
}

// The bridge writes its port and token to the dev app's data dir on startup.
// The dev identity (from this checkout's dev slot) decides which app that is.
let bridge: BridgeInfo | undefined
async function bridgeInfo(): Promise<BridgeInfo> {
  if (bridge) return bridge
  const { identifier, root: checkoutRoot } = await devIdentity()
  const file = Bun.file(
    path.join(
      homedir(),
      'Library/Application Support',
      identifier,
      'agent-bridge.json'
    )
  )
  if (!(await file.exists())) {
    throw new Error(
      `the dev app isn't running. Start it with \`bun run tauri:dev\` in ${checkoutRoot}`
    )
  }
  bridge = (await file.json()) as BridgeInfo
  return bridge
}

/** Whether a process is alive. EPERM means it exists but belongs to someone else. */
function isRunning(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function call<T>(
  method: 'GET' | 'POST',
  route: string,
  body?: unknown
): Promise<T> {
  const { port, token, pid } = await bridgeInfo()
  let response: Response
  try {
    response = await fetch(`http://127.0.0.1:${port}${route}`, {
      method,
      headers: {
        'x-agent-bridge-token': token,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error(
      isRunning(pid)
        ? `can't reach the bridge on port ${port}. Is \`bun run tauri:dev\` still running?`
        : "the dev app isn't running (it stopped without cleaning up). Start it with `bun run tauri:dev`"
    )
  }
  const result = (await response.json()) as {
    ok: boolean
    value?: T
    error?: string
  }
  if (!result.ok) throw new Error(result.error ?? `HTTP ${response.status}`)
  return result.value as T
}

/**
 * A JavaScript literal for `value`. JSON is valid JS except for a few characters
 * that can end a script or a line, so those are escaped.
 */
function jsLiteral(value: unknown): string {
  return JSON.stringify(value).replace(
    /[<>/\u2028\u2029]/g,
    c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  )
}

/**
 * Calls a `window.__agentBridge` method in the webview, inside `withFrames` so
 * that UI waiting on animation frames still works while the window is hidden.
 */
function callApi<T = unknown>(
  method: string,
  ...methodArgs: unknown[]
): Promise<T> {
  const js =
    `if (!window.__agentBridge) throw new Error("window.__agentBridge isn't installed. Is the app's page loaded?")\n` +
    `return await window.__agentBridge.withFrames(() => window.__agentBridge.${method}(...${jsLiteral(methodArgs)}))`
  return call<T>('POST', '/eval', { js, timeoutMs: API_TIMEOUT_MS })
}

/** Reads a positive whole number from a flag's value. */
function parsePositiveInt(name: string, value: string): number {
  const number = Number(value)
  if (!Number.isInteger(number) || number <= 0) {
    throw new Error(`--${name} must be a positive whole number, got "${value}"`)
  }
  return number
}

function parseSize(value: string | true | undefined) {
  const match = /^(\d+)x(\d+)$/.exec(typeof value === 'string' ? value : '')
  if (!match) throw new Error(`expected a size like 1200x800, got "${value}"`)
  return { width: Number(match[1]), height: Number(match[2]) }
}

/** Reads a click/fill target from `--text=…` or the first param (`@12` or a selector). */
function parseTarget(): { target: Target; rest: string[] } {
  if (typeof flags.text === 'string')
    return { target: { text: flags.text }, rest: params }
  const [first, ...rest] = params
  if (!first)
    throw new Error('needs a target: @<ref>, a CSS selector, or --text=<label>')
  const ref = /^@(\d+)$/.exec(first)
  return { target: ref ? { ref: Number(ref[1]) } : { selector: first }, rest }
}

// A timestamp (YYYYMMDD-HHMMSS) shared by every shot in a run, so they sort together
function stamp() {
  return new Date()
    .toISOString()
    .slice(0, 19)
    .replace(/[:T-]/g, m => (m === 'T' ? '-' : ''))
}

/**
 * Loads a dev-server page (`{ url: '/styleguide.html' }`) or reloads the current
 * one, then waits for the new page's API. The old page is marked first, so a
 * page without the mark is the new one.
 */
async function navigate(target: { url: string } | { reload: true }) {
  await call('POST', '/eval', { js: 'window.__agentBridgeReloading = true' })
  await call('POST', '/window', target)
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    await Bun.sleep(200)
    const fresh = await call<boolean>('POST', '/eval', {
      js: 'return Boolean(window.__agentBridge) && !window.__agentBridgeReloading',
    }).catch(() => false)
    if (fresh) {
      await callApi('idle')
      return
    }
  }
  throw new Error("the page didn't load within 15s")
}

/**
 * Screenshots the current page in each theme from `--theme`, at `--size` if
 * given, then restores the theme and size.
 */
async function takeShots(name: string) {
  const theme = flags.theme ?? 'both'
  if (theme !== 'light' && theme !== 'dark' && theme !== 'both') {
    throw new Error(`--theme must be light, dark or both, got "${theme}"`)
  }
  const themes = theme === 'both' ? ['light', 'dark'] : [theme]
  const out = typeof flags.out === 'string' ? flags.out : SHOT_DIR
  const runStamp = stamp()

  const before = await call<WindowInfo>('GET', '/window')
  const pageTheme = await callApi<string>('getTheme')
  try {
    if (flags.size) await call('POST', '/window', parseSize(flags.size))
    await callApi('shotMode', true)
    for (const t of themes) {
      // The native appearance only affects vibrancy, which snapshots don't
      // capture. The page theme is set directly because a hidden window doesn't
      // get prefers-color-scheme changes until it renders again.
      await call('POST', '/window', { theme: t })
      await callApi('setTheme', t)
      await callApi('idle')
      const window = await call<WindowInfo>('GET', '/window')
      const file = path.resolve(
        root,
        out,
        `${name}-${t}-${window.width}x${window.height}-${runStamp}.png`
      )
      const shot = await call<{ width: number; height: number }>(
        'POST',
        '/snapshot',
        {
          path: file,
        }
      )
      print(`${path.relative(root, file)} (${shot.width}x${shot.height}px)`)
    }
  } finally {
    await callApi('shotMode', false)
    await call('POST', '/window', { theme: 'system' })
    await callApi('setTheme', pageTheme)
    if (flags.size) {
      await call('POST', '/window', {
        width: before.width,
        height: before.height,
      })
    }
  }
}

async function runShotStep(step: ShotStep) {
  if ('run' in step) await callApi('run', step.run)
  else if ('click' in step) await callApi('click', { text: step.click })
  else if ('clickSelector' in step) {
    await callApi('click', { selector: step.clickSelector })
  } else if ('key' in step) await callApi('key', step.key)
  else if ('waitForIssues' in step) await callApi('waitForIssues')
  else if ('issue' in step) await callApi('showIssue', step.issue)
  else if ('hideBars' in step) await callApi('hideBars')
  else if ('builderImage' in step) {
    const [prop, specifier] = step.builderImage
    await callApi('setBuilderImage', prop, {
      file_name: path.basename(specifier),
      specifier,
    })
  } else if ('builderEntry' in step) {
    const [prop, collection, id] = step.builderEntry
    await callApi('setBuilderEntry', prop, { collection, id })
  } else if ('js' in step) {
    await call('POST', '/eval', { js: step.js })
    await callApi('idle')
  } else if ('scrollTo' in step) {
    await call('POST', '/eval', {
      js: `const text = ${jsLiteral(step.scrollTo)}
        const root = document.querySelector('[role="dialog"]') ?? document.body
        const el = [...root.querySelectorAll('*')].find(
          e => !e.children.length && e.textContent.trim() === text
        )
        if (!el) throw new Error('Nothing with the text ' + text)
        el.scrollIntoView({ block: 'start' })`,
    })
    await callApi('idle')
  } else if ('fill' in step) {
    await callApi('fill', { text: step.fill[0] }, step.fill[1])
  } else if ('cursor' in step) {
    await callApi('placeCursor', step.cursor)
  } else if ('hoverImage' in step) {
    await callApi('hoverImage', step.hoverImage)
  } else if ('replaceText' in step) {
    await call('POST', '/eval', {
      js: `const [from, to] = ${jsLiteral(step.replaceText)}
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const node = walker.currentNode
          if (node.nodeValue.includes(from)) node.nodeValue = node.nodeValue.replaceAll(from, to)
        }`,
    })
  } else {
    await callApi('rememberAdded', path.join(DEMO_PROJECT, step.added))
    await callApi('idle')
  }
}

const PANEL_LAYOUT_KEY = 'panel-v4:astro-editor-layout'

/**
 * Sets the saved panel widths, which the app only reads when the page loads.
 * Saves the open file first, since the reload discards unsaved edits.
 */
async function setPanelLayout(layout: string | null) {
  await callApi('saveOpenFile')
  const key = jsLiteral(PANEL_LAYOUT_KEY)
  await call('POST', '/eval', {
    js:
      layout === null
        ? `localStorage.removeItem(${key})`
        : `localStorage.setItem(${key}, ${jsLiteral(layout)})`,
  })
  await navigate({ reload: true })
}

/**
 * The logical-pixel box around the element matching `selector`, or around
 * `text` in the smallest element that has `contains`.
 */
async function cropBox(
  cropTo: NonNullable<Shot['cropTo']>
): Promise<NonNullable<Shot['crop']>> {
  const { margin = 8 } = cropTo
  const find =
    'selector' in cropTo
      ? `const el = document.querySelector(${jsLiteral(cropTo.selector)})
      if (!el) throw new Error('Nothing matches ' + ${jsLiteral(cropTo.selector)})`
      : `const text = ${jsLiteral(cropTo.text)}, contains = ${jsLiteral(cropTo.contains)}
      let el = [...document.querySelectorAll('body *')].find(
        e => !e.children.length && e.textContent.trim() === text
      )
      if (!el) throw new Error('Nothing with the text ' + text)
      while (!el.textContent.includes(contains)) el = el.parentElement`
  return call('POST', '/eval', {
    js: `const margin = ${margin}
      ${find}
      const r = el.getBoundingClientRect()
      const x = Math.max(0, Math.floor(r.left) - margin), y = Math.max(0, Math.floor(r.top) - margin)
      return [x, y,
        Math.min(innerWidth, Math.ceil(r.right) + margin) - x,
        Math.min(innerHeight, Math.ceil(r.bottom) + margin) - y]`,
  })
}

/**
 * The dev build's project registry, which the app reads each time the project
 * list opens, and the copy of it `withProjectList` keeps while it's swapped.
 */
async function projectRegistry() {
  const { identifier } = await devIdentity()
  const file = path.join(
    homedir(),
    'Library/Application Support',
    identifier,
    'preferences/project-registry.json'
  )
  return { file, backup: Bun.file(`${file}.before-shot`) }
}

/** Puts back a project registry that a killed `withProjectList` left swapped */
async function restoreProjectList() {
  const { file, backup } = await projectRegistry()
  if (!(await backup.exists())) return
  await Bun.write(file, await backup.text())
  await backup.delete()
}

/**
 * Runs `fn` with the dev app's project list holding only demo and `others`,
 * then puts the list back. A copy of the real registry stays beside it until
 * then, so if the run is killed, `restoreProjectList` puts it back: the next
 * `shots` run or `shots --restore` does.
 */
async function withProjectList<T>(
  others: ListedProjectSpec[],
  fn: () => Promise<T>
): Promise<T> {
  await restoreProjectList()
  const { file, backup } = await projectRegistry()
  await callApi('openProject', DEMO_PROJECT)
  const original = await Bun.file(file).text()
  const registry = JSON.parse(original) as {
    projects: Record<string, { id: string; path: string }>
  }
  const demo = Object.values(registry.projects).find(
    p => p.path === DEMO_PROJECT
  )
  if (!demo) throw new Error(`demo isn't in the registry at ${file}`)

  await rm(LISTED_PROJECTS_DIR, { recursive: true, force: true })
  // Read from the app's moved clock (see setUpShot), so "42 minutes ago" is exact
  await callApi('setClock', HISTORY_DATE)
  const now = await call<number>('POST', '/eval', { js: 'return Date.now()' })
  const listed = [demo]
  for (const { name, openedMinutesAgo, favicon, missing } of others) {
    const dir = path.join(LISTED_PROJECTS_DIR, name)
    if (!missing) await mkdir(dir, { recursive: true })
    if (favicon) {
      await Bun.write(
        path.join(dir, 'public', `favicon${path.extname(favicon)}`),
        Bun.file(path.join(root, favicon))
      )
    }
    const opened = new Date(now - openedMinutesAgo * 60_000)
    listed.push({
      id: `${name}-shot`,
      name,
      path: dir,
      lastOpened: opened.toISOString(),
      created: opened.toISOString(),
      lastEntry: null,
    } as (typeof listed)[number])
  }

  await Bun.write(backup, original)
  try {
    const projects = Object.fromEntries(listed.map(p => [p.id, p]))
    await Bun.write(file, JSON.stringify({ ...registry, projects }, null, 2))
    return await fn()
  } finally {
    await Bun.write(file, original)
    await backup.delete()
  }
}

/** Gets the app into a shot's state in one theme, from whatever was showing. */
async function setUpShot(shot: Shot, theme: Theme) {
  const project = shot.project ?? DEMO_COPY
  if (!(await exists(project.path))) {
    throw new Error(
      `${project.path} is missing. Make it with \`${project.make}\``
    )
  }
  // The day demo's git history counts back from, so relative times and today's
  // date read the same whenever the shots are retaken. Only the first call in a
  // run moves the clock; after that it keeps ticking
  await callApi('setClock', HISTORY_DATE)
  await callApi('openProject', project.path)
  await callApi('setProjectSettings', {
    project: {
      gitPanel: shot.gitPanel ?? false,
      addComponentImports: shot.addComponentImports ?? true,
    },
    collections: project.collections,
  })
  const [width, height] = shot.size ?? DEFAULT_SIZE
  await call('POST', '/window', { width, height })
  // The scene is set after the file opens, because highlights and checks only
  // run straight away when their settings change on the open document
  await callApi('setScene', DEFAULT_SCENE)
  if (shot.file) {
    await callApi('openFile', path.join(project.path, 'src/content', shot.file))
  }
  await callApi('setScene', { ...DEFAULT_SCENE, ...shot.scene })
  // The editor and panels keep their scroll positions from earlier shots
  await call('POST', '/eval', {
    js: `document.querySelectorAll('*').forEach(el => { el.scrollTop = 0 })`,
  })
  await callApi('solidCursor', shot.solidCursor ?? false)
  // Before the steps, because a theme change closes editor tooltips
  await call('POST', '/window', { theme })
  await callApi('setTheme', theme)
  await callApi('idle')
  for (const step of shot.steps ?? []) await runShotStep(step)
}

/** What shots change in the dev app, to put back afterwards */
type AppSnapshot = {
  window: WindowInfo
  state: AppState
  scene: Scene
  theme: string
  panelLayout: string | null
}

// Where `shots --setup` keeps the app's state until `shots --restore`
const savedAppState = Bun.file(
  path.join(root, SHOT_DIR, 'raw', 'app-state-before-setup.json')
)

async function captureAppState(): Promise<AppSnapshot> {
  return {
    window: await call<WindowInfo>('GET', '/window'),
    state: await callApi<AppState>('state'),
    scene: await callApi<Scene>('scene'),
    theme: await callApi<string>('getTheme'),
    panelLayout: await call<string | null>('POST', '/eval', {
      js: `return localStorage.getItem(${jsLiteral(PANEL_LAYOUT_KEY)})`,
    }),
  }
}

async function restoreAppState(before: AppSnapshot) {
  await restoreProjectList()
  await call('POST', '/window', { theme: 'system' })
  await callApi('setTheme', before.theme)
  await call('POST', '/window', {
    width: before.window.width,
    height: before.window.height,
  })
  // Reloads the page, which also puts back the real clock, the blinking cursor
  // and the transitions shot mode turned off
  await setPanelLayout(before.panelLayout)
  if (before.state.project) {
    await callApi('openProject', before.state.project)
  }
  await callApi('setScene', before.scene)
  if (before.state.file) await callApi('openFile', before.state.file.path)
  if (await savedAppState.exists()) await savedAppState.delete()
}

/**
 * Takes one shot in one theme and writes it, cropped onto a mat or in a window
 * frame. Returns the image.
 */
async function takeListedShot(shot: Shot, theme: Theme, out: string) {
  await callApi('shotMode', true)
  await callApi('measureEditor')
  await callApi('settle')
  const raw = path.resolve(
    root,
    SHOT_DIR,
    'raw',
    shotFileName(shot.name, theme)
  )
  await mkdir(path.dirname(raw), { recursive: true })
  await call('POST', '/snapshot', { path: raw })
  const crop = shot.cropTo ? await cropBox(shot.cropTo) : shot.crop
  await callApi('shotMode', false)
  for (const step of shot.after ?? []) await runShotStep(step)
  const file = path.resolve(root, out, shotFileName(shot.name, theme))
  await mkdir(path.dirname(file), { recursive: true })
  const snapshot = Buffer.from(await Bun.file(raw).arrayBuffer())
  const image = crop
    ? frameCrop(cropSnapshot(snapshot, crop), theme)
    : frameWindow(snapshot)
  await Bun.write(file, image)
  print(path.relative(root, file))
  return image
}

/**
 * Writes the contact sheets for a run to docs/tasks-todo/temporary, replacing
 * the last run's, and returns their paths.
 */
async function writeContactSheets(rows: ContactSheetRow[]) {
  const dir = path.join(root, SHOT_DIR)
  for (const old of new Bun.Glob('contact-sheet*.png').scanSync(dir)) {
    await rm(path.join(dir, old))
  }
  const sheets = contactSheets(rows)
  const files = sheets.map((_, i) =>
    path.join(
      dir,
      sheets.length > 1 ? `contact-sheet-${i + 1}.png` : 'contact-sheet.png'
    )
  )
  await Promise.all(sheets.map((sheet, i) => Bun.write(files[i]!, sheet)))
  return files
}

const commands: Record<string, () => Promise<void>> = {
  async status() {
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

  async state() {
    print(await callApi('state'))
  },

  async tree() {
    print(await callApi('tree'))
  },

  async shot() {
    await takeShots(params[0] ?? 'app')
  },

  async shots() {
    if (flags.list) {
      print(SHOTS.map(s => s.name).join('\n'))
      return
    }
    if (flags.restore) {
      if (!(await savedAppState.exists())) {
        throw new Error('nothing to restore: no shot is set up')
      }
      await restoreAppState((await savedAppState.json()) as AppSnapshot)
      print('restored the app')
      return
    }
    const selected = selectShots(params)
    if (flags.setup) {
      if (selected.length !== 1 || !params.length) {
        throw new Error('--setup needs exactly one shot name')
      }
      // Kept on disk, so a second --setup still goes back to the original state
      if (!(await savedAppState.exists())) {
        await Bun.write(savedAppState, JSON.stringify(await captureAppState()))
      }
      await setPanelLayout(JSON.stringify(SHOT_PANEL_LAYOUT))
      await setUpShot(selected[0]!, flags.theme === 'dark' ? 'dark' : 'light')
      print(
        `${selected[0]!.name} is set up. Take it on the Mac, then run \`bun run app shots --restore\``
      )
      return
    }

    const out = typeof flags.out === 'string' ? flags.out : 'website/src/assets'
    const before = (await savedAppState.exists())
      ? ((await savedAppState.json()) as AppSnapshot)
      : await captureAppState()
    const rows: ContactSheetRow[] = []
    try {
      await setPanelLayout(JSON.stringify(SHOT_PANEL_LAYOUT))
      for (const shot of selected) {
        const takeBothThemes = async () => {
          const images: Buffer[] = []
          for (const theme of THEMES) {
            await setUpShot(shot, theme)
            images.push(await takeListedShot(shot, theme, out))
          }
          return images
        }
        const images = shot.otherProjects
          ? await withProjectList(shot.otherProjects, takeBothThemes)
          : await takeBothThemes()
        rows.push({ label: shot.name, images })
      }
    } finally {
      await restoreAppState(before)
      // Also after a failure, to see what went wrong in the shots that ran
      if (rows.length) {
        for (const file of await writeContactSheets(rows)) {
          print(path.relative(root, file))
        }
      }
    }
  },

  async 'open-project'() {
    const project = params[0] ? path.resolve(params[0]) : DEFAULT_COPY
    if (project === DEFAULT_COPY && !(await exists(DEFAULT_COPY))) {
      await resetCopy(DEFAULT_PROJECT)
    }
    const state = await callApi<AppState>('openProject', project)
    print(`opened ${state.project}`)
  },

  async reset() {
    await resetCopy(DEFAULT_PROJECT)
    const state = await callApi<AppState>('state')
    if (state.project === DEFAULT_COPY) await callApi('refreshProject')
    print(`recreated ${path.relative(root, DEFAULT_COPY)}`)
  },

  async open() {
    const file = params[0]
    if (!file) throw new Error('open needs a file, e.g. articles/first-post.md')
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

  async cursor() {
    const setting = params[0]
    if (setting !== 'solid' && setting !== 'blink') {
      throw new Error('cursor needs solid or blink')
    }
    await callApi('solidCursor', setting === 'solid')
    print(`cursor: ${setting}`)
  },

  async run() {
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

  async type() {
    const text = params.join(' ')
    if (!text) throw new Error('type needs some text')
    await callApi('type', text)
    print(`typed ${text.length} characters`)
  },

  async key() {
    if (!params[0]) throw new Error('key needs a combo, e.g. mod+b')
    const result = await callApi<{ target: string; handled: boolean }>(
      'key',
      params[0]
    )
    print(
      `${params[0]} → ${result.target}${result.handled ? ' (handled)' : ''}`
    )
  },

  async click() {
    const { target } = parseTarget()
    print(`clicked ${await callApi<string>('click', target)}`)
  },

  async fill() {
    const { target, rest } = parseTarget()
    print(`filled ${await callApi<string>('fill', target, rest.join(' '))}`)
  },

  async reload() {
    await navigate({ reload: true })
    print('reloaded')
  },

  async goto() {
    const target = params[0]
    if (!target?.startsWith('/')) {
      throw new Error(
        'goto needs a path on the dev server, e.g. /styleguide.html'
      )
    }
    await navigate({ url: target })
    print(`at ${target}`)
  },

  async styleguide() {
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
        await takeShots(`styleguide-${id}`)
      }
    } finally {
      await navigate({ url: '/' })
      if (before?.project) await callApi('openProject', before.project)
      if (before?.file) await callApi('openFile', before.file.path)
    }
  },

  async resize() {
    const window = await call<WindowInfo>(
      'POST',
      '/window',
      parseSize(params[0])
    )
    print(`window ${window.width}x${window.height}`)
  },

  async logs() {
    const { identifier, productName } = await devIdentity()
    if (flags.crashes) {
      print(await readCrashes([productName, 'Astro Editor']))
      return
    }
    const value = (name: string) =>
      typeof flags[name] === 'string' ? flags[name] : undefined
    const source = value('source')
    if (source && source !== 'rust' && source !== 'js' && source !== 'dev') {
      throw new Error(`--source must be rust, js or dev, got "${source}"`)
    }
    print(
      await readLogs(identifier, productName, {
        source,
        level: parseLevel(value('level') ?? 'warn'),
        sinceMs: parseDuration(value('since') ?? '30m'),
        grep: value('grep') ? new RegExp(value('grep')!, 'i') : undefined,
        limit: parsePositiveInt('limit', value('limit') ?? '50'),
        full: Boolean(flags.full),
      })
    )
  },

  async diff() {
    const [a, b] = params
    if (!a || !b) {
      throw new Error(
        'diff needs two PNGs or two folders of shots, e.g. docs/tasks-todo/temporary/baseline docs/tasks-todo/temporary'
      )
    }
    const out = typeof flags.out === 'string' ? flags.out : `${SHOT_DIR}/diff`
    print(
      await diffShots(
        path.resolve(a),
        path.resolve(b),
        path.resolve(root, out),
        root
      )
    )
  },

  async eval() {
    const js = params.join(' ')
    if (!js)
      throw new Error(
        'eval needs some JS, e.g. `bun run app eval document.title`'
      )
    const timeoutMs =
      typeof flags.timeout === 'string'
        ? parsePositiveInt('timeout', flags.timeout)
        : undefined
    const body = /\breturn\b/.test(js) ? js : `return (${js})`
    print(await call('POST', '/eval', { js: body, timeoutMs }))
  },
}

if (!command || command === 'help' || !(command in commands)) {
  if (command && command !== 'help')
    console.error(`app: unknown command "${command}"\n`)
  console.log(USAGE)
  process.exit(command && command !== 'help' ? 1 : 0)
}
const unknownFlags = Object.keys(flags).filter(
  flag => !(COMMAND_FLAGS[command] ?? []).includes(flag)
)
if (unknownFlags.length) {
  const allowed = COMMAND_FLAGS[command]?.map(f => `--${f}`).join(', ')
  console.error(
    `app: ${command} doesn't take ${unknownFlags.map(f => `--${f}`).join(', ')}` +
      (allowed ? `. It takes ${allowed}` : '')
  )
  process.exit(1)
}
// `--grep=` counts as missing too
const bareFlags = Object.keys(flags).filter(
  flag =>
    (flags[flag] === true || flags[flag] === '') && !SWITCHES.includes(flag)
)
if (bareFlags.length) {
  console.error(
    `app: ${bareFlags.map(f => `--${f}`).join(', ')} needs a value, e.g. --${bareFlags[0]}=…`
  )
  process.exit(1)
}

try {
  await commands[command]!()
} catch (error) {
  console.error(
    `app: ${error instanceof Error ? error.message : String(error)}`
  )
  process.exit(1)
}
