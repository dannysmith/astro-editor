// The website's screenshots as data, for `bun run app shots`. Each entry says how
// to get the app into the right state, so everything can be retaken after a UI
// change. Every shot is taken in light and dark, from the external copy of the
// `demo` test project (`bun run test-projects external demo`), whose git history
// gives the Git tab something to show.
import { homedir } from 'node:os'
import path from 'node:path'
import { PNG } from 'pngjs'
import type { Scene } from '../src/lib/agent-bridge/api'
import type { CollectionSettings } from '../src/lib/bindings'

/** Where `bun run test-projects external demo` puts demo's copy, next to this checkout */
export const DEMO_PROJECT = path.join(
  import.meta.dirname,
  '..',
  '..',
  'temp-external-test-projects-for-astro-editor',
  'demo'
)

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
  path: path.join(import.meta.dirname, '..', 'temp-test-projects', 'starlight'),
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
  /** Adds the macOS window's rounded corners and shadow */
  frame: boolean
  /** Shows the editor's cursor, solid, in the shots of the writing view */
  solidCursor?: boolean
  /**
   * Keeps only this part of the window, in logical pixels, mounted on
   * `frameCrop`'s mat instead of in a window frame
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
  steps?: ShotStep[]
  /** Undoes anything the steps changed in the demo repo */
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
  frame: true,
  file: LISBON,
  gitPanel: true,
  scene: { left: false, tab: 'git' },
  ...extra,
  steps: [{ added: UNUSED_IMAGE }, ...(extra.steps ?? [])],
})

const checksShot = (name: string): Shot => ({
  name,
  frame: true,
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
  frame: false,
  file,
  scene: { left: false },
  steps: [{ scrollTo: cropTo.text }],
  cropTo,
})

/** Scrolls everything inside the elements matching `selector` back to the top */
const scrollToTop = (selector: string): ShotStep => ({
  js: `document.querySelectorAll('${selector} *').forEach(el => { el.scrollTop = 0 })`,
})

// Clicking a control scrolls it into view, which can leave a dialog scrolled
const SCROLL_DIALOG_TO_TOP = scrollToTop('[role="dialog"]')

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
  frame: true,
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
  frame: true,
  steps: [{ run: 'project-settings' }, ...steps],
})

