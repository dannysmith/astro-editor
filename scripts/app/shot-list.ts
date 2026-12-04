// The website's screenshots as data, for `bun run app shots`. Each entry says how
// to get the app into the right state, so everything can be retaken after a UI
// change. Every shot is taken in light and dark, from the external copy of the
// `demo` test project (`bun run test-projects external demo`), whose git history
// gives the Git tab something to show, unless the shot names another project.
import { homedir } from 'node:os'
import path from 'node:path'
import type { Scene } from '../../src/lib/agent-bridge/api'
import type {
  CollectionSettings,
  ProjectSettings,
} from '../../src/lib/bindings'
import { COPIES_DIR, EXTERNAL_DIR } from '../lib/test-projects'

/** Where `bun run test-projects external demo` puts demo's copy */
export const DEMO_PROJECT = path.join(EXTERNAL_DIR, 'demo')

/** A project's `.astro-editor.json`: settings committed with the site */
export interface ProjectFile {
  project?: Partial<ProjectSettings>
  collections?: Record<string, Partial<CollectionSettings>>
}

/** A project shots are taken in: where it is, how to make it, and the collection settings it's meant to have */
export interface ShotProject {
  path: string
  make: string
  collections: Record<string, Partial<CollectionSettings>>
}

/** Demo's external copy, which most shots use. Its git history gives the Git tab something to show */
export const DEMO_COPY: ShotProject = {
  path: DEMO_PROJECT,
  make: 'bun run test-projects external demo',
  // As demo's README lists them
  collections: {
    articles: { fileNamePattern: '{YYYY-MM-DD}-{slug}' },
    books: { draftField: 'draftBookReview', publishedDateField: 'dateRead' },
  },
}

/** Starlight's temp copy, for the shots of Starlight's components */
const STARLIGHT_COPY: ShotProject = {
  path: path.join(COPIES_DIR, 'starlight'),
  make: 'bun run test-projects reset starlight',
  collections: {},
}

/** Where the project list shot's other projects are made */
export const LISTED_PROJECTS_DIR = path.join(
  import.meta.dirname,
  '..',
  'docs/tasks-todo/temporary/raw/projects'
)

/** A project to show in the project list beside demo: an empty folder of this name */
export interface ListedProjectSpec {
  name: string
  openedMinutesAgo: number
  /** A file in this repository to use as its favicon. Without one it gets a letter */
  favicon?: string
  /** Its folder isn't made, so it shows as missing */
  missing?: boolean
}

const OTHER_PROJECTS: ListedProjectSpec[] = [
  {
    name: 'portfolio',
    openedMinutesAgo: 42,
    favicon: 'test-projects/dummy/public/favicon.png',
  },
  { name: 'recipe-box', openedMinutesAgo: 5 * 60 },
  {
    name: 'team-handbook',
    openedMinutesAgo: 26 * 60,
    favicon: 'test-projects/unusual-structure/public/favicon.ico',
  },
  { name: 'old-blog', openedMinutesAgo: 58 * 24 * 60, missing: true },
]

export type Theme = 'light' | 'dark'
export const THEMES: Theme[] = ['light', 'dark']

/** A shot's file name: `<name>.screenshot.png`, with `.dark` before `.png` for dark */
export const shotFileName = (name: string, theme: Theme) =>
  `${name}.screenshot${theme === 'dark' ? '.dark' : ''}.png`

