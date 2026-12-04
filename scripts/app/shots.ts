// Screenshots of the dev app: `app shot` and `app styleguide` (takeShots), and
// the website's shots from the list in shot-list.ts (`app shots`).
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import type { Scene } from '../../src/lib/agent-bridge/api'
import { appDataDir } from '../lib/app-dirs'
import { print } from '../lib/cli'
import { devIdentity } from '../lib/dev-slot'
import { exists, output, root } from '../lib/files'
import { HISTORY_DATE } from '../lib/test-projects'
import {
  type AppState,
  call,
  callApi,
  jsLiteral,
  navigate,
  type WindowInfo,
} from './bridge'
import {
  contactSheets,
  type ContactSheetRow,
  cropSnapshot,
  frameCrop,
  frameWindow,
} from './images'
import {
  DEFAULT_SCENE,
  DEFAULT_SIZE,
  DEMO_COPY,
  DEMO_PROJECT,
  LISTED_PROJECTS_DIR,
  type ListedProjectSpec,
  selectShots,
  SHOT_PANEL_LAYOUT,
  type ProjectFile,
  shotFileName,
  type Shot,
  type ShotProject,
  type ShotStep,
  type Theme,
  THEMES,
} from './shot-list'

/** Where screenshots go, unless `--out` says otherwise */
export const SHOT_DIR = 'docs/tasks-todo/temporary'

// A timestamp (YYYYMMDD-HHMMSS) shared by every shot in a run, so they sort together
function stamp() {
  return new Date()
    .toISOString()
    .slice(0, 19)
    .replace(/[:T-]/g, m => (m === 'T' ? '-' : ''))
}

export interface ShotOptions {
  themes: Theme[]
  /** The window size to take them at, rather than the current one */
  size?: { width: number; height: number }
  out: string
}

/**
 * Captures the app's X window, title bar and menu bar included, with xdotool
 * and ImageMagick, which the `bun run linux` container has. The bridge's own
 * snapshot is macOS-only, and on Linux would leave out the native bars.
 *
 * WebKitGTK paints to the window a few hundred milliseconds after the page
 * changes, so it captures until two captures in a row are the same. Without
 * their date chunks, captures of an unchanged window are byte-identical.
 */
async function captureLinuxWindow(file: string) {
  const { pid } = await call<{ pid: number }>('GET', '/health')
  const [window] = output([
    'xdotool',
    'search',
    '--onlyvisible',
    '--pid',
    String(pid),
  ]).split('\n')
  if (!window) throw new Error(`no visible window for the dev app (pid ${pid})`)
  await mkdir(path.dirname(file), { recursive: true })
  let previous: Buffer | undefined
  for (let attempt = 0; attempt < 10; attempt++) {
    await Bun.sleep(attempt === 0 ? 500 : 250)
    output([
      'import',
      '-window',
      window,
      '-frame',
      '-define',
      'png:exclude-chunk=date,time',
      file,
    ])
    const capture = Buffer.from(await Bun.file(file).arrayBuffer())
    if (previous?.equals(capture)) break
    previous = capture
  }
  const [width, height] = output(['identify', '-format', '%w %h', file])
    .split(' ')
    .map(Number)
  return { width, height }
}

/**
 * Screenshots the current page in each theme, at `size` if given, then
 * restores the theme and size.
 */
export async function takeShots(
  name: string,
  { themes, size, out }: ShotOptions
) {
  const runStamp = stamp()
  const before = await call<WindowInfo>('GET', '/window')
  const pageTheme = await callApi<string>('getTheme')
  try {
    if (size) await call('POST', '/window', size)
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
      const shot =
        process.platform === 'linux'
          ? await captureLinuxWindow(file)
          : await call<{ width: number; height: number }>('POST', '/snapshot', {
              path: file,
            })
      print(`${path.relative(root, file)} (${shot.width}x${shot.height}px)`)
    }
  } finally {
    await callApi('shotMode', false)
    await call('POST', '/window', { theme: 'system' })
    await callApi('setTheme', pageTheme)
    if (size) {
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
    appDataDir(identifier),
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

const PROJECT_FILE = '.astro-editor.json'

/**
 * Gives the project this `.astro-editor.json`, or removes it, then has the
 * open project read it again
 */
async function setProjectFile(project: ShotProject, file?: ProjectFile) {
  const at = path.join(project.path, PROJECT_FILE)
  if (file) {
    await Bun.write(at, JSON.stringify(file, null, 2))
  } else if (await exists(at)) {
    await rm(at)
  } else {
    return
  }
  await callApi('refreshProject')
}

/**
 * The project's collection settings with every one it's meant to have unset,
 * so a project file's show through. Null rather than undefined, which wouldn't
 * survive the JSON the bridge sends
 */
function unsetCollections(project: ShotProject) {
  return Object.fromEntries(
    Object.entries(project.collections).map(([name, settings]) => [
      name,
      Object.fromEntries(Object.keys(settings).map(key => [key, null])),
    ])
  )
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
  await setProjectFile(project, shot.projectFile)
  await callApi('setProjectSettings', {
    project: {
      gitPanel: shot.gitPanel ?? false,
      addComponentImports: shot.addComponentImports ?? true,
    },
    collections: shot.projectFile
      ? unsetCollections(project)
      : project.collections,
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
  // The page reloads below, so nothing needs to read the project again
  await rm(path.join(DEMO_PROJECT, PROJECT_FILE), { force: true })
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

/**
 * Takes the named shots from the list (all of them without names) in both
 * themes into `out`, writes contact sheets of them, then puts the app back as
 * it was.
 */
export async function takeListedShots(names: string[], out: string) {
  const selected = selectShots(names)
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
}

/**
 * Sets the app up for one listed shot and leaves it there, for capturing native
 * UI by hand. `restoreAfterSetUp` puts the app back.
 */
export async function setUpListedShot(name: string, theme: Theme) {
  const [shot] = selectShots([name])
  // Kept on disk, so a second set-up still goes back to the original state
  if (!(await savedAppState.exists())) {
    await Bun.write(savedAppState, JSON.stringify(await captureAppState()))
  }
  await setPanelLayout(JSON.stringify(SHOT_PANEL_LAYOUT))
  await setUpShot(shot!, theme)
  print(
    `${shot!.name} is set up. Take it on the Mac, then run \`bun run app shots --restore\``
  )
}

/** Puts the app back as it was before `setUpListedShot`. */
export async function restoreAfterSetUp() {
  if (!(await savedAppState.exists())) {
    throw new Error('nothing to restore: no shot is set up')
  }
  await restoreAppState((await savedAppState.json()) as AppSnapshot)
  print('restored the app')
}