const preferencesShot = (name: string, steps: ShotStep[]): Shot => ({
  name,
  size: PREFERENCES_SIZE,
  frame: true,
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
    frame: true,
    solidCursor: true,
    file: SHOWCASE,
    steps: [{ cursor: FIRST_PARAGRAPH_END }],
  },
  // The main image with Copyedit's marks showing too, for the README header
  {
    name: 'main-demo-image-alternate',
    frame: true,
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
    frame: true,
    solidCursor: true,
    file: SHOWCASE,
    scene: { ...NO_SIDEBARS, focus: true },
    steps: [{ cursor: FOCUSED_SENTENCE }, HIDE_BARS],
  },
  {
    name: 'focus-mode',
    frame: true,
    solidCursor: true,
    file: SHOWCASE,
    scene: { focus: true },
    steps: [{ cursor: FOCUSED_SENTENCE }, HIDE_BARS],
  },
  {
    name: 'typewriter-mode',
    frame: true,
    solidCursor: true,
    file: SHOWCASE,
    scene: { ...NO_SIDEBARS, focus: true, typewriter: true },
    steps: [{ cursor: 'the longest thing on the list.' }],
  },
  {
    name: 'copyedit-highlights',
    frame: true,
    file: SHOWCASE,
    scene: { ...NO_SIDEBARS, highlights: ALL_HIGHLIGHTS },
  },
  {
    name: 'frontmatter-sidebar-overview',
    frame: true,
    file: PASTA,
    scene: { left: false },
  },
  {
    name: 'ai-intro-screenshot',
    frame: true,
    file: PASTA,
    scene: {
      left: false,
      highlights: { ...DEFAULT_SCENE.highlights, nouns: true },
    },
  },
  {
    name: 'pane-overview',
    frame: true,
    file: LISBON,
    steps: [{ js: LABEL_PANES }],
    after: [{ js: `document.getElementById('shot-pane-labels').remove()` }],
  },
  // The editor alone, for the editor overview
  {
    name: 'editor-full',
    frame: false,
    solidCursor: true,
    file: SOCIAL,
    scene: NO_SIDEBARS,
    steps: [{ cursor: 'what happened next.' }],
    cropTo: { selector: '#main-editor', margin: 0 },
  },
  {
    name: 'editor-narrow',
    size: [1000, 800],
    frame: false,
    solidCursor: true,
    file: SOCIAL,
    steps: [{ cursor: 'what happened next.' }],
    cropTo: { selector: '#main-editor', margin: 0 },
  },
  {
    name: 'clean-editor-view',
    frame: true,
    solidCursor: true,
    file: SOCIAL,
    scene: { ...NO_SIDEBARS, focus: true },
    steps: [{ cursor: 'what happened next.' }, HIDE_BARS],
  },
  {
    name: 'image-preview-demo',
    frame: true,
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
    frame: true,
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
    frame: true,
    file: LISBON,
    scene: { right: false },
    steps: [{ run: 'close-file' }, { click: 'Back' }],
  },
  {
    name: 'file-manager-2',
    frame: true,
    file: LISBON,
    scene: { right: false },
    steps: [{ run: 'close-file' }],
  },
  {
    name: 'file-manager-3',
    frame: true,
    file: PODCAST,
    scene: { right: false },
  },
  {
    name: 'file-manager-drafts-filter',
    frame: true,
    file: PODCAST,
    scene: { right: false },
    steps: [{ click: 'Show Drafts Only' }],
  },
  {
    name: 'file-manager-filter',
    frame: false,
    crop: [0, 44, LEFT_SIDEBAR_WIDTH, 380],
    file: PODCAST,
    scene: { right: false },
    steps: [{ click: 'Show Filters' }, { fill: ['Search files...', 'rec'] }],
  },
  {
    name: 'file-manager-sort',
    frame: false,
    crop: [0, 44, LEFT_SIDEBAR_WIDTH, 520],
    file: PODCAST,
    scene: { right: false },
    steps: [{ click: 'Show Filters' }, { clickSelector: '[role="combobox"]' }],
    after: [{ key: 'escape' }],
  },
  {
    name: 'command-palette',
    size: SMALL_SIZE,
    frame: true,
    file: LISBON,
    scene: NO_SIDEBARS,
    steps: [{ key: 'mod+p' }],
    after: [{ key: 'escape' }],
  },
  {
    name: 'project-list',
    size: SMALL_SIZE,
    frame: true,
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
    frame: true,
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
    frame: true,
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
    frame: false,
    crop: rightOfWindow(870, 882),
    file: SHOWCASE,
    scene: { left: false },
    // The panel keeps its scroll position from earlier shots
    steps: [scrollToTop('#right-sidebar')],
  },
  {
    ...checksShot('home-copyedit'),
    frame: false,
    crop: rightOfWindow(870, 760),
  },
  gitShot('home-git', {
    frame: false,
    crop: rightOfWindow(870, 560),
  }),
  builderShot('home-mdx-builder', {
    size: [BUILDER_WIDTH, 1300],
    frame: false,
    cropTo: { text: '<BookCard>', contains: 'Insert', margin: 40 },
    steps: [...FILL_BOOK_CARD, SCROLL_DIALOG_TO_TOP],
  }),
  // The home page's three cards, side by side, so all three are cut to one
  // size: around the palettes, and the drafts list beside the editor's margin
  {
    name: 'home-drafts',
    frame: false,
    crop: [0, 41, ...CARD_CROP_SIZE],
    file: PODCAST,
    scene: { right: false },
    steps: [{ click: 'Show Drafts Only' }],
  },
  {
    name: 'home-content-finder',
    size: SMALL_SIZE,
    frame: false,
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
    frame: false,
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
    frame: false,
    cropTo: { text: 'origin/main', contains: 'Push' },
  }),
  gitShot('git-files', {
    frame: false,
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

// The native macOS window frame at 2x, measured from real window captures. The
// soft shadow is a rounded rectangle inset 8px and moved 8px down; `SOFT_SHADOW`
// is its alpha at each pixel outside that rectangle, and `CONTACT_SHADOW` the
// darker line right against the window.
const MARGIN = { left: 46, right: 46, top: 38, bottom: 54 }
const CORNER_RADIUS = 20
const SOFT_SHADOW = [
  44, 42, 40, 39, 38, 36, 34, 33, 31, 29, 28, 26, 25, 23, 22, 20, 19, 17, 16,
  15, 14, 12, 11, 10, 9, 8, 8, 7, 6, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 1, 1, 1, 1,
  1, 1, 1,
]
const CONTACT_SHADOW = [71, 29, 6]

/** Signed distance from a point to a rounded rectangle: negative inside. */
function roundedRectDistance(
  x: number,
  y: number,
  rect: { left: number; top: number; right: number; bottom: number },
  radius: number
) {
  const dx =
    Math.abs(x - (rect.left + rect.right) / 2) -
    (rect.right - rect.left) / 2 +
    radius
  const dy =
    Math.abs(y - (rect.top + rect.bottom) / 2) -
    (rect.bottom - rect.top) / 2 +
    radius
  return (
    Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) +
    Math.min(Math.max(dx, dy), 0) -
    radius
  )
}

// The mat a cropped shot sits on, measured at 2x. Window shots have a shadow,
// so the mat sets the two apart. Its colours are translucent, to suit whatever
// background the page has: a darkening in light, a lightening in dark.
const MAT_WIDTH = 28
const MAT_RADIUS = 36
const CROP_RADIUS = 16
const LINE_WIDTH = 2
const MAT: Record<Theme, { grey: number; fill: number; line: number }> = {
  light: { grey: 16, fill: 0.055, line: 0.1 },
  dark: { grey: 255, fill: 0.09, line: 0.17 },
}

/** How much of the pixel at a signed distance from a shape's edge is inside it */
const coverageAt = (distance: number) =>
  Math.min(Math.max(0.5 - distance, 0), 1)

/**
 * Mounts a cropped shot on a rounded, translucent mat for its theme, with a
 * hairline round the mat and the shot. Returns a PNG with transparent corners.
 */
export function frameCrop(crop: Buffer, theme: Theme): Buffer {
  const source = PNG.sync.read(crop)
  const width = source.width + MAT_WIDTH * 2
  const height = source.height + MAT_WIDTH * 2
  const out = new PNG({ width, height })
  const mat = { left: 0, top: 0, right: width, bottom: height }
  const shot = {
    left: MAT_WIDTH,
    top: MAT_WIDTH,
    right: width - MAT_WIDTH,
    bottom: height - MAT_WIDTH,
  }
  const { grey, fill, line } = MAT[theme]

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const toMat = roundedRectDistance(x + 0.5, y + 0.5, mat, MAT_RADIUS)
      const toShot = roundedRectDistance(x + 0.5, y + 0.5, shot, CROP_RADIUS)
      const inShot = coverageAt(toShot)
      // Along the mat's inner edge, and just outside the shot
      const onLine =
        coverageAt(-toMat - LINE_WIDTH) +
        (coverageAt(toShot - LINE_WIDTH) - inShot)
      const lineAlpha = line * Math.min(onLine, 1)
      const matAlpha = (lineAlpha + fill * (1 - lineAlpha)) * coverageAt(toMat)

      const from = ((y - MAT_WIDTH) * source.width + (x - MAT_WIDTH)) * 4
      const shotAlpha = inShot && (source.data[from + 3]! / 255) * inShot
      const alpha = shotAlpha + matAlpha * (1 - shotAlpha)
      if (!alpha) continue

      const to = (y * width + x) * 4
      for (let channel = 0; channel < 3; channel++) {
        const shotColour = shotAlpha ? source.data[from + channel]! : 0
        out.data[to + channel] = Math.round(
          (shotColour * shotAlpha + grey * matAlpha * (1 - shotAlpha)) / alpha
        )
      }
      out.data[to + 3] = Math.round(alpha * 255)
    }
  }
  return PNG.sync.write(out)
}