export type ShotStep =
  | { run: string }
  | { click: string }
  | { clickSelector: string }
  | { key: string }
  /** Sets the value of the input or textarea with this label, as `click` finds it */
  | { fill: [label: string, value: string] }
  /** A file in the project to record as copied in for the open entry */
  | { added: string }
  | { waitForIssues: true }
  /** Shows the popover of Harper's issue about this text */
  | { issue: string }
  /** Hides the toolbar and status bar, as typing in focus mode does */
  | { hideBars: true }
  /** Picks a file in the project for a component builder image prop */
  | { builderImage: [prop: string, file: string] }
  /** Picks a collection entry for a component builder prop */
  | { builderEntry: [prop: string, collection: string, id: string] }
  /** Scrolls the first element with exactly this text to the top of its pane */
  | { scrollTo: string }
  /** Puts the cursor just after this text in the open file, scrolled to the middle */
  | { cursor: string }
  /** Shows the image preview for this image path in the open file */
  | { hoverImage: string }
  /** Swaps text on the page, for details that shouldn't be in a public image */
  | { replaceText: [from: string, to: string] }
  | { js: string }

export interface Shot {
  /** Names the files in `website/src/assets` (see `shotFileName`) */
  name: string
  /** The window's size in logical pixels, `DEFAULT_SIZE` unless the shot is of an overlay */
  size?: [width: number, height: number]
  /** Shows the editor's cursor, solid, in the shots of the writing view */
  solidCursor?: boolean
  /**
   * Keeps only this part of the window, in logical pixels, mounted on
   * `frameCrop`'s mat. Without `crop` or `cropTo`, a shot is the whole window
   * in a macOS window frame (`frameWindow`)
   */
  crop?: [x: number, y: number, width: number, height: number]
  /**
   * Crops to an element, plus `margin` logical pixels around it (8 by default):
   * the one matching `selector`, or the smallest around `text` that also
   * contains `contains`
   */
  cropTo?: { margin?: number } & (
    | { selector: string }
    | { text: string; contains: string }
  )
  /**
   * Lists only demo and these in the project list, by swapping the dev app's
   * project registry while the shot is taken
   */
  otherProjects?: ListedProjectSpec[]
  /** Where the shot is taken: demo's external copy (`DEMO_COPY`) unless it says otherwise */
  project?: ShotProject
  /** Relative to the project's `src/content` */
  file?: string
  scene?: Partial<Scene>
  /** The Git tab (off unless a shot needs it) */
  gitPanel?: boolean
  /** The component builder adding imports (on, as demo is meant to be used) */
  addComponentImports?: boolean
  /**
   * The project's `.astro-editor.json`, whose settings then replace the ones
   * the project is meant to have. Other shots have none
   */
  projectFile?: ProjectFile
  steps?: ShotStep[]
  /** Undoes what the steps opened or changed in the app, after each capture */
  after?: ShotStep[]
}

/**
 * The window most shots use, the home page's main image's. Shots of an overlay
 * use a smaller window, so the overlay fills most of the frame.
 */
export const DEFAULT_SIZE: [number, number] = [1840, 1005]
/** The app's smallest window, for the command palette and content linker */
const SMALL_SIZE: [number, number] = [1000, 700]
const PREFERENCES_SIZE: [number, number] = [1100, 720]
const PROJECT_SETTINGS_SIZE: [number, number] = [1160, 860]
const BUILDER_WIDTH = 1000

export const DEFAULT_SCENE: Scene = {
  left: true,
  right: true,
  tab: 'frontmatter',
  focus: false,
  typewriter: false,
  highlights: {
    nouns: false,
    verbs: false,
    adjectives: false,
    adverbs: false,
    conjunctions: false,
  },
  checks: { spelling: false, grammar: false, style: false },
  // The demo content is in American English
  dialect: 'american',
}

