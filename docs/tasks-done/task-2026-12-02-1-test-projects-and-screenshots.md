# Test projects and screenshots

Rebuilding the Astro sites we use to try Astro Editor by hand (used by both Danny and Claude Code when driving the app), and the screenshots the website takes from them. The automated tests, the scripts and the docs each have their own task (2, 3 and 4).

**How we work:** most of this needs Danny's input. For each phase, discuss the options, settle the approach and write it into this doc **before** doing the work. Commit only when Danny asks. Run `bun run check:all` at the end of each phase. The work is on the `dev-tooling-review` branch, which may be merged locally rather than through a PR.

## Where we started

For context on why things are the way they are:

- `test/` held six Astro sites and four sets of fixtures for the Rust tests, side by side. The main site, `dummy-astro-project`, mixed realistic content with files named after what they tested. `demo-project` (the website's screenshots) had realistic content but no layout or CSS. `personal-site` covered project settings, `loaders` the loader shapes AE can't read, `unusual-structure` collections in odd places, and `starlight-minimal` was the untouched Starlight template.
- Only some sites had temp copies, through two commands (`reset:testdata` made `temp-dummy-astro-project/` at the root, `reset:testprojects` filled `temp-test-projects/`), and two Rust tests read the sites directly.
- `scripts/make-git-test-repos.sh` built seven git repos in `~/dev/temp-git-repos-for-ae-testing/`, one of which (`demo-project`) the website's screenshots used.
- `scripts/app-shots.ts` takes the website's screenshots from that repo, mostly in light mode only, at a mix of window sizes. About a dozen of the website's screenshots were taken by hand.

## Where we're going

```
test-projects/
  dummy/                      Danny's regression testing and general use/playing. May also be used by agents when working or testing.
  demo/                       For use when demoing in live demps, videos and screenshots. Used as the basis of the screenshots in the website/docs too.
  kitchen-sink/               for agents when testing and working on the site.
  starlight/                  a Starlight docs site with a blog
  unusual-structure/          collections AE has to work hard to find, just for use when working on those parts of the app
  version-astro-5/            frozen
  version-astro-6/            frozen
  version-astro-7/            tracks the current major
  version-starlight-astro-5/  frozen
test-data/                    everything the automated tests read (we'll look at this again in task 2)
temp-test-projects/           gitignored copies of everything in test-projects/
~/dev/temp-external-test-projects-for-astro-editor/   copies outside the checkout, usually git repos needed for demoing and testing the git features.
```

**The rules:**

- Every test project is a real Astro site that runs and builds, with minimal, realistic config and a short README saying what it's for. It commits its `bun.lock` and its `.astro/` output from `astro sync`, and it opens and works in the running dev app from its temp copy.
- Nobody works in `test-projects/` directly. `bun run test-projects reset [names]` copies projects to `temp-test-projects/` (installed and synced), and `setup` creates any that are missing without replacing existing ones. Every copy is installed because AE reads `node_modules` itself (Starlight's components, the data store `astro sync` writes), and bun's copy-on-write cache makes it quick and cheap.
- The dev app keeps reopening the last project, as it does today; Danny needs that to test it. Only `bun run app open-project` and `app reset` get a default.
- Nothing in `test-projects/` or `temp-test-projects/` is used by automated tests. Everything they read lives in `test-data/`, so changing a test project can never break a test.
- `bun run test-projects external <name> [--no-git]` copies a project outside the checkout, so AE's Git tab never sees astro-editor's own repo. By default it makes a git repo with the history from the project's `.git-history.sh` (helpers in `scripts/git-history.sh`) and pushes it to a bare remote, so pushing works offline. Setup commits are never signed and never run the user's hooks.
- Project settings live in AE's app data, not the project, so a project's README lists the settings it's meant to be used with.
- **Favicons:** every test project has the same style, a rounded indigo tile (`#3d4a8a`, `rx="7"` on a 32×32 view box) with a white line glyph saying what it is, so they stand out from real projects in the project list. `demo` has a realistic one instead. Between them they use PNG (`dummy`), ICO (`unusual-structure`) and SVG (the rest).

**What each project is for:**

- **`dummy`:** a small, believable site for running through AE in a few minutes to check it feels right, and for general use by Danny and agents when developing and testing. Realistic, with a few files for trying things (a scratchpad, long prose, a Markdown demonstration). Danny's own site in miniature, about making software.
- **`demo`:** for showing AE off: the website's screenshots, videos and live demos. Realistic and happy-path only, covering most of AE's features, and it changes rarely and deliberately since public screenshots depend on it. Alex Morgan's blog about slow living, reading, travel and food, so it's never confused with `dummy`.
- **`kitchen-sink`:** for agents driving the dev app. Every field type and control, nested objects, odd frontmatter, Markdown edge cases, sorting cases. Files are named for what they test and their content can include guidance to agents on what they're good for testing if needed, and an `AGENTS.md` in the root. `bun run app open-project` and `app reset` will default to it.
- **`starlight`:** testing AE against a real-looking Starlight site, and the occasional Starlight-specific screenshot.
- **`unusual-structure`:** collections laid out in ways AE has to read from the config to find, and settings cases. This is only intended for testing these cinf of unusual configs and structures, and when working on them.
- **`version-*`:** the same small site on each supported Astro major, for checking a feature still works on older versions and comparing what Astro generates.

**Git histories** (optionally in a project's `.git-history.sh`):

| Project        | What its external copy shows                                                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `demo`         | Its own identity with no signing or hooks, one commit to push, an entry mid-edit with new images and one no longer used, the Copyedit draft untracked |
| `dummy`        | Two authors, a rename, one commit to push, a commit on the remote the copy hasn't pulled (so a push is rejected until it pulls), an uncommitted edit |
| `kitchen-sink` | A hook that reformats and re-stages, a `pre-push` hook that refuses while `.block-push` exists, and someone's unrelated staged and unstaged work |

`--no-git` covers having no repository if we need it. A site in a subfolder of a bigger repo, a site the parent repo ignores, submodules and detached HEAD aren't kept: the Rust tests cover most of them, and `git.md` will say how to recreate them by hand.

## Phase 1: Plan and set up ✅

Settled the projects above, then did the mechanical work first so later diffs stayed readable.

- [x] Settle the projects, their names and purposes, the temp folder, external copies, git histories and setup
- [x] Move the fixtures to `test-data/` (task 2 decides what happens to them), give the MDX component test its own copy of the old dummy components, and update every path
- [x] Create `test-projects/` with a README, and make the linters, formatters and watchers ignore `test-projects/`, `temp-test-projects/` and `test-data/`
- [x] `bun run test-projects reset|missing|external` (`scripts/test-projects.ts`, `scripts/git-history.sh`), and `setup` creating missing temp copies and installing `website/`
- [x] Choose the favicon style (previews in `docs/tasks-todo/temporary/favicon-options.html`, option A)

## Phase 2: `unusual-structure` ✅

- [x] Copied from `test/`, with `personal-site`'s settings cases folded in, two of `loaders`' odd loaders, and a new loader whose entries have no file paths. Its README lists every collection and what it tests

## Phase 3: `dummy` ✅

- [x] Built from scratch with Danny: articles (flat, dated, a nested cover), notes (in subfolders, with a rating and emoji), projects, a custom loader with no files, two JSON collections, MDX components for every prop kind in Astro plus one each in React, Svelte and Vue, real images, and a simple site. Its README covers the collections, the files with a job, the components, the git history and the settings Danny uses

## Phase 4: `demo` ✅

- [x] Forked from `dummy`, then rebuilt with Danny as Alex Morgan's blog, keeping the files the website's screenshots open. Real Unsplash photos and book covers, components that suit the subject plus `Recommendation` (every prop kind the builder reads), the old demo's git history ported. Its README lists the files the screenshots use and the settings
- [x] A showcase file for the main screenshots, `articles/2026-11-25-my-winter-reading-list.mdx`: first in the list, a dragged-in cover with its required `alt` left empty (AE shows it missing; Astro accepts `""`, so the build passes), the rest of the frontmatter filled in except two optional fields, imports above the text, and a couple of mistakes near the top. It serves the main image, distraction-free, focus, typewriter, Copyedit and VS Code shots
- [x] A short note full of mistakes at the top of notes for Copyedit, formatting (bold, italic, inline code) at the top of the newest note, and an `emoji` field on notes for the emoji picker

## Phase 5: Screenshots and the website

Retake the website's screenshots from `demo`, in light and dark, and make it easy for the docs to show both.

**Taking the shots** (`bun run app shots`, `scripts/app-shots.ts`):

- Every shot comes from `demo`'s external copy, so the Git tab has something to show. Point the script at `~/dev/temp-external-test-projects-for-astro-editor/demo` and rebuild that copy with `bun run test-projects external demo` before shooting. Replace the old `make-git-test-repos.sh demo` dependency.
- The project needs its settings (from `demo`'s README: Add imports on; articles `{YYYY-MM-DD}-{slug}`; books draft field `draftBookReview` and date field `dateRead`). Better if the script sets them itself, as it already does for `addComponentImports` on some shots, so a fresh copy just works; otherwise Danny or an agent sets them in the external copy once.
- Every shot in light and dark, named `<name>.screenshot.png` and `<name>.screenshot.dark.png`.
- **Window size:** one default for most shots, taken from the home page's main image (`main-demo-image`, 1840×1005 today) with its panel widths. Shots of an overlay (the component builder, Project Settings, Preferences, the command palette, any dialog) use a smaller window so the overlay fills most of the frame, rather than cropping around it. Crops are only for zooming in on one part of the window, and are cut from a full-size shot.
- **Contact sheet:** every run also writes one large image of all the shots it took, scaled down but big enough to read their text, to `docs/tasks-todo/temporary/`, so Danny can check a whole run at a glance. Only if it's easy with what we already have; not worth new tooling.
- Use the showcase article for the main image, distraction-free, focus mode, typewriter mode and Copyedit. Keep the other shots on the files they use today (listed in `demo`'s README).
- Retake the hand-taken shots that are of AE (focus mode, typewriter mode, the clean editor, the content linker, the image preview, Copyedit highlights, the editor at light, dark and narrow sizes), by adding them to the script where that's practical. Use one new-file type (Markdown or MDX) across every shot, and leave out stray text like "This is some typing" and the personal photo in today's `image-preview-demo`.
- An audit of every screenshot the website uses, with what each depends on, is in `docs/tasks-todo/temporary/website-screenshot-audit.md`.
- Not ours to retake here: the release notes' images and videos (historical). Screenshots the script doesn't take are listed below.

**The few the script doesn't take** (every other screenshot the site shows comes from it; the docs have no other kind of image):

- `main-demo-image-vscode` (home page): Danny retakes it by hand, of the showcase article. Whether VS Code's Update button shows doesn't matter.
- `ae-intro-vscode-screenshot` (introduction page): stays as it is. It shows deliberate clutter (an Update button, an uncommitted `sourceURL`), so `demo`'s `notes/one-pot-pasta-recipe.mdx` is kept exactly as it shows it, beside `ae-intro` of the same file.
- `mdx-builder-starlight` and `mdx-builder-starlight-icons`: scripted, taken from phase 7's `starlight` project.

The project list is scripted: demo and a few empty folders, one of them missing, in a smaller window like the command palette's. The script swaps them into the dev app's project registry and puts the real one back.

**Settled after reviewing the shots:**

- The default size stays 1840 wide for everything, and the file manager shots stay as they are.
- The new-file type is Danny's global preference (MDX); the script doesn't set it, as with the heading colour.
- In `demo`'s articles schema, `slug` and `updatedDate` come after `cover`, so the cover, its preview and its empty `alt` are above the fold in the main image.
- **Cursor:** solid in the shots of the writing view (main image and its alternate, distraction-free, focus, typewriter, the full and narrow editor, the clean editor). The agent bridge can turn it solid for any work too.
- `copyedit-issue-popover` is taken in a small window with no sidebars, so the popover isn't lost.
- `copyedit-panel` uses the showcase article with the right sidebar open and checks off.
- `pane-overview` gets better-looking labels.
- **Crops:** mounted on a rounded mat, not given the window shots' drop shadow, so the two read differently. The mat's colours are partly transparent, different for light and dark, so they keep working if the website's background changes. The website shows them without its own border and shadow.

**Composed images** (`website/scripts/compose-images.mjs`, web pages rendered by the Playwright that `website/` already has):

- `main-demo-image-alternate`: a shot like the main image with all three checks on and conjunctions highlighted, kept as its own shot.
- The README header (`docs/assets/header.png` and `header-dark.png`): the alternate above the distraction-free shot, then the app icon, the name and "Writer mode for your Astro content", on the website's background colour, with rounded transparent corners.
- The OG image (`website/public/og-image.png`, 1200×630, no dark version): the name and tagline left-aligned with a window that cuts from light to dark on a slant. It uses its own `og-window` shot, from a smaller window so it reads in a link preview.
- The icon in both is `website/src/assets/icon.png`, generated from `icons/icon-display.png` (phase 5A).

**The website** (`website/`, its own project; its dev server runs on `localhost:4321`, and pages are checked with headless Playwright, never Danny's Chrome).

*The plugin.* The docs keep Markdown image syntax. One Sätteri MDAST plugin rewrites an image that sits alone on its line, in MDX:

| Markdown                             | Becomes                                                |
| ------------------------------------ | ------------------------------------------------------ |
| `![Alt](x.screenshot.png)`           | `<Screenshot>`, with `x.screenshot.dark.png` if it exists |
| `![Alt](x.screenshot.png 'Caption')` | The same, with the caption underneath                  |
| `![Alt](x.png)`                      | Unchanged                                              |

- `.screenshot.jpg` and `.screenshot.jpeg` work too. Naming is all it takes for a screenshot taken by hand (like the VS Code one): end the name in `.screenshot.png`, with an optional `.screenshot.dark.png` beside it.
- Images inside a sentence, linked images, and remote or `public/` images are left alone.
- A caption on a non-screenshot image isn't handled: nothing needs it. Add it if that changes.
- How it works (checked with a draft run through Astro's own processor, including inside `<Steps>`): the plugin replaces the paragraph with an MDX element and injects the imports for the component and the image files, so Astro still optimises the images. It can see whether the dark file exists, which a component given only the image couldn't. The draft repeated the component's import for each image: import it once per file.

*`Screenshot`* (used by the plugin, and directly by the home page):

- It keeps the name: light and dark pairs are what this site needs it for.
- **Theme:** follows the docs' theme picker (`data-theme` on `<html>`), and the system setting on the home page, which has no picker. Today's `<picture>` follows only the system setting.
- **No CSS frame:** the images bring their own window shadow or mat, so the border, shadow and `bare` prop go.
- **Size:** at most half the image's pixel width (they're 2x captures), so small crops aren't stretched across the column.
- **Click to zoom, screenshots only:** clicking the image itself opens it full size in a `<dialog>`, and a click anywhere or Escape closes it. Use modern HTML and CSS to the full: the image sits in an unstyled `<button command="show-modal">`, which looks like the plain image and works from the keyboard. A little JavaScript is fine where it makes this better. This replaces `Lightbox.astro`, and works on docs pages too. (`closedby="any"` isn't in Safari, so don't rely on it; invoker commands need Safari 26.2 or later.)
- **Captions:** start with `Figure`'s current style (centred, grey, italic), with simpler CSS. Iterate after looking.
- **`llms.txt`:** leave the dark copies out, so images aren't listed twice.
- **`Figure` is retired:** it exists for captions, all its uses are screenshots, and they become Markdown images with captions.

*Testing:* a throwaway page with `draft: true` (so it can't ship) showing every case: screenshots with and without a dark file and a caption, a small crop, a plain image, an inline image, images in lists and `<Steps>`. Check it and the home page in both themes. A few unit tests for the plugin.

*Moving the images over:* take the shots into `website/src/assets`, move every page to the new pairs, delete the old files, and review the website's images with Danny (where more would help, and whether any should change). The 1.1.0 and 1.2.0 release notes reuse some current images (such as `git-tab.png`): give them their own copies, named for the release, before deleting anything. `main-demo-image-alternate` and `og-window` stay in `website/src/assets` though no page shows them: `compose-images.mjs` makes the header and OG image from them.

*Settled after reviewing the website:*

- `home-copyedit` can leave out the underlines; its crop is the panel.
- `home-frontmatter` runs from the top of the panel to the cover's preview, so it shows text boxes, the draft switch, a date picker and the cover.
- The home page's three cards have their own crops (`home-drafts`, `home-content-finder`, `home-command-palette`), all one size. The docs keep the whole windows.
- The narrow editor is shown at the same scale as the full one (`Screenshot`'s `width`), so their type sizes compare.

*Ideas for later, not this task:* modelling releases as their own content collection, so each could keep its assets in a subfolder and AE could be set up to edit them. There may have been a reason to stay with Starlight's defaults.

*From Danny's personal site* (`dannyis-astro`), which supports `![Alt](path 'Caption')` with two small Sätteri HAST plugins (the title becomes a `caption` property; images are unwrapped from paragraphs) and an `img → BasicImage` remapping passed to `<Content components>`. Worth borrowing: title as caption, unwrapping, a unit test per plugin. The remapping doesn't carry over, as Starlight renders the pages itself.

- [x] Point the script at `demo`'s external copy, and have it set the project's settings
- [x] Light and dark for every shot, the new names, the default window size and panel widths, smaller windows for overlays
- [x] Add the hand-taken shots of AE to the script where practical (all but the project list and the VS Code shot)
- [x] A contact sheet of every shot from each run
- [x] Cover above the fold
- [x] Solid cursor, the Copyedit shots, pane labels and the crops' mat
- [x] `main-demo-image-alternate`, the README header and the OG image
- [x] The test page, the plugin and the new `Screenshot`
- [x] Turn `Figure`'s uses into Markdown and remove it
- [x] Take the shots, move the website over to them, delete the old images
- [x] Review the website's images with Danny
- [x] The project list, and the pasta note as the introduction's VS Code shot has it
- [x] Danny retakes the home page's VS Code shot
- [ ] Once this work is committed: move the intro video's labels (`TAGS` in `website/video/chapters/why.js`) to fit the new VS Code shot, check them with `--stills`, and re-render


## Phase 5A: Better Icons

The redesigned icon and its tooling were built and tested in `docs/tasks-todo/temporary/icon-redesign/`: its `README.md` has the decisions and what's been checked, and `repo/` holds the finished files at the paths they'll have here. In short: two canonical files in a new `/icons` folder, `icon.svg` (the app icon, also the source of every flat copy) and `icon-display.png` (a 3D render from Blender, for the website and marketing), and `bun run generate-icons` writes every other copy from them, including a Liquid Glass `Assets.car` for macOS 26+.

- [x] Copy in `icons/` and `scripts/generate-icons.ts`, add `@resvg/resvg-js` and the `generate-icons` script, and add `icons/Assets.car` to `bundle.icon`
- [x] Run `generate-icons` and check its preview
- [x] Delete the icon files nothing uses (listed in the temporary README)
- [x] Check the website's header and footer with the new, square `icon.png`
- [x] Make `compose-images.mjs` (README header, OG image) and the intro video use the display icon. They already read `website/src/assets/icon.png`, which is now the display icon; the video's icon boxes are square now, and the caret lands on the new cursor
- [x] Update the developer docs: `/icons` in `AGENTS.md` and any file trees, and anything else that describes the icons
- [x] Regenerate the README header and OG image, and re-render the intro video
- [x] The display icon at the top of the home page, above the eyebrow
- [x] Build the app and check its icon in the Dock in each appearance (Danny)
- [x] About Astro Editor opens Apple's standard About panel, with the icon, instead of an alert


## Phase 6: `kitchen-sink` ✅

For agents driving the dev app: a place to land quickly with a decent starting point for whatever they're working on, which they then add to and edit in the temp copy. It doesn't need to cover every case, and an agent can see several cases at once, so a few rich files beat one file per case. It replaces `test/dummy-astro-project`: its test files and components are reworked into the collections below.

**Built from a bare Astro site,** not by stripping `dummy`. It runs under `astro dev` and builds (warnings are fine, such as from the schemaless collection), with a page per entry, so a wrong import the component builder added fails `astro build`, and a bare index page. No real styling.

**Collections:**

| Collection | Kind | Holds |
| --- | --- | --- |
| `articles` | Realistic-ish blog posts, mostly MDX, dated file names | Proper prose and headings (focus, typewriter and heading navigation); a long piece for scrolling; a Copyedit draft full of spelling, grammar and style mistakes; a code-heavy post; all Markdown syntax; links and images of every kind; one MDX post using every component; a `_`-prefixed file Astro skips. A typical blog schema: lengths, a nested `cover` image, tags, an `author` reference and `relatedArticles` |
| `notes` | Short realistic notes, in subfolders | Sorting cases mixed in: same-day dates, undated, timestamp file names, dates in the file name only. Emoji, `sourceURL`, a rating |
| `allFieldTypes` (`all-field-types/`) | Test entries | One schema with every type and control: strings with bounds, enums, numbers with bounds, booleans, dates, `image()`, arrays of strings, numbers and images, references (single and array), defaults, `.describe()`, nullable and nullish, Zod 4 shapes (literal unions, tuples, discriminated unions, records), and objects nested several levels with images and arrays inside. A handful of files show its states: everything filled, only what's required, required fields missing, values of the wrong type, nulls |
| `yamlQuirks` (`yaml-quirks/`) | Test entries, simple schema | Comments, odd quoting, unknown keys, block strings, dates with times, empty frontmatter, none at all, a BOM, CRLF, and frontmatter AE can't read |
| `projects` (`src/content/work/`) | Realistic-ish, in a folder not named after it | No date, so it sorts by title, and an `order` field for the Order sort |
| `logbook` | A few hundred short dated entries, generated once and committed | Scrolling and filtering a big list |
| `schemaless` | No schema | AE finding fields from the files themselves |
| `authors` (`file()`) and `links` (custom loader) | Data | A JSON collection for references, and one AE lists under Other Collections |

**Components:** about a dozen, a starting point in each framework rather than every case. Astro (most of `dummy`'s set: literal unions and a slot, an image, entries from a collection and from a JSON file, numbers, arrays, JSDoc, a date), two React (one with an `interface`, one with a `type` and defaults), two Svelte, two Vue (runtime and type-based `defineProps`), a barrel `index.ts` that some files import from as `@/components/mdx`, and a component outside `mdx/` that shouldn't be offered.

**Text:** every file has some body text, unless it's testing an empty body, so a screenshot shows something. A file's first paragraph says what it's good for testing, or a blockquote at the top where the opening has to be something specific; not every file needs one. Proper prose and structure wherever an agent will look at writing features (focus and typewriter modes, Copyedit, scrolling); filler is fine elsewhere. The realistic parts have their own subject, a community bike workshop's site (repair guides, workshop news, volunteers), so they're never mistaken for `dummy` or `demo`.

**`AGENTS.md` stays short,** so it doesn't go stale: the collections and what kinds of things each has, one or two examples of where to look, how to reset, and the settings to use. Not a map of every file.

- [x] Design the collections with Danny
*Settled while building:*

- Files that would fail Astro's validation on purpose (required fields missing, wrong types, unreadable YAML, a duplicate key, TOML) start with `_`, so Astro skips them and the site builds; AE shows them with Show files Astro skips on.
- The images are drawn for testing, each labelled with its own name, size and format, in every format Astro reads (PNG, JPG, GIF, AVIF, SVG) and several shapes, including a tiny one and a huge one. The long piece for scrolling is the opening of H. G. Wells's *The Wheels of Chance* (public domain, from Standard Ebooks).
- A scratchpad article and a playground note sit at the top of their lists for typing tests, as in `dummy`.
- A `.gitattributes` keeps the CRLF test file's line endings, which `core.autocrlf` would otherwise convert.

- [x] Build it, with its README, `AGENTS.md` and favicon (a tap)
- [x] `.git-history.sh`: the two hooks and someone's unrelated staged and unstaged work (a staged `astro.config.mjs` edit and an unstaged `README.md` edit)
- [x] Mention it in the `app-control` skill, and point `mdx-components.md`'s section on checking added imports at it instead of `temp-dummy-astro-project`

## Phase 7: `starlight` ✅

Fresh from the official Starlight template (or `test/starlight-minimal`, upgraded, if the template can't be fetched), as the docs for a small made-up open-source tool, so it's never mistaken for the other projects. Then:

- `docs` laid out the way Starlight sites do: sections in folders, `sidebar.order` and numbered file names, a splash page with `hero`, a page with a long heading structure. Starlight's own components (Tabs, Cards, Asides, Steps, Badge, FileTree, LinkCard, Icon) used properly; AE already offers them, so they need no MDX component files. One or two of our own MDX components alongside, to show them working together
- an extended docs schema (`docsSchema({ extend })`) with a couple of extra fields
- a second language: Starlight's i18n with a root locale and a `fr/` folder, with some pages translated and some not. AE has nothing written for locale folders yet, so this may turn up problems
- an ordinary `blog` collection (not the `starlight-blog` plugin, which keeps posts in the docs collection) with its own schema and pages, and an `authors` JSON collection it references, so AE meets Starlight's collections beside an ordinary one
- a star favicon in the shared style, a short README with the settings to use, no git history

*Settled while building:* it's the docs for Tideline, a made-up command-line tool for tide times. Starlight's `i18n` collection holds two French UI strings, as real translated sites do. Shots can name a project other than `demo` (`ShotProject` in `scripts/app-shots.ts`).

*What it shows in AE:* the docs and blog collections, Starlight's full schema with the extended fields, and its components in the builder all work. The `fr/` folder is an ordinary subfolder: AE has no idea of locales. Undated docs sorted by title, not as the site's sidebar does, so AE now sorts Starlight docs by `sidebar.order`, then file name (below). An absent `banner` object shows its required field as missing (issue #419).

- [x] Agree the content with Danny
- [x] Build it
- [x] Add the two Starlight shots to the shot script (deferred from phase 5), and move the website to them: the component list and the `Card` form with its `icon` field open, each in a smaller window
- [x] Review it with Danny
- [x] Sort by Starlight's `sidebar.order` as well as `order`, with ties broken by file name, and make it the default sort for collections that have `sidebar.order` (Starlight's docs), so AE's list matches the site's sidebar. An app change, so its own commit

## Phase 8: `version-*` ✅

The same small site in each: one collection with a representative schema (strings, a date, an image, a reference, a nested object, nullable fields), a `file()` collection and an MDX file with one component, close enough to compare what AE reads and the generated `.astro/` files across versions. No Astro 4: AE only claims Astro 5+.

*Settled after experimenting:*

- **Written by hand, not generated from templates.** Astro's `blog` template is nearly the same in 5, 6 and 7 (one thin schema, five posts) and `minimal` has no content, so they'd test little. The site is our own, with its posts based on the blog template's. The same `content.config.ts` and content install, sync and build unchanged on 5.18.2, 6.4.8 and 7.4.14, so the copies differ only in `package.json` and the lockfile, and diffing their `.astro/` folders shows what changed between majors.
- **What differs:** Astro 5 writes its JSON schemas as draft-07 with everything under `definitions` (Zod 3); 6 and 7 write identical flat 2020-12 schemas (Zod 4). AE reads both the same. The data store is in `node_modules/.astro/` in all three.
- **The older collection format** (`src/content/config.ts`, `type: 'content'` and `type: 'data'`, no loaders) still builds on Astro 5 and AE reads it, so it gets its own frozen project, `version-astro-5-legacy`, with the same posts.
- **Starlight on Astro 5:** the last Starlight for it is 0.37.7, whose template has the same files as today's. AE's Starlight component and icon list comes from whichever Starlight it was last generated from, so this project may show props or icons an older Starlight doesn't have. That's a known limitation, not something to fix.

*What they show in AE:* all five open, read their schemas and offer their components the same way. One problem: the blog template's dates, written as `'Jul 08 2022'` (which `z.coerce.date()` accepts), show as "Not a date" in the date field, though the file list reads and sorts them correctly.

- [x] `version-astro-7` on the current Astro. It tracks the current major: when Astro 8 comes out, freeze a copy as `version-astro-7` and the tracking one becomes `version-astro-8`
- [x] Copy it to `version-astro-5` and `version-astro-6` and downgrade each with exact versions and a committed lockfile. READMEs say they're never upgraded
- [x] `version-astro-5-legacy`: the same site in the older collection format, frozen on Astro 5
- [x] `version-starlight-astro-5`: Starlight's 0.37.7 template, frozen, plus an MDX page using its components and an icon, and a `sidebar.order`
- [x] Favicons: the version number (a star and the number for the Starlight one)

## Phase 9: Wrapping up ✅

- [x] Switch over: `app open-project` and `app reset` use `temp-test-projects/kitchen-sink`; remove `reset:testdata`, `reset:testprojects`, `make-git-test-repos.sh` and every `temp-dummy-astro-project` reference in config
- [x] Update the docs that describe test projects: `AGENTS.md`, `CONTRIBUTING.md`, `testing.md`, `git.md` (including how to recreate the git cases that aren't kept), `agent-tooling.md`, `mdx-components.md`, `schema-system.md`, the `app-control` and `deps-update` skills, and `website/video/README.md`
- [x] Delete `test/`, `temp-dummy-astro-project/` and `~/dev/temp-git-repos-for-ae-testing/` (ask Danny first), and remove the old paths from tooling config (Oxlint, Oxfmt, jscpd, `.gitignore` and so on)
- [x] Delete the old `task-1-developer-tooling-review.md` once nothing in it is missing from these task docs

Still to do elsewhere: the intro video's mock title bar still says `demo-project` (`website/video/chapters/app.js`), which needs a re-render; and `test-data/loaders/bun.lock` still names the package `personal-site` (task 2).

## Phase 10: Review and cleaning up

This phase doesn't need to focus much on the actual content of the demo sites, but instead we should use it to take a step back and maybe have some sub-agents do a review of the code that we have written outside our demo sites in this branch for opportunities to simplify and refactor. We should also look over our docs, developer docs, and anywhere else in here for anything which is now incorrect or misleading or overcomplicated. This is really just a final pass before we call this task complete.

*Settled:* three independent reviewers, each reading only what this branch changed (`git diff main...HEAD`), so anything older is left for tasks 2–4. Each writes findings to `docs/tasks-todo/temporary/review-<area>.md`, and we go through them together before changing anything.

- **Scripts and the agent bridge:** `scripts/app.ts`, `app-shots.ts`, `test-projects.ts`, `git-history.sh`, `setup.ts`, `generate-icons.ts`, `icons/render-display-icon.py`, `src/lib/agent-bridge/`, and the test projects' `.git-history.sh` files
- **App, website and config:** the sort and About panel changes in the app, the website's screenshot plugin, `Screenshot`, home page, `compose-images.mjs` and video changes, and the tooling config
- **Docs:** every doc, README, skill and agent file the branch changed, checked against the code for anything wrong, misleading or overcomplicated

*Decided with Danny:* fix every finding in the three review files except two: the zoom's lack of a fallback for browsers without invoker commands (the page works without it), and tidying the video's list of shot names. The Blender script keeps its name. Ties in the Order sort stay numeric by file name (better for `order` collections and unpadded numbers), and the comment and docs stop claiming it matches Starlight's sidebar exactly.

- [x] Run the reviews
- [x] Go through the findings with Danny and record the decisions here
- [x] Make the changes Danny approves