/** Cuts a logical-pixel rectangle out of a 2x snapshot. */
export function cropSnapshot(
  snapshot: Buffer,
  [x, y, width, height]: NonNullable<Shot['crop']>
): Buffer {
  const source = PNG.sync.read(snapshot)
  const out = new PNG({ width: width * 2, height: height * 2 })
  PNG.bitblt(source, out, x * 2, y * 2, width * 2, height * 2, 0, 0)
  return PNG.sync.write(out)
}

/**
 * Gives a window snapshot the rounded corners and shadow of a native capture,
 * since the webview snapshot has neither. Returns a PNG with transparent margins.
 */
export function frameWindow(snapshot: Buffer): Buffer {
  const source = PNG.sync.read(snapshot)
  const width = source.width + MARGIN.left + MARGIN.right
  const height = source.height + MARGIN.top + MARGIN.bottom
  const out = new PNG({ width, height })
  const window = {
    left: MARGIN.left,
    top: MARGIN.top,
    right: MARGIN.left + source.width,
    bottom: MARGIN.top + source.height,
  }
  const shadowRect = {
    left: window.left + 8,
    top: window.top + 16,
    right: window.right - 8,
    bottom: window.bottom,
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const toWindow = roundedRectDistance(
        x + 0.5,
        y + 0.5,
        window,
        CORNER_RADIUS
      )
      const toShadow = roundedRectDistance(
        x + 0.5,
        y + 0.5,
        shadowRect,
        CORNER_RADIUS - 8
      )
      const coverage = Math.min(Math.max(0.5 - toWindow, 0), 1)
      const soft = (SOFT_SHADOW[Math.max(0, Math.floor(toShadow))] ?? 0) / 255
      const contact =
        toWindow > 0 ? (CONTACT_SHADOW[Math.floor(toWindow)] ?? 0) / 255 : 0
      const shadow = 1 - (1 - soft) * (1 - contact)
      const alpha = coverage + shadow * (1 - coverage)

      const to = (y * width + x) * 4
      if (coverage > 0) {
        const from = ((y - MARGIN.top) * source.width + (x - MARGIN.left)) * 4
        // The shadow under an edge pixel is black, so only the window adds colour
        for (let channel = 0; channel < 3; channel++) {
          out.data[to + channel] = Math.round(
            (source.data[from + channel]! * coverage) / alpha
          )
        }
      }
      out.data[to + 3] = Math.round(alpha * 255)
    }
  }
  return PNG.sync.write(out)
}