/** The showcase for the main shots: a cover, a missing required field, imports, a few mistakes */
const SHOWCASE = 'articles/2026-11-25-my-winter-reading-list.mdx'
/** An MDX page in the Starlight project, using Starlight's components and the site's own */
const STARLIGHT_PAGE = 'docs/guides/02-choosing-a-harbour.mdx'
const LISBON = 'articles/travel/weekend-in-lisbon.md'
const COOKBOOKS = 'articles/lifestyle/favorite-cookbooks-2024.mdx'
const SOCIAL = 'articles/lifestyle/deleted-social-media.md'
const DRAFT = 'articles/lifestyle/walking-to-work.md'
const PODCAST = 'notes/habit-formation-podcast.md'
const PASTA = 'notes/one-pot-pasta-recipe.mdx'
const QUOTE = 'notes/atomic-habits-quote.md'
const HABITS = 'books/atomic-habits.mdx'
const UNUSED_IMAGE = 'src/assets/articles/2026-11-23-lisbon-custard-tarts.jpg'
const ALL_CHECKS = { spelling: true, grammar: true, style: true }
const ALL_HIGHLIGHTS = {
  nouns: true,
  verbs: true,
  adjectives: true,
  adverbs: true,
  conjunctions: true,
}
const NO_SIDEBARS = { left: false, right: false }
/** The sentence the focus mode shots highlight */
const FOCUSED_SENTENCE = 'the kind of book you live inside for a week.'
/** The end of the showcase's first paragraph, where the main shots put the cursor */
const FIRST_PARAGRAPH_END = 'slack for the holidays.'

const HIDE_BARS: ShotStep = { hideBars: true }

/** Shows demo's parent folder, and the listed projects', as `~/sites` */
const PRIVATE_PATHS: ShotStep[] = [
  path.dirname(DEMO_PROJECT),
  LISTED_PROJECTS_DIR,
].map(dir => ({
  replaceText: [`~/${path.relative(homedir(), dir)}`, '~/sites'],
}))

/** The left sidebar's width in a default-size shot, at `SHOT_PANEL_LAYOUT`'s 20% */
const LEFT_SIDEBAR_WIDTH = DEFAULT_SIZE[0] / 5

/** Keeps the right-hand part of a default-size shot: the right sidebar and some of the editor */
const rightOfWindow = (width: number, height: number): Shot['crop'] => [
  DEFAULT_SIZE[0] - width,
  0,
  width,
  height,
]

/** The home page cards' crops, in logical pixels: a palette dialog with a margin round it */
const CARD_CROP_SIZE: [number, number] = [560, 432]

/** Keeps the middle of a window of this size, where the palettes open */
const centredIn = (
  [windowWidth, windowHeight]: [number, number],
  [width, height]: [number, number]
): Shot['crop'] => [
  (windowWidth - width) / 2,
  (windowHeight - height) / 2,
  width,
  height,
]

const gitShot = (name: string, extra: Partial<Shot> = {}): Shot => ({
  name,
  file: LISBON,
  gitPanel: true,
  scene: { left: false, tab: 'git' },
  ...extra,
  steps: [{ added: UNUSED_IMAGE }, ...(extra.steps ?? [])],
})

const checksShot = (name: string): Shot => ({
  name,
  file: DRAFT,
  scene: { left: false, tab: 'copyedit', checks: ALL_CHECKS },
  steps: [{ waitForIssues: true }],
})

// Crops the frontmatter panel to one object's group of fields
const nestedFieldShot = (
  name: string,
  file: string,
  cropTo: { text: string; contains: string }
): Shot => ({
  name,
  file,
  scene: { left: false },
  steps: [{ scrollTo: cropTo.text }],
  cropTo,
})

// Clicking a control scrolls it into view, which can leave a dialog scrolled
const SCROLL_DIALOG_TO_TOP: ShotStep = {
  js: `document.querySelectorAll('[role="dialog"] *').forEach(el => { el.scrollTop = 0 })`,
}

// Opens BookCard in the builder and fills its form in for Atomic Habits
const FILL_BOOK_CARD: ShotStep[] = [
  { fill: ['Search components...', 'BookCard'] },
  { key: 'enter' },
  { fill: ['Title (required)', 'Atomic Habits'] },
  { fill: ['Author (required)', 'James Clear'] },
  // The cover picker opens a native file dialog, so these set what picking would
  { builderImage: ['cover', '../../../assets/books/atomic-habits.jpg'] },
  { builderEntry: ['review', 'books', 'atomic-habits'] },
  { fill: ['Rating', '5'] },
  { click: 'Favourite (required)' },
]