// A 5×7 bitmap font for the contact sheet's labels: each character's seven
// rows, top to bottom, five bits each. Letters are capitals only.
const FONT: Record<string, number[]> = {
  A: [14, 17, 17, 17, 31, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [28, 18, 17, 17, 17, 18, 28],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 17, 25, 21, 19, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 21, 10],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 17, 10, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 2, 4, 8, 31],
  '3': [31, 2, 4, 2, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
}
const LABEL_SCALE = 4
const LABEL_HEIGHT = 7 * LABEL_SCALE
const SHEET_BACKGROUND = [212, 212, 212] as const
const SHEET_PADDING = 40
const SHEET_GAP = 24

/** Writes `text` in dark grey with its top-left corner at (x, y). */
function drawLabel(png: PNG, text: string, x: number, y: number) {
  let left = x
  for (const char of text.toUpperCase()) {
    const rows = FONT[char]
    if (rows) {
      rows.forEach((bits, row) => {
        for (let col = 0; col < 5; col++) {
          if (!(bits & (16 >> col))) continue
          for (let dy = 0; dy < LABEL_SCALE; dy++) {
            for (let dx = 0; dx < LABEL_SCALE; dx++) {
              const px = left + col * LABEL_SCALE + dx
              const py = y + row * LABEL_SCALE + dy
              const i = (py * png.width + px) * 4
              png.data[i] = png.data[i + 1] = png.data[i + 2] = 40
            }
          }
        }
      })
    }
    left += 6 * LABEL_SCALE
  }
}