const builderShot = (name: string, extra: Partial<Shot> = {}): Shot => ({
  name,
  size: [BUILDER_WIDTH, 700],
  file: COOKBOOKS,
  scene: NO_SIDEBARS,
  ...extra,
  steps: [
    // Clicking would scroll the editor; the builder only needs it focused
    {
      js: `document.querySelector('.cm-content').focus({ preventScroll: true })`,
    },
    { key: 'mod+/' },
    ...(extra.steps ?? []),
  ],
  after: [{ key: 'escape' }, { key: 'escape' }],
})

const projectSettingsShot = (name: string, steps: ShotStep[]): Shot => ({
  name,
  size: PROJECT_SETTINGS_SIZE,
  steps: [{ run: 'project-settings' }, ...steps],
})

// A small `.astro-editor.json` for demo: only things AE can't read
const DEMO_PROJECT_FILE: ProjectFile = {
  project: { useAbsoluteAssetPaths: true },
  collections: {
    articles: {
      fileNamePattern: '{YYYY-MM-DD}-{slug}',
      defaultSort: { mode: 'title', direction: 'asc' },
    },
    books: { draftField: 'draftBookReview' },
  },
}

const preferencesShot = (name: string, steps: ShotStep[]): Shot => ({
  name,
  size: PREFERENCES_SIZE,
  file: HABITS,
  scene: NO_SIDEBARS,
  steps: [{ run: 'open-preferences' }, ...steps],
  after: [{ key: 'escape' }],
})

// Tints, outlines and names the window's four areas, for the introduction page.
// Colours are Flexoki's, which suit the website in either theme.
const LABEL_PANES = `
  const top = document.getElementById('main-editor').getBoundingClientRect().top
  const rectOf = id => document.getElementById(id).getBoundingClientRect()
  const panes = [
    ['Unified Toolbar', 'light-dark(#66800b, #879a39)', { left: 0, top: 0, width: innerWidth, height: top }, 4],
    ['Left Sidebar', 'light-dark(#bc5215, #da702c)', rectOf('left-sidebar'), 10],
    ['Main Editor', 'light-dark(#205ea6, #4385be)', rectOf('main-editor'), 10],
    ['Right Sidebar', 'light-dark(#5e409d, #8b7ec8)', rectOf('right-sidebar'), 10],
  ]
  const layer = document.createElement('div')
  layer.id = 'shot-pane-labels'
  layer.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none'
  for (const [name, colour, r, inset] of panes) {
    const box = document.createElement('div')
    box.style.cssText = 'position:absolute;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border-radius:10px;border:2px solid ' + colour + ';background:color-mix(in srgb, ' + colour + ' 12%, transparent);left:' + (r.left + inset) + 'px;top:' + (r.top + inset) + 'px;width:' + (r.width - inset * 2) + 'px;height:' + (r.height - inset * 2) + 'px'
    const label = document.createElement('span')
    label.textContent = name
    const size = r.height < 80 ? 'font-size:15px;padding:4px 14px' : 'font-size:24px;padding:10px 24px;box-shadow:0 8px 24px rgb(0 0 0 / 0.25)'
    label.style.cssText = 'font-family:system-ui;font-weight:600;line-height:1.3;border-radius:999px;color:light-dark(#fffcf0, #100f0f);background:' + colour + ';' + size
    box.append(label)
    layer.append(box)
  }
  document.body.append(layer)`

export const SHOTS: Shot[] = [
  // The showcase article: the home page's main image and the editor's modes
  {
    name: 'main-demo-image',
    solidCursor: true,
    file: SHOWCASE,
    steps: [{ cursor: FIRST_PARAGRAPH_END }],
  },
  // The main image with Copyedit's marks showing too, for the README header
  {
    name: 'main-demo-image-alternate',
    solidCursor: true,
    file: SHOWCASE,
    scene: {
      checks: ALL_CHECKS,
      highlights: { ...DEFAULT_SCENE.highlights, conjunctions: true },
    },
    steps: [{ waitForIssues: true }, { cursor: FIRST_PARAGRAPH_END }],
  },
  {
    name: 'main-demo-image-distractionless',
    solidCursor: true,
    file: SHOWCASE,
    scene: { ...NO_SIDEBARS, focus: true },
    steps: [{ cursor: FOCUSED_SENTENCE }, HIDE_BARS],
  },
  {
    name: 'focus-mode',
    solidCursor: true,
    file: SHOWCASE,
    scene: { focus: true },
    steps: [{ cursor: FOCUSED_SENTENCE }, HIDE_BARS],
  },
  {
    name: 'typewriter-mode',
    solidCursor: true,
    file: SHOWCASE,
    scene: { ...NO_SIDEBARS, focus: true, typewriter: true },
    steps: [{ cursor: 'the longest thing on the list.' }],
  },
  {
    name: 'copyedit-highlights',
    file: SHOWCASE,
    scene: { ...NO_SIDEBARS, highlights: ALL_HIGHLIGHTS },
  },
  {
    name: 'frontmatter-sidebar-overview',
    file: PASTA,
    scene: { left: false },
  },
  {
    name: 'ae-intro',
    file: PASTA,
    scene: {
      left: false,
      highlights: { ...DEFAULT_SCENE.highlights, nouns: true },
    },
  },
  {
    name: 'pane-overview',
    file: LISBON,
    steps: [{ js: LABEL_PANES }],
    after: [{ js: `document.getElementById('shot-pane-labels').remove()` }],
  },
  // The editor alone, for the editor overview
  {
    name: 'editor-full',
    solidCursor: true,
    file: SOCIAL,
    scene: NO_SIDEBARS,
    steps: [{ cursor: 'what happened next.' }],
    cropTo: { selector: '#main-editor', margin: 0 },
  },
  {
    name: 'editor-narrow',
    size: [1000, 800],
    solidCursor: true,
    file: SOCIAL,
    steps: [{ cursor: 'what happened next.' }],
    cropTo: { selector: '#main-editor', margin: 0 },
  },
  {
    name: 'clean-editor-view',
    solidCursor: true,
    file: SOCIAL,
    scene: { ...NO_SIDEBARS, focus: true },
    steps: [{ cursor: 'what happened next.' }, HIDE_BARS],
  },
  {
    name: 'image-preview-demo',
    file: COOKBOOKS,
    scene: { left: false },
    steps: [{ cursor: 'cookbooks.jpg' }, { hoverImage: 'cookbooks.jpg' }],
    after: [
      {
        js: `document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }))`,
      },
    ],
  },
  {
    name: 'content-linker',
    size: SMALL_SIZE,
    file: LISBON,
    scene: NO_SIDEBARS,
    steps: [
      { run: 'content-linker' },
      { fill: ['Search content...', 'morning'] },
    ],
    after: [{ key: 'escape' }],
  },
  // Opening an entry shows the top of its collection, articles. Closing it
  // leaves that showing, and going back shows the list of collections.
  {
    name: 'file-manager-1',
    file: LISBON,
    scene: { right: false },
    steps: [{ run: 'close-file' }, { click: 'Back' }],
  },
  {
    name: 'file-manager-2',
    file: LISBON,
    scene: { right: false },
    steps: [{ run: 'close-file' }],
  },
  {
    name: 'file-manager-3',
    file: PODCAST,
    scene: { right: false },
  },
  {
    name: 'file-manager-drafts-filter',
    file: PODCAST,
    scene: { right: false },
    steps: [{ click: 'Show Drafts Only' }],
  },
  {
    name: 'file-manager-filter',
    crop: [0, 44, LEFT_SIDEBAR_WIDTH, 380],
    file: PODCAST,
    scene: { right: false },
    steps: [{ click: 'Show Filters' }, { fill: ['Search files...', 'rec'] }],
  },
  {
    name: 'file-manager-sort',
    crop: [0, 44, LEFT_SIDEBAR_WIDTH, 520],
    file: PODCAST,
    scene: { right: false },
    steps: [{ click: 'Show Filters' }, { clickSelector: '[role="combobox"]' }],
    after: [{ key: 'escape' }],
  },
  {
    name: 'command-palette',
    size: SMALL_SIZE,
    file: LISBON,
    scene: NO_SIDEBARS,
    steps: [{ key: 'mod+p' }],
    after: [{ key: 'escape' }],
  },
  {
    name: 'project-list',
    size: SMALL_SIZE,
    file: LISBON,
    scene: NO_SIDEBARS,
    otherProjects: OTHER_PROJECTS,
    steps: [{ run: 'open-project' }, ...PRIVATE_PATHS],
    after: [{ key: 'escape' }],
  },
  preferencesShot('prefs-general', []),
  preferencesShot('prefs-copyedit', [{ click: 'Copyedit' }]),
  projectSettingsShot('project-settings-project', []),
  // demo's settings make the name pattern show as "Set by you"
  projectSettingsShot('project-settings-collection', [
    { click: 'articles' },
    { click: 'Date and title' },
    SCROLL_DIALOG_TO_TOP,
  ]),
  projectSettingsShot('project-settings-frontmatter', [
    { click: 'books' },
    { scrollTo: 'Description' },
  ]),
  {
    ...projectSettingsShot('project-settings-file-note', []),
    projectFile: DEMO_PROJECT_FILE,
  },
  {
    ...projectSettingsShot('project-settings-file-values', [
      { click: 'articles' },
      SCROLL_DIALOG_TO_TOP,
    ]),
    projectFile: DEMO_PROJECT_FILE,
  },
  {
    ...projectSettingsShot('project-settings-git', [
      { scrollTo: 'Git' },
      ...PRIVATE_PATHS,
    ]),
    gitPanel: true,
  },
  // For the OG image (website/scripts/compose-images.mjs): a smaller window, so
  // its text reads in a link preview. Dark text is set looser in the app, so
  // the dark one is set as tight as the light: their lines then wrap alike, and
  // a design can cut from one to the other.
  {
    name: 'og-window',
    size: [1320, 860],
    solidCursor: true,
    file: SHOWCASE,
    steps: [
      {
        js: `document.documentElement.style.setProperty('--editor-letter-spacing', '0')`,
      },
      { cursor: FIRST_PARAGRAPH_END },
    ],
    after: [
      {
        js: `document.documentElement.style.removeProperty('--editor-letter-spacing')`,
      },
    ],
  },
  // The panel before any checks are turned on
  {
    name: 'copyedit-panel',
    file: SHOWCASE,
    scene: {
      left: false,
      tab: 'copyedit',
      highlights: { ...DEFAULT_SCENE.highlights, nouns: true, verbs: true },
    },
  },
  checksShot('copyedit-checks'),
  // A small window without sidebars, so the popover isn't lost in the shot
  {
    ...checksShot('copyedit-issue-popover'),
    size: SMALL_SIZE,
    scene: { ...NO_SIDEBARS, checks: ALL_CHECKS },
    steps: [{ waitForIssues: true }, { issue: 'fourty' }],
  },
  nestedFieldShot('nested-field-example', PODCAST, {
    text: 'Metadata',
    contains: 'Deadline',
  }),
  nestedFieldShot('nested-image-field', QUOTE, {
    text: 'Cover Image',
    contains: 'Alt',
  }),
  builderShot('mdx-builder-1', { addComponentImports: false }),
  builderShot('mdx-builder-fields', {
    size: [BUILDER_WIDTH, 1064],
    steps: [{ fill: ['Search components...', 'BookCard'] }, { key: 'enter' }],
  }),
  builderShot('mdx-builder-imports', {
    size: [BUILDER_WIDTH, 1250],
    steps: [...FILL_BOOK_CARD, { click: 'Add imports' }],
  }),
  // In a Starlight site, the builder lists Starlight's own components too
  builderShot('mdx-builder-starlight', {
    project: STARLIGHT_COPY,
    file: STARLIGHT_PAGE,
    addComponentImports: false,
  }),
  // Starlight's icon props list each icon beside its name
  {
    ...builderShot('mdx-builder-starlight-icons', {
      project: STARLIGHT_COPY,
      file: STARLIGHT_PAGE,
      size: [BUILDER_WIDTH, 900],
      // Searching 'Card' puts HarbourCard first, so Card is one down
      steps: [
        { fill: ['Search components...', 'Card'] },
        { key: 'down' },
        { key: 'enter' },
        { fill: ['Title (required)', 'Standard ports'] },
        { click: 'Icon' },
      ],
    }),
    after: [{ key: 'escape' }, { key: 'escape' }, { key: 'escape' }],
  },
  // The home page's feature sections show these at about 640px wide, so
  // they're cropped to the right sidebar and some of the editor beside it
  // From the top of the panel to the cover's preview: text boxes, a switch, a
  // date picker and an image field
  {
    name: 'home-frontmatter',
    crop: rightOfWindow(870, 882),
    file: SHOWCASE,
    scene: { left: false },
  },
  {
    ...checksShot('home-copyedit'),
    crop: rightOfWindow(870, 760),
  },
  gitShot('home-git', { crop: rightOfWindow(870, 560) }),
  builderShot('home-mdx-builder', {
    size: [BUILDER_WIDTH, 1300],
    cropTo: { text: '<BookCard>', contains: 'Insert', margin: 40 },
    steps: [...FILL_BOOK_CARD, SCROLL_DIALOG_TO_TOP],
  }),
  // The home page's three cards, side by side, so all three are cut to one
  // size: around the palettes, and the drafts list beside the editor's margin
  {
    name: 'home-drafts',
    crop: [0, 41, ...CARD_CROP_SIZE],
    file: PODCAST,
    scene: { right: false },
    steps: [{ click: 'Show Drafts Only' }],
  },
  {
    name: 'home-content-finder',
    size: SMALL_SIZE,
    crop: centredIn(SMALL_SIZE, CARD_CROP_SIZE),
    file: LISBON,
    scene: NO_SIDEBARS,
    steps: [
      { run: 'content-linker' },
      { fill: ['Search content...', 'morning'] },
    ],
    after: [{ key: 'escape' }],
  },
  {
    name: 'home-command-palette',
    size: SMALL_SIZE,
    crop: centredIn(SMALL_SIZE, CARD_CROP_SIZE),
    file: LISBON,
    scene: NO_SIDEBARS,
    steps: [{ key: 'mod+p' }],
    after: [{ key: 'escape' }],
  },
  gitShot('git-tab'),
  gitShot('git-commit-card', {
    steps: [{ click: 'Stage 3 files' }],
    after: [{ click: 'Cancel' }],
  }),
  gitShot('git-repository-strip', {
    cropTo: { text: 'origin/main', contains: 'Push' },
  }),
  gitShot('git-files', {
    cropTo: { text: 'Files it uses', contains: 'No longer used in the entry' },
  }),
]

// The panel widths shots are taken at: the app's defaults, as a new user sees
export const SHOT_PANEL_LAYOUT = {
  'left-sidebar': 20,
  'main-editor': 55,
  'right-sidebar': 25,
}

/** Picks shots by name, or all of them. Unknown names are an error. */
export function selectShots(names: string[]): Shot[] {
  if (!names.length) return SHOTS
  return names.map(name => {
    const shot = SHOTS.find(s => s.name === name)
    if (!shot) {
      throw new Error(
        `no shot called "${name}". Shots: ${SHOTS.map(s => s.name).join(', ')}`
      )
    }
    return shot
  })
}