/**
 * Shrinks an image by a whole number, averaging each square of pixels, and
 * lays it on the sheet's background so transparent edges (a frame's shadow)
 * come out as they'd look on a page.
 */
export function shrinkOntoSheet(source: PNG, factor: number): PNG {
  const width = Math.floor(source.width / factor)
  const height = Math.floor(source.height / factor)
  const out = new PNG({ width, height })
  const area = factor * factor
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let dy = 0; dy < factor; dy++) {
        let i = ((y * factor + dy) * source.width + x * factor) * 4
        for (let dx = 0; dx < factor; dx++, i += 4) {
          const alpha = source.data[i + 3]! / 255
          r += source.data[i]! * alpha
          g += source.data[i + 1]! * alpha
          b += source.data[i + 2]! * alpha
          a += alpha
        }
      }
      const cover = a / area
      const o = (y * width + x) * 4
      out.data[o] = Math.round(r / area + SHEET_BACKGROUND[0] * (1 - cover))
      out.data[o + 1] = Math.round(g / area + SHEET_BACKGROUND[1] * (1 - cover))
      out.data[o + 2] = Math.round(b / area + SHEET_BACKGROUND[2] * (1 - cover))
      out.data[o + 3] = 255
    }
  }
  return out
}

export interface ContactSheetRow {
  label: string
  /** PNGs, laid side by side */
  images: Buffer[]
}

/**
 * Lays shots out for checking a run at a glance: a row for each shot, its name
 * above its images (light, then dark), each shrunk by `factor`. Starts another
 * sheet rather than let one grow past `maxHeight`, which image viewers struggle
 * with. Returns the sheets as PNGs.
 */
export function contactSheets(
  rows: ContactSheetRow[],
  { factor = 3, maxHeight = 16000 } = {}
): Buffer[] {
  const laidOut = rows.map(row => ({
    label: row.label,
    images: row.images.map(image =>
      shrinkOntoSheet(PNG.sync.read(image), factor)
    ),
  }))
  const rowHeight = (row: (typeof laidOut)[number]) =>
    LABEL_HEIGHT + 12 + Math.max(...row.images.map(image => image.height))
  const rowWidth = (row: (typeof laidOut)[number]) =>
    row.images.reduce((sum, image) => sum + image.width, 0) +
    SHEET_GAP * (row.images.length - 1)

  // Group rows into sheets, each as tall as its rows allow
  const sheets: (typeof laidOut)[] = [[]]
  let height = SHEET_PADDING
  for (const row of laidOut) {
    const extra = rowHeight(row) + SHEET_GAP
    if (sheets.at(-1)!.length && height + extra > maxHeight) {
      sheets.push([])
      height = SHEET_PADDING
    }
    sheets.at(-1)!.push(row)
    height += extra
  }

  return sheets.map(sheetRows => {
    const width = Math.max(...sheetRows.map(rowWidth)) + SHEET_PADDING * 2
    const height =
      sheetRows.reduce((sum, row) => sum + rowHeight(row) + SHEET_GAP, 0) +
      SHEET_PADDING * 2 -
      SHEET_GAP
    const sheet = new PNG({ width, height })
    for (let i = 0; i < sheet.data.length; i += 4) {
      sheet.data[i] = SHEET_BACKGROUND[0]
      sheet.data[i + 1] = SHEET_BACKGROUND[1]
      sheet.data[i + 2] = SHEET_BACKGROUND[2]
      sheet.data[i + 3] = 255
    }
    let y = SHEET_PADDING
    for (const row of sheetRows) {
      drawLabel(sheet, row.label, SHEET_PADDING, y)
      let x = SHEET_PADDING
      for (const image of row.images) {
        PNG.bitblt(
          image,
          sheet,
          0,
          0,
          image.width,
          image.height,
          x,
          y + LABEL_HEIGHT + 12
        )
        x += image.width + SHEET_GAP
      }
      y += rowHeight(row) + SHEET_GAP
    }
    return PNG.sync.write(sheet)
  })
}
