# Developer tooling review: test projects, tests, scripts, docs

A review and clean-up of the developer-facing parts of the repo: the test projects, the automated tests, `scripts/` and the package.json scripts, the developer docs and agent files, and the non-code clutter at the root.

## How we're working on this

Most of this needs Danny's input. For each phase: discuss the options, settle the approach, and write the decisions into this doc **before** doing the work. Each area has a "Decisions" section to fill in.

The work is on the `dev-tooling-review` branch, which may be merged locally rather than through a PR.

## Current state

### `test/`

Ten directories: six Astro sites and four sets of fixtures for automated tests. All sites are on Astro 7.4.x. Each site's `node_modules` is 140–230 MB locally (about 1 GB in all); `test/*/bun.lock` is gitignored. Every directory has an empty, untracked `.claude/` folder, probably created by Claude Code's sandbox (to check).

| Directory             | What it is                                                                                                                                                                     | Tracked files |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- |
| `dummy-astro-project` | Main test project: most field types, references, images, MDX components in React/Svelte/Vue/Astro. Many files named after what they test. PNG favicon                          | 69            |
| `demo-project`        | Same shape with realistic articles, books and notes, for demos and the website's screenshots. SVG favicon. Only `index.astro`, no layout or CSS                                | 59            |
| `starlight-minimal`   | The untouched Starlight starter template (its README is the template's). No favicon                                                                                            | 17            |
| `personal-site`       | A realistic site for trying project and collection settings: undetected fields, content AE can't find, two MDX components folders, folder per page. SVG favicon                 | 44            |
| `unusual-structure`   | Collections laid out in ways AE must read from the config: outside `src/content`, URL base, patterns with exclusions, folder per entry, custom loader. ICO favicon              | 28            |
| `loaders`             | The personal site's collections plus every loader shape AE can't read (custom, third-party, inline, imported, spread). Commits `.astro/data-store.json`. Plug favicon           | 73            |
| `frontmatter`         | Fixtures: frontmatter corpus (`values.txt` snapshot, `astro-values.mjs` to compare with Astro). Used by `frontmatter_corpus_tests`                                              | 52            |
| `mdx-imports`         | Fixtures: MDX import blocks (`files/`, `blocks.txt`) and tiny sites per import style (`sites/*/cases.toml`). Used by `mdx_corpus_tests` and `cases_in_test_sites`. Also for trying by hand | 104           |
| `mdx-components`      | Fixtures: real-world MDX components from open source sites (Starlight, astro-embed, astro-docs, kestra…). Used by the MDX component scanner tests                              | 103           |
| `images`              | Fixtures: one `photo.heic`, used by `heic.rs` and `commands/files.rs` tests                                                                                                    | 1             |

**Automated tests that read the sites** (Danny wants none of these to depend on the agent project):

- `reads_test_project_components` (`src-tauri/src/mdx_components/mod.rs`) reads `dummy-astro-project`'s MDX components.
- `data_store.rs` and `collections.rs` tests read `loaders`' committed `.astro/data-store.json` and the `loaders` project itself.

**Temp copies:**

- `bun run reset:testdata` copies `dummy-astro-project` to `temp-dummy-astro-project/` at the root (a leftover from when there was one test project). `bun run app reset` does the same, and `app open-project` defaults to it. `setup` creates it if missing.
- `bun run reset:testprojects` copies `personal-site`, `unusual-structure`, `starlight-minimal` and `loaders` into `temp-test-projects/`. `dummy-astro-project` and `demo-project` aren't included.
- `demo-project` has no temp copy here. `make-git-test-repos.sh demo` copies it to `~/dev/temp-git-repos-for-ae-testing/demo-project`, which is what `bun run app shots` uses for the website screenshots.
- The dev app doesn't open any project by default.

**Things referring to `test/` paths or `temp-dummy-astro-project`:** `tsconfig.json`, `vitest.config.ts`, `vite.config.ts`, `.oxlintrc.json`, `.oxfmtrc.json`, `.jscpd.json`, `.gitignore`, `scripts/setup.ts`, `scripts/app.ts`, `scripts/make-git-test-repos.sh`, `scripts/app-shots.ts`, Rust tests via `CARGO_MANIFEST_DIR/../test/...`, `src-tauri/Cargo.toml` (a comment), the `app-control` and `deps-update` skills, `AGENTS.md`, `CONTRIBUTING.md`, `testing.md`, `git.md`, `agent-tooling.md`, `mdx-components.md`, `schema-system.md`, `website/video/`.

### Git test repos

`bash scripts/make-git-test-repos.sh` (run outside the sandbox, since it writes to `~/dev`) builds throwaway repos in `~/dev/temp-git-repos-for-ae-testing/`, each a copy of a `test/` site with scripted history and bare remotes in `remotes/`. Documented in `git.md`.

| Repo                | Copied from           | For                                                                   |
| ------------------- | --------------------- | --------------------------------------------------------------------- |
| `demo-project`      | `demo-project`        | Website screenshots: own identity, a commit to push, an article mid-edit |
| `blog`              | `dummy-astro-project` | Happy path: two authors, a rename, a remote, uncommitted change       |
| `blog-collaborator` | (clone of `blog`)     | Playing a second writer                                               |
| `monorepo`          | `starlight-minimal`   | Starlight in `docs/`, others' staged work, hooks                      |
| `ignored-site`      | `dummy-astro-project` | Site in a folder the parent repo ignores                              |
| `no-repo`           | `dummy-astro-project` | No git at all                                                         |
| `submodule-parent`  | `dummy-astro-project` | Site as a submodule                                                   |

### `scripts/`

| Script                                       | Run by                                      | What                                                          |
| -------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------- |
| `app.ts` (+ `app-diff`, `app-logs`, `app-shots`) | Agents and Danny: `bun run app`             | Drive the dev app, screenshots, logs, website shots          |
| `dev-slot.ts`                                | `setup.ts`, `app.ts`, `tauri-dev.sh`        | Dev slots for worktrees                                       |
| `setup.ts`                                   | `bun run setup`, worktrunk's `pre-start`    | Install, temp folder, test vault, slot, clone Rust build      |
| `tauri-dev.sh`                               | `bun run tauri:dev`                         | Dev app with the slot's identity, log capture                 |
| `react-compiler-check.ts`                    | `check:all`                                 | Fails if the React Compiler skips a component                 |
| `prepare-release.js`, `test-build.js`        | Danny: `bun run prepare-release`, `test-build` | Releases (run with `node`, unlike the rest)                 |
| `release-version.js`                         | The two above and `release.yml`             | Version helpers                                               |
| `make-git-test-repos.sh`                     | By hand, outside the sandbox                | Git test repos (above)                                        |
| `starlight-components/generate.ts`           | By hand, when Starlight is upgraded         | Generates the bundled Starlight component list               |

`website/scripts/` has its own (`compose-og-image.ts`, `generate-release-pages.ts`).

### package.json scripts

36 scripts. Several are only ever called through `check:all` / `fix:all` (`lint:fix`, `ast:fix`, `rust:clippy:fix`, `rust:fmt`…). Possible leftovers to check: `dev`, `preview`, `build` (may be Tauri's `beforeBuildCommand`), `tauri:check`, `test:all`, `test:coverage`, `knip`, `jscpd`. How often agents actually use each can be checked from session transcripts.

### Docs and agent files

There was a big rewrite around 2026-10-27 that cut most docs hard (e.g. `testing.md` −803 lines, `architecture-guide.md` −615, `ui-patterns.md` −579). Since then about a month of feature work has added to them. Current sizes: `AGENTS.md` 132 lines, `docs/developer/` 16 files and ~1,500 lines, skills ~175 lines, `README.md` 146, `website/AGENTS.md` 143. The biggest additions since the rewrite are `app-data.md` (+229), `releases.md` (+139), `git.md` (new, 124), `editor.md` (+113), `architecture-guide.md` (+110) and `mdx-components.md` (+76).

### Root clutter (to review)

`.coderabbit.yml`, `.serena/` (gitignored but cloned into worktrees by setup), `.vscode/`, `.git-blame-ignore-revs`, `bunfig.toml`, `components.json`, `knip.json`, `.jscpd.json`, `sgconfig.yml`, `index.html` + `styleguide.html`, `docs/archive/`, `bundle-stats.html` (gitignored build output). `website/` still has `eslint.config.js` and `prettier.config.js` while the app uses Oxlint and Oxfmt.

## Area 1: Test projects

### Goals

- **Rename `test/` to `test-projects/`** so it's obvious what's in it.
- **Treat every project the same way.** One command copies them all (dummy included) into one gitignored temp folder, replacing the separate `reset:testdata` / `temp-dummy-astro-project`.
- **Move the non-Astro fixtures out** (`frontmatter`, `mdx-imports`, `mdx-components`, `images`). Maybe `test-data/` at the root. All of them are used by automated Rust tests, so they could instead live under `src-tauri/` (or `src/`) somewhere appropriate, or stay where they are. Decide together.
- **No automated test depends on the agent project.** Tests that read a site today (above) need their own fixtures.
- **Review every project** for what to combine, improve or drop, with these use cases in mind.

### Use cases

Every site must be a real, runnable Astro site that builds and renders, so we never test against a broken site. Each has minimal, realistic config and a short README saying what it's for, readable by agents and humans. READMEs don't need to list every collection unless that helps agents more than reading the code.

**Favicons:** every test project gets an identifiable favicon with a shared visual pattern (similar colours, or a common border colour) so Danny can tell test projects from real ones at a glance in the project list. The icon itself should say what the project is, like the plug on `loaders`. The exception is any project used for screenshots, which gets a good-looking, realistic icon. (Note the current projects deliberately use PNG, SVG and ICO favicons, and one has none, to test reading project icons; keep that variety somewhere.)

1. **Realistic dummy project.** For general testing and messing about, by Danny and agents. Should feel like a decent, realistic Astro site that isn't too big, and make it easy for Danny to do manual regression tests of the general feel and as many core features as possible. This is what `dummy-astro-project` was meant to be, but it needs updating for the many features added since, maybe taking things from the other projects or danny.is. Its temp copy is what Danny uses for regression tests and playing with the dev app, and **it should probably open by default in dev builds**. Realistic content and structure where possible, but fine to include files for testing specific things more easily.
2. **Demo project.** Only for demos, videos and screenshots, using its temp copy. Any screenshot tooling for the website uses it too. Ideally it can produce every screenshot and example on the website and anywhere else AE is shown off (Starlight aside), so it needs a balance between showing the breadth of features and keeping a simple, normal config. It should have simple layout and CSS so it looks decent and behaves like a real site in the browser, since some video demos will show the running site. This is what `demo-project` was for. Agents rarely work in it, but it must be kept up to date when new features need demonstrating.
3. **Starlight site.** `starlight-minimal` is the untouched official template. Expand it somewhat, balancing ease of updating against content: e.g. docs the way Starlight sites do them (numbered/ordered pages), plus a blog or similar collection. Could start from an official Starlight template and add content. Mainly for testing AE against Starlight; occasionally for docs screenshots of Starlight-specific features.
4. **Comprehensive agent project.** Mainly for agents to load when driving the app, with content useful for the work they're doing. Content doesn't need to be realistic (lorem ipsum is fine) except where agents take screenshots and use it like a real app. Ideas:
   - a collection that exercises the frontmatter panel fully: many constraints and defaults, fields for every control, images, and so on
   - nested objects (perhaps in its own collection)
   - a full Markdown file covering all syntax, so screenshots show rendering problems
   - a file with lots of code
   - a file with deep heading levels and paragraphs between, for focus mode and heading navigation
   - different loaders, for different load paths and overrides
   - weird and unusual frontmatter setups
   - collections expected to sort in different orders
   - well-written text with deliberate spelling and grammar errors, for the Copyedit checks
   - content files that start with a note to agents (or are named for) what they're good for testing
   - an `AGENTS.md` at its root explaining how it's set up and how to use it for testing
   It doesn't need to be exhaustive: agents will still create files for whatever they're working on, but it saves them building a starting point each time. Mention it in the `app-control` skill. **No automated tests may rely on it**: it's only for loading in the dev app.

**Also consider:**

- **Small, focused sites for fiddly parts of AE.** `loaders` is the model: testing loaders in a big site is confusing, so a stripped-down site whose only job is that makes sense. Another candidate: a very simple site (two collections, a couple of content files) with a couple of MDX component folders full of components, like those in `mdx-components/`. Don't duplicate them if they also need to live in the fixtures folder. Keep `unusual-structure`, perhaps making it more unusual; it's like `loaders` but about AE finding and understanding where things go, so maybe merge the two.
- **Older Astro and Starlight major versions.** Not exhaustive: for Danny or an agent to open in the dev app and check things still work, especially when building a new feature. Ideally they all share the same schema and files, so behaviour and generated `.astro/` files can be compared. Include one tracking the current Astro version, upgraded with everything else. Make it very clear the old ones are never upgraded. Which versions to include needs thought.
- **Git test repos.** `make-git-test-repos.sh` builds repos outside this checkout so the Git panel never sees astro-editor's own repo. Probably keep that approach, but tie it into the same scheme as everything else. We might want repos with a known, understandable commit history, e.g. a source project plus a script that copies it and makes a series of commits.

### The plan

Settled in the Decisions below; details of each project's content get worked out in phase 3.

```
test-projects/
  dummy/                      realistic, Danny's regression testing
  demo/                       screenshots, videos, demos
  starlight/                  a Starlight docs site with a blog
  kitchen-sink/               for agents: every field, control and awkward case
  unusual-structure/          as now, plus personal-site's settings cases
  version-astro-5/            frozen
  version-astro-6/            frozen
  version-astro-7/            tracks the current major
  version-starlight-astro-5/  frozen
test-data/
  frontmatter/  mdx-imports/  mdx-components/  images/
  loaders/                    the Astro site the Rust tests scan (as now)
temp-test-projects/           gitignored copies of everything in test-projects/
~/dev/temp-external-test-projects-for-astro-editor/   copies outside the checkout, usually git repos
```

The idea that ties it together: **today's `dummy-astro-project` splits in two.** Its realistic content stays in `dummy` (made more realistic), and its test-specific files (`schema-testing-article`, `nullable-schema-test`, `zod4-shapes-test`, `frontmatter-preservation-test` and so on) move to `kitchen-sink`.

#### `dummy`

A small, believable blog-plus site you can run through in a few minutes to check AE feels right. Realistic writing throughout.

**Subject:** Danny's personal site (his name, `danny-smith` in `authors`), writing about making software, tools and the web. Structure borrowed from danny.is, content written fresh. `demo` keeps today's lifestyle, books and travel subjects, so it's obvious which is open. Sam (the git history's second author) is a guest author.

| Collection | Loader                                       | What it exercises                                                                                                                                                                                                         |
| ---------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `articles` | glob, md and mdx, `YYYY-MM-DD-slug` names     | danny.is's schema: dates, `draft`, `toc`, `cover: image()`, tags, `platform` enum, `redirectURL`, plus an `author` reference, `relatedArticles` (array of references), `featured` and a `series` reference. A series in its own subfolder, a `_`-prefixed file the pattern leaves out, a `slug` on one |
| `notes`    | glob                                         | Link posts with `sourceURL`, a quote (the Babbage one), an emoji, some undated                                                                                                                                             |
| `projects` | glob                                         | danny.is's: enums with `.describe()` (`stage`, `audience`, `kind`), `icon` and `image` images, URLs, `featured`. No publish date, so it sorts by title. Danny's real projects, with their icons and images from danny.is |
| `reading`  | a custom loader with entries in code (like danny.is's atproto books) | A collection with no files: listed under Other Collections, rendered on a `/reading` page                                                                                                     |
| `authors`  | `file()` JSON                                | Referenced from articles                                                                                                                                                                                                  |
| `series`   | `file()` JSON                                | Referenced from articles                                                                                                                                                                                                  |

**Files with a job, all realistic:** a long article with deep headings (focus, typewriter, heading navigation); a code-heavy one; one full of images and links (an image beside the file, `/src/assets/…`, remote, HTML `<img>`, bare URLs, inline images, as today's `image-preview-test`); one covering most Markdown syntax (tables, footnotes, task lists, nested lists, quotes) that also uses components; a rough draft with mistakes for Copyedit (`draft: true`); a two-part series; Sam's guest post (`platform: external`); an MDX note using components.

**MDX components** (each one a real blog would have; together they cover every prop kind AE reads):

| Component            | Props                                                          | Covers                         |
| -------------------- | -------------------------------------------------------------- | ------------------------------ |
| `Callout.astro`      | `type?: 'note' \| 'tip' \| 'warning'` = `note`, `title?`, slot | Literal unions, defaults, slot |
| `Figure.astro`       | `image: ImageMetadata`, `alt`, `caption?`, `wide?: boolean`    | Image picker, booleans         |
| `RelatedPost.astro`  | `post: CollectionEntry<'articles'>`                            | Entry picker                   |
| `AuthorCard.astro`   | `author: CollectionEntry<'authors'>`                           | Entry picker, JSON collection  |
| `YouTube.astro`      | `id`, `start?: number` with JSDoc                              | Numbers, JSDoc                 |
| `UpdateNote.tsx`     | `date: Date`, children                                         | Dates, React slot              |
| `ColorPalette.tsx`   | `colors: string[]`, `size?: 'small' \| 'large'`                | Arrays                         |
| `Poll.svelte`        | `question`, `options: string[]`                                | Svelte `$props()`              |
| `ProgressBar.svelte` | `value: number`, `max = 100`, `label?`                         | Svelte defaults                |
| `BookmarkCard.vue`   | `url`, `title?`, `description?`                                | Typed `defineProps`            |
| `Spoiler.vue`        | runtime `defineProps` with a default, slot                     | Vue's runtime style            |

Today's dummy components and test-specific files go to `kitchen-sink`.

**Images:** real ones, not generated: Danny's project icons and images and a few article images from danny.is, `styleguide-image.jpg`, and screenshots from `website/src/assets`, resized so the repo stays small.

**Site:** simple layout and CSS (built once here, carried into `demo` with a different accent and fonts). Home page with the latest articles and notes; `/articles`, `/notes` and a page per entry; `/projects` and `/reading` as list pages. PNG favicon (the crash-test marker).

**Changes after Danny's first look** (these override the above where they differ):

- **Schemas:** `title`, `slug`, `draft`, `description` first in articles; `title`, `draft`, `description` first in notes; `draft` near the top of projects. Article covers become a nested `cover: { image, alt }`. Length limits where they make sense (titles, descriptions, `byline`, tags, `emoji` max 4 with a description saying it's the note's icon). Notes get a `rating` number (1–5, for link posts).
- **Structure:** articles flat (no subfolders); notes in subfolders (`links/`, `quotes/`, plus the root). More MDX files that don't use components, and more drafts in both, including old ones, for the draft filter.
- **Content:** more inline formatting and links (to Wikipedia, and to other articles, notes and projects by their site URLs); images dragged in as AE would (`src/assets/<collection>/YYYY-MM-DD-name.ext`, relative paths) in a few articles and notes; one or two very short notes; two projects with several paragraphs of inline-formatted text and links.
- **New articles:** a long public-domain prose piece with headings at every level (Copyedit, heading navigation, scrolling and selecting); a shorter prose article with footnotes; a "Markdown demonstration" for links and images (remote ones like `https://danny.is/avatar.jpg`, beside the file, `/src/assets/…`, HTML, inline); and a "Scratchpad" article and "Playground" note with recent dates, for quick typing tests; and "Every component on this site", which uses each MDX component (and each one's variants) so the rendered site can be checked at a glance.
- **Components:** favour Astro. `BookmarkCard`, `ColorPalette` and `ProgressBar` become Astro, plus a new slot-only `Center` and a `PullQuote`. One each of React (`UpdateNote`), Svelte (`Poll`) and Vue (`Spoiler`).
- **`src/components/ui/`:** a site header and footer used by the layout, so it's clear MDX components are a different kind of thing from the site's own.
- Danny sets project settings himself once the content is settled; they're recorded in the README, since they live in AE's app data. After that, spend a little time making the site look nicer, without much code, since other projects build on it.

#### `demo`

For showing AE off: the website's screenshots, but also live demos, screen shares and videos. It has to let Danny show the large majority of AE's features, including ones no screenshot uses. The difference from `dummy` is that everything in it is realistic and happy-path: no test files, no edge cases, and it can be a little less exhaustive. It also changes rarely and deliberately, since public screenshots depend on its files.

**Approach:** design `dummy` first, then build `demo` from it, keeping what's useful from today's `demo-project` (articles in topic subfolders, books with covers and ratings, notes, authors, and the files the screenshots open).

- a real layout and CSS, so the running site looks like a real blog/site
- a happy-path showcase for each feature: every common field control, references, images, MDX components in several frameworks, drafts, subfolders, sorting and filtering, focus and typewriter modes, a draft for the Copyedit panel, links, the Git tab
- a realistic, good-looking favicon, not the test-project style
- a temp copy like every other project, plus the git repo built by script (see Git below), which is what screenshots and most demos use

**Agreed with Danny** (copied from `dummy` as a starting point; these replace dummy's content):

- **Subject:** Alex Morgan's personal blog about slow living, reading, travel and food, in American English (the screenshots set Copyedit to American). `authors.json` has `alex-morgan` and one guest author.
- **Collections**, taken from today's `demo-project` and tidied:
  - `articles` in topic subfolders (`lifestyle/`, `travel/`, `personal-growth/`), the old articles rewritten to be less thin. Title, slug, draft, description, dates, a nested `cover { image, alt }`, tags, an `author` reference and `relatedArticles`
  - `notes`, keeping the nested `metadata { category, priority, deadline }` and `coverImage { image, alt }` (two screenshots crop to them), `sourceURL`, tags
  - `books` (replaces `projects`): real covers, rating, ISBN, publication year, date read, a `format` enum, tags, a `reviewer` reference. A `/books` page with covers and stars
  - `authors` (JSON), and a custom loader with no files (something reading-related, or `reading` as in dummy), so Project Settings shows Other Collections
  - Dropped from dummy: `series`, `projects`, and the test-style files (Markdown demonstration, long public-domain prose, scratchpad and playground, "Every component", the `_` file)
- **Files the screenshots open** keep their paths and roughly their content, so the shots stay close to today's: `articles/travel/weekend-in-lisbon.md`, `articles/lifestyle/favorite-cookbooks-2024.mdx`, `books/atomic-habits.mdx`, `notes/habit-formation-podcast.md`, `notes/one-pot-pasta-recipe.mdx`, `notes/atomic-habits-quote.md`. The git script adds the Copyedit draft (`walking-to-work.md`) and the Lisbon images.
- **Features beyond the screenshots:** a long article (the Highlands one, expanded, with h2–h4) for focus and typewriter modes and heading navigation; images dragged in the way AE does it (dated names under `src/assets/<collection>/`), at least two or three in one collection and a couple in another, so the file tree shows them going to different places; internal links using the URL pattern; drafts in every collection and a mix of dates for filtering and sorting.
- **MDX components:** a short list that suits the subject, mostly Astro (`Callout`, `Figure`, `BookmarkCard`, `YouTube`, `PullQuote`), one each in React, Svelte and Vue, and `BookCard` as it is (three builder screenshots fill it in). Plus one component with as many prop kinds as possible, including an image, a reference to a JSON collection entry and a reference to a content entry, for builder and auto-import screenshots; start big and pare back after looking at it. Keep the old `@/components/mdx` barrel and alias, which the docs on which import AE adds rely on. No developer-flavoured components (`ColorPalette`, `ProgressBar`).
- **Images:** real ones. Royalty-free photos (Unsplash licence) for Lisbon, the Highlands, food and coffee; real book covers for every book.
- **Site:** dummy's layout and CSS with a different accent and fonts. Home, articles, notes, books, and a page per entry.
- **Settings** (recorded in the README): `addComponentImports` on, `{YYYY-MM-DD}-{slug}` for articles, and at least one frontmatter field mapping (a date, title or description field with a non-default name), so Project Settings shows a value set by the user.
- **Git:** port today's `demo-project` history to `.git-history.sh`: Alex Morgan's identity with no signing or hooks, four commits over 60 days with one unpushed, Lisbon mid-edit with two images it uses and one it no longer does, a notes edit, and the Copyedit draft. `scripts/git-history.sh` needs a way to set a project's own identity.
- **From an audit of the website's screenshots** (including the hand-taken ones):
  - the articles schema keeps `.min()`/`.max()` and `.describe()` on title, slug and description (og-image shows the counters and help text)
  - the screenshot articles and the Atomic Habits review start with an H1, as today; the site's pages always show the title and hide a body H1 that starts the content
  - the cookbooks article keeps an H1, a `##`, a bold list, a `Callout`, a `BookmarkCard` and an inline image from `src/assets/articles/` (hover preview); a plain article ("Why I finally deleted social media") keeps an H1, a `##`, a list, bold and italic
  - the pasta note leaves the required `metadata.category` empty, so the frontmatter panel shows a missing required field
  - notes has two drafts, `metadata.deadline` (a nested date, which shows in the sort menu) and two titles matching "rec"; articles and notes both have titles matching a short content-linker query
  - for the screenshots step, not the project: the project list needs several projects, one missing (and none of Danny's real ones); the VS Code shots will show the new components; pick Markdown or MDX as the new-file type for every shot; remove stray text like "This is some typing" and the personal photo in image-preview-demo
- **After Danny's first look:**
  - a showcase file for the main screenshots: a new root MDX article at the top of the list, Alex's winter reading list, still a draft. A cover dragged in (the frontmatter panel shows the preview) whose required `alt` is an empty string (Astro accepts `""`, so the build passes, but AE shows it as missing); the rest of the frontmatter filled in, with `slug` and `updatedDate` left empty as optional ones; several imports and a `getEntry`, so VS Code shows the clutter above the text; a few spelling and grammar mistakes in the first paragraphs, enough prose for focus and typewriter modes, and a `BookCard` lower down. It serves the main demo image, distraction-free, VS Code, focus, typewriter and Copyedit shots
  - a short draft note near the top of notes with spelling, grammar and style mistakes in its first lines, for Copyedit (`walking-to-work.md` stays for the existing shots)
  - the newest published note opens with two paragraphs using bold, italic and inline code, for showing Markdown formatting
  - an optional `emoji` field on notes (the note's icon), filled in on most, for the emoji picker
- **Screenshots out of scope:** the project picker (and its missing project), the unusual Git states, the OG image, the release-note shots (historical), and the VS Code shot, which Danny takes by hand of the same showcase file
- **Order:** build the site and content first. Repointing `app-shots.ts` comes after, together with expanding the shots (perhaps every shot in light and dark) and reviewing the website's images with Danny.

#### `starlight`

Start from the official Starlight template again and add content, perhaps taking a few things from our own starlight site in `website/`? ...

- `docs` laid out the way Starlight sites do: sections in folders, `sidebar.order` and numbered file names, Starlight's components (Tabs, Cards, Asides, Steps) Should be set up properly in the actual like site itself, but we don't need to make MDX components for these because they're available directly from Starlight and Aster Editor supports that. We should also add in one or two of our own MDX components so that we can show them working together. a page with `hero`, a page with a long heading structure
- a second collection, e.g. a `blog`, to check a Starlight site that isn't only docs. We may also want to include some third collection, perhaps a JSON one that's used as a reference, you know, I don't know, authors or I don't know, we should look online and see what's normal in starlight sites here?
- Perhaps an extended `docs` schema (Starlight's `docsSchema({ extend })`)?

#### `kitchen-sink`

For agents. Lorem ipsum is fine except where screenshots need realistic content. In reality this is likely to be a mixture of like Lorimipsum dummy stuff and written text. An `AGENTS.md` at the root, and files named for what they test, each opening with a short note on what it's for.

Start from the reworked `dummy`, with most of its CSS and layout removed. It must still run under `astro dev` and render at least a home page without errors (warnings are fine, e.g. from the schemaless collection), but nobody needs to browse it like a real site. The bullets below are a starting point: the detailed collections and schemas get designed in the content phase, after `dummy`, since building that will throw up more ideas.

- `fields`: one field of every type and control: strings with min/max, enums, numbers with bounds, booleans, dates, `image()`, arrays of strings/numbers/images, references (single and array), defaults, `.describe()` text, nullable and nullish shapes, Zod 4 shapes (literal unions, tuples, discriminated unions, records)
- `nested`: nested objects several levels deep, objects containing images and arrays
- `markdown`: a file covering all Markdown syntax; a code-heavy file; a deep-heading file for focus mode and heading navigation; a long file for scrolling; a file of links; an MDX file using every component
- `copyedit`: well-written text full of spelling, grammar and style mistakes
- `frontmatter`: unusual frontmatter: comments, odd quoting, unknown keys, empty frontmatter, none at all, a BOM, CRLF
- collections that sort differently: dated, undated, timestamp file names, dates in file names only
- a schemaless collection, a `file()` collection and a simple custom loader
- MDX components covering each prop kind and framework pattern (today's dummy set)

#### `loaders` and `unusual-structure`

- **The rule:** nothing in `test-projects/` is used by automated tests; everything tests use lives in `test-data/`.
- `loaders` moves to `test-data/loaders` unchanged, since the Rust tests read it (`finds_unreadable_loaders_files_in_the_data_store` scans the whole project: config, files and data store). It can still be opened in AE from there when needed. Whether it gets renamed, or expanded into the one site for testing how AE reads a project's config, data store and `.astro/` output, is for the automated tests review (Area 2). The plain-file corpora (frontmatter, MDX components) stay separate from it: they come from many sites with different schemas and imports we don't install, so they couldn't build inside one site.
- So the odd loaders can still be tried in the UI, one or two of them go into `unusual-structure`, and a simple custom loader into `kitchen-sink`.
- `unusual-structure` keeps its name, with `personal-site`'s settings cases folded in. Settings live in AE's app data, so trying them is still done by hand. Its collections:
  - kept: `posts` (outside `src/content`, undetected draft field `unpublished`, `_idea.md` left out; now also dated file names and an `author` reference), `field-notes` (quoted key, `new URL()` base, array pattern with exclusions), `guides` (pattern prefix on a shared base, MDX only; now also uses a second components folder, `src/components/docs`), `projects` (folder per entry; now also an image next to `index.md`), `feed` (unreadable loader whose files are where AE guesses)
  - from `personal-site`: `journal` (no field AE can guess: `name`, `summary`, `created`, `hidden`; title-only file names; a top-level-only pattern leaving `archive/` out), `bookmarks` (API loader, no files), `authors` (`file()` JSON, referenced from `posts`) and `links` (glob of YAML)
  - from `loaders`: `talks` (a custom loader in `src/loaders` on a folder outside `src`, found through the data store)
  - new: `scrapbook`, a custom loader that reads its files itself and stores entries without file paths, so AE can't find them from the config or the store and its folder has to be chosen by hand
  - `personal-site`'s `docs` is dropped: `guides` and `projects` now cover it
  - an ICO favicon, and a home page listing every collection with a page per entry, so `astro build` checks the whole site

#### `version-*`

Flat, alongside the other projects, and treated like them. The same small site in each: one collection with a representative schema (strings, a date, an image, a reference, a nested object, nullable fields), a `file()` collection and an MDX file with one component. Close enough to compare what AE reads and the generated `.astro/` files across versions.

- `version-astro-5`, `version-astro-6`: exact versions and a committed lockfile, README says never upgrade
- `version-astro-7`: tracks the current major. When Astro 8 comes out, freeze a copy as `version-astro-7`, and the tracking one becomes `version-astro-8`
- No Astro 4: AE only claims Astro 5+
- `version-starlight-astro-5`: a basic Starlight site on the last Starlight release for Astro 5, frozen

Every test project commits its `bun.lock` (they're gitignored today, so every install resolves afresh). The frozen projects need it most, but it makes every install reproducible.

#### External copies and git history

**What `make-git-test-repos.sh` builds today** (in `~/dev/temp-git-repos-for-ae-testing/`, written alongside the Git tab and only changed since for the 1.2.0 website):

| Repo                | From          | Setup                                                                                                                                                                                                                        | Why                                                                                                                      |
| ------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `demo-project`      | demo          | Own identity (Alex Morgan), no signing or hooks. Four commits over 60 days, pushed to a bare remote, one unpushed commit. Uncommitted: the Lisbon article with two new images inserted plus an unused one, a notes edit, and a new draft with spelling mistakes | Website screenshots of the Git tab, Project Settings and Copyedit. Has a `demo` mode that rebuilds only this repo |
| `blog`              | dummy         | Commits by "me" and Sam over 30 days, including a `git mv` rename. Pushed, then one unpushed commit and one uncommitted edit                                                                                                  | The happy path: history, authors, a rename, ahead of the remote, a change to commit                                      |
| `blog-collaborator` | clone of blog | A second clone of `blog`'s remote with Sam's identity                                                                                                                                                                        | Playing another writer: push from here, then `blog` is behind, its push is rejected, and pull is needed                  |
| `monorepo`          | starlight     | Starlight in `docs/` of a workspace with `packages/widget`. Hooks: `pre-commit` strips trailing whitespace and re-stages, `pre-push` refuses while `.block-push` exists. Someone's staged and unstaged work outside `docs/`, and a staged `docs/astro.config.mjs` | A site below the repo root; commits leaving unrelated staged work alone; hooks that change files or refuse a push |
| `ignored-site`      | dummy         | A parent repo whose `.gitignore` ignores `site/`                                                                                                                                                                             | The Git tab saying the site isn't in a repository                                                                         |
| `no-repo`           | dummy         | No git                                                                                                                                                                                                                       | No repository at all                                                                                                     |
| `submodule-parent`  | dummy         | A parent repo with the site as a submodule in `site/` (backed by a bare remote)                                                                                                                                              | Submodules, and detached HEAD (`checkout --detach` it)                                                                   |

Everything but `demo-project` gets `bun install`. The Rust tests (`git::test_repos`) already cover a site in a subfolder, no repository, submodules, detached HEAD, a hook that reformats and re-stages, and a hook that refuses.

**The new tool:** one command copies any test project to `~/dev/temp-external-test-projects-for-astro-editor/<name>` and runs `bun install`. By default it then runs `git init`, makes the project's history and pushes to a bare remote in `remotes/` (so pushing works offline). `--no-git` skips git, which covers the no-repo case for any project. Re-running replaces that one copy and its remote.

- A project's history comes from `.git-history.sh` in the project (left out of every copy), run inside the copy with helpers: commit as "me" or Sam on a given number of days ago, push and set the upstream, and commit as Sam straight to the remote (through a throwaway clone) so the copy falls behind. Without one, the project gets a single initial commit, pushed.
- Setup commits are never signed and never run the user's hooks, as today.
- The external folder is writable from the sandbox today under its old name (`.claude/settings.json`). Danny renames it there, since agents can't edit that file.

**What each history covers.** The four dropped repos were built to check particular cases while writing the Git tab; most of what they showed fits into the histories we keep:

| Case                                                     | Was in              | Now                                                                                                    |
| -------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------ |
| Own identity, nothing signed, no hooks (Project Settings) | `demo-project`      | `demo`                                                                                                  |
| Ahead of the remote, an entry mid-edit with new images    | `demo-project`      | `demo`                                                                                                  |
| A draft with mistakes for Copyedit                       | `demo-project`      | `demo` content itself, not the history                                                                 |
| Two authors, a rename, an uncommitted edit                | `blog`              | `dummy`                                                                                                 |
| Behind the remote: pull, and a push that's rejected       | `blog-collaborator` | `dummy`: Sam's commit lands on the remote after the copy's last push. Commit in AE, push, get rejected, pull |
| Hooks that reformat and re-stage, or refuse a push         | `monorepo`          | `kitchen-sink`: the history script installs both hooks (`pre-push` refuses while `.block-push` exists)  |
| Someone's unrelated staged and unstaged work              | `monorepo`          | `kitchen-sink`: a staged `astro.config.mjs` edit and an unstaged `README.md` edit, which commits from AE must leave alone |
| A site in a subfolder of a bigger repo                    | `monorepo`          | Not kept. Rust tests cover it; recreate by hand                                                         |
| A site in a folder the parent repo ignores                | `ignored-site`      | Not kept. Recreate by hand                                                                              |
| A submodule; detached HEAD                                | `submodule-parent`  | Not kept. Rust tests cover them; detached HEAD is one `git checkout --detach` in any copy               |
| No repository                                            | `no-repo`           | `--no-git` on any project                                                                               |

`git.md` keeps a short section on recreating the cases that aren't kept, which an agent can do with a few commands when it needs one.

#### Favicons

Every test project gets the same style: a rounded indigo tile (`#3d4a8a`, `rx="7"` on a 32×32 view box) with a white line glyph saying what it is, like `loaders`' plug. Glyphs: a crash-test dummy marker for `dummy`, a tap for `kitchen-sink`, a star for `starlight`, a branching path for `unusual-structure`, the version number for `version-*` (a star and the number for the Starlight one). Previews in `docs/tasks-todo/temporary/favicon-options.html` (option A). `demo` gets a real-looking icon. Keep PNG (`dummy`), ICO (`unusual-structure`) and SVG (the rest). To test "no favicon", agents delete it from a temp copy.

### Setup and the temp folder

- `setup` copies every project in `test-projects/` to `temp-test-projects/` when it's missing, then runs `bun install` and `astro sync` in each copy. It never replaces an existing copy, since Danny may be mid-test; a reset command does that, for all projects or one.
- The `version-*` ones are copied too: copying is cheap, and "everything in `test-projects/` is in `temp-test-projects/`" is an easier rule than an exception.
- Installing everywhere is worth it. bun installs from its cache with copy-on-write clones on APFS, so it's quick and costs little disk, and worktrees are short-lived. AE also reads `node_modules` itself (Starlight's components, and the data store `astro sync` writes to `node_modules/.astro/`), so installed copies behave like real sites.
- Also: `bun install` and `astro sync` in `website/`.

### Decisions

- `dummy` (realistic) and `kitchen-sink` (agents) are separate projects.
- Fixtures go in a root `test-data/`. `personal-site` is merged away.
- No dedicated MDX components site: `kitchen-sink`'s components and `test-data/mdx-components` cover it.
- Include one basic old Starlight site.
- Every project, `demo` included, is copied into the temp folder the same way. `demo` also keeps its scripted git repo, which screenshots and most demos use.
- `demo` is realistic and happy-path only, and covers most of AE's features, not just what the screenshots need. It changes only when a new feature has nothing in it to show it off.
- Design `dummy` first, then fork `demo` from it once, during this work, to save effort. After that they're separate projects and drift apart as needed.
- `dummy` and `demo` have different subjects, so it's obvious which is open. `dummy` stays close to what it is today, partly based on danny.is's structure but with different content, since it's the one Danny and agents fiddle with most.
- `kitchen-sink` starts from the reworked `dummy` with most CSS removed: runs under `astro dev` and renders a home page, warnings fine. Its detailed collections are designed in the content phase.
- Names: `dummy`, `demo`, `starlight`, `kitchen-sink`, `unusual-structure` (keeps its name), and flat `version-astro-5`-style names alongside the rest, not a subfolder.
- Temp copies go in `temp-test-projects/`; external copies in `~/dev/temp-external-test-projects-for-astro-editor/`.
- One general tool makes external copies of any test project, optionally as a git repo with history from a script in the project.
- Leave the dev app's project opening exactly as it is (it reopens the last project, which Danny needs to be able to test).
- Ignore the empty `.claude/` folders: Claude Code creates them, and empty folders never get committed.
- Every test project commits its `bun.lock`.
- `bun run app open-project` with no path, and `app reset`, use `temp-test-projects/kitchen-sink`, the agents' project.
- Drop the `blog-collaborator`, `monorepo`, `ignored-site` and `submodule-parent` repos. The `demo`, `dummy` and `kitchen-sink` histories cover most of what they tested (table above).
- Nothing in `test-projects/` is used by automated tests; everything tests use lives in `test-data/`. `loaders` moves there unchanged, and the MDX components test gets its own copy of today's dummy components there. A few of the odd loaders go into `unusual-structure` and `kitchen-sink` for the UI.
- Phase 2 moves fixtures mechanically. Judgements about the tests themselves (what `loaders` becomes, where the HEIC image lives, which tests stay) belong to Area 2.
- Build the new projects in a fresh `test-projects/` (copying from `test/` where a project starts from an old one), and delete `test/` at the end. `test-data/` is a plain move.
- Work on a branch, which may be merged locally.

## Area 2: Automated tests

A review of the automated tests on both sides (Vitest and Rust) with a test engineer's mindset. We've never looked at the suite as a whole: most tests were added while building the features they cover, sometimes to check an implementation against a large corpus of realistic data, which doesn't automatically make them good regression tests. This is separate from the test projects, which are for using the app by hand.

Today: about 1,185 Vitest tests in 101 files and 482 Rust tests, 5 of them `#[ignore]`d.

### Goals

- **Inventory:** the levels and kinds of test we have (unit tests next to their source, `__tests__/` integration tests, the `scripts/` tests, Rust module tests, corpus and snapshot tests such as `values.txt` and `blocks.txt`, the git tests against real repos, ignored tests run by hand) and how fixtures are done in each (`src/test/fixtures.ts`, `tempfile`, `test-data/`, the global mocks).
- **Value:** find tests that are very unlikely to catch a regression (testing a mock, restating the implementation, duplicates across levels) and slim them down.
- **Fragility:** tests depending on the date or timezone, real timers, the filesystem, ordering, data that may change, or global mocks a test can pass against unnoticed; circular dependencies between tests and setup.
- **`test-data/`:** keep it a top-level home for realistic corpora (frontmatter, MDX imports, MDX components), since running regressions against a wide corpus of real data is valuable and any level of test can use it. Decide:
  - what `loaders` becomes: renamed and perhaps expanded into the one Astro site for testing how AE reads a project's config, data store and `.astro/` output, or partly replaced by smaller tests
  - whether `images/photo.heic` moves next to the Rust tests that use it. All three (`converts_a_heic_photo` in `heic.rs`, and the add and paste tests in `commands/files.rs`) are `#[ignore]`d because sandboxes block macOS's HEVC decoder, so neither `check:all` nor CI runs them
- **Output:** a slimmer, perhaps reorganised suite, and clear rules in `testing.md` for what to test at which level and how to do fixtures.

Independent reviewers (one for the TypeScript side, one for Rust), reading the tests without our framing, are a good fit for the first pass. Then we go through what they find together.

### Decisions

(To fill in.)

## Area 3: `scripts/`, package.json and developer CLI

### Goals

- **Review each script**: how and where it's used, what it's for, and whether we still need it. Then review them together, in case some combine into a more coherent interface. Some must stay callable as they are (CI, `wt`); some are Danny's (prepare-release); many are for agents.
- **Consider an internal CLI**, built more properly in the spirit of `bun run app`, possibly including Danny-only commands like prepare-release.
- **Make maintenance easier.** Dependency updates (main app and every test site) happen often. Today the `deps-update` skill drives them; tooling could run the checks across the app and all test sites, so agents at least see what needs doing. Updating test sites should be fairly mechanical, but needs the same care as the app.
- **Worktree workflow.** Danny wants one command that takes a branch name, fetches `origin/main` in the main repo and branches from that (not from whatever the main checkout has checked out), runs `wt switch -c <branch>`, and then just `cd`s to `../astro-editor.<branch>` rather than starting Claude, so he can split the terminal, open his editor, start the dev server and Claude himself. Also: easily see existing worktrees from the main checkout, which have uncommitted changes or unpushed commits, and remove them when done. The aim is to fire up many sessions quickly and clean them up once their PRs are open. This may become a cross-project tool later, but not now.
  - worktrunk may already cover most of this: `wt switch -c <branch> --base <base>` takes a base, `wt switch` changes directory with its shell integration, `wt list` shows worktrees and their status, and `wt remove` removes one. Check what's missing before building anything (perhaps just a fetch hook and an alias).
- **`setup` does everything a new worktree needs.** Today Danny has had to do these by hand: `bun install` in `website/` and in the test projects, `astro sync` in `website/`, and copying the test projects into their temp folder. Possibly other small things.
- **Rationalise package.json scripts.** Check how often agents use each (from session transcripts), and look at naming. Clear out any that aren't useful, but keep the useful ones: agents know about them.

### Open questions

- A single internal CLI, or keep `bun run app` for the app and add separate scripts?
- Should the `.js` release scripts become `.ts` run with bun, like the rest?
- Does the worktree helper live in this repo, in worktrunk config, or in Danny's dotfiles?
- What should the deps tooling do: report only, or also apply mechanical updates to the test sites?

### Decisions

(To fill in.)

## Area 4: Developer docs, READMEs, AGENTS.md and CLAUDE.md

- Review the READMEs, developer docs and agent-facing files (`AGENTS.md`, `CLAUDE.md`, skills, `website/AGENTS.md`). They were rewritten and got into a good place around late October; since then Claude has been adding to them.
- Check each file's git history for additions from about the last month and judge whether each still belongs.
- Make sure they're still effective, not too large, and free of needless content. Several developer docs are important for humans and agents alike; make sure none has bloated.
- Update everything that Areas 1 and 2 change.

### Decisions

(To fill in.)

## Area 5: General slim-down

We did a pass when we moved to the newer tooling. This is a broader look at everything that isn't code:

- files we no longer need
- config files that can shrink because the defaults now cover them
- anything that doesn't help anywhere

What stays should be either necessary for the app, helpful for working with AI and maintaining it, or necessary for an open source project like this. Likely done as a review with recommendations, then decided interactively.

### Decisions

(To fill in.)

## Phases

Work on the `dev-tooling-review` branch. Run `bun run check:all` at the end of each phase.

### Phase 1: Plan the test projects

- [x] Settle the projects, their names and purposes (Area 1 Decisions)
- [x] Settle the temp folder, external copies, git histories and setup behaviour
- [x] Agree the phases below

### Phase 2: Fixtures and tooling

Mechanical, and done before any content work so later diffs stay readable. `test/` and the old commands keep working until phase 3 finishes.

- [x] Move the fixtures with `git mv`: `test/frontmatter`, `test/mdx-imports`, `test/mdx-components`, `test/images` and `test/loaders` to `test-data/`
- [x] Copy `test/dummy-astro-project/src/components/mdx/` into `test-data/mdx-components/` (e.g. `handwritten/`), point `reads_test_project_components` at it, rename the test to match, and add it to that folder's README
- [x] Update every path to the fixtures: the Rust tests and comments (`../test/…`, including the `data_store.rs` and `collections.rs` tests that read `loaders`), the `Cargo.toml` comment, the fixtures' own READMEs and `astro-values.mjs` usage, and the dev docs that name them
- [x] `test-data/README.md`: what's in it, and that automated tests use it (so changes can fail them)
- [x] Create `test-projects/` with a short README listing the projects and the rules (every project runs; `temp-test-projects/` is where you work; no automated test uses them)
- [x] Commit `test-data/loaders/bun.lock`. The `test/*/bun.lock` ignore rule stays until `test/` is deleted; the new projects commit theirs as they're built (phase 3), and the `mdx-imports/sites` never install, so need none
- [x] Make tsconfig, Vitest, Vite's watcher, Oxlint, Oxfmt, jscpd and knip ignore `test-projects/`, `temp-test-projects/` and `test-data/` the way they ignore `test/` today. Leave the old paths in for now. (tsconfig and knip only look at `src/` and `scripts/`, so they need nothing.)
- [x] Temp copies (`scripts/test-projects.ts`, `bun run test-projects reset|missing`; replaces `reset:testprojects`, which deleted the whole folder): one command copies every project in `test-projects/` (or one named project) to `temp-test-projects/`, without `node_modules` or `.git-history.sh`, then runs `bun install` and `astro sync` in each. Clear out the old `temp-test-projects/` first, since it holds copies from `test/`
- [x] `setup`: create any missing temp copies through that command, never replacing existing ones; `bun install` and `astro sync` in `website/`
- [x] External copies (`bun run test-projects external <name> [--no-git]`, helpers in `scripts/git-history.sh`; `make-git-test-repos.sh` stays until the switch-over, since screenshots still use its demo repo): one command copies a project to `~/dev/temp-external-test-projects-for-astro-editor/<name>`, installs it, and unless `--no-git`, runs `git init`, the project's `.git-history.sh` (or one initial commit) and pushes to a bare remote. Helpers for commits as me or Sam on a given day, pushing, and a commit straight to the remote. Port `make-git-test-repos.sh`'s safety settings (`GIT_CEILING_DIRECTORIES`, no signing, no hooks, the root path check)
- [x] Danny: rename the external folder in `.claude/settings.json`'s sandbox write list

Where these commands live (scripts, `bun run app`, a new CLI) is phase 5's question. For now they go wherever's simplest, as plain scripts with package.json entries.

### Phase 3: Build the test projects

Each project is done when it has: a short README saying what it's for; a favicon in the shared test-project style (except `demo`); a committed `bun.lock`; committed `.astro/` output from `astro sync`; a clean `astro build`; and it opens and works in the dev app from its temp copy.

- [x] **Favicon style:** design the shared frame and colour once, before the first project (option A, indigo tile)
- [x] **`unusual-structure`:** copy from `test/`, fold in `personal-site`'s settings cases and one or two of `loaders`' odd loaders, perhaps make it more unusual
- [x] **`dummy`:** design the content with Danny, then build it (layout and CSS, routing, MDX components, realistic files for focus mode, code, Copyedit and Markdown). `.git-history.sh`: two authors, a rename, an uncommitted edit, and a commit by Sam on the remote that the copy doesn't have
- [x] **`demo`:** copy from `dummy` with its own name, site title and favicon
- [ ] **`demo`:** build the site and content agreed above, a showcase for each feature. `.git-history.sh`: today's `demo-project` history
- [ ] **`demo` screenshots:** point `app-shots.ts` at the new external copy, decide with Danny which shots to add (and whether each comes in light and dark), retake them, and review the website's images
- [ ] **`kitchen-sink`:** design the collections with Danny, starting from `dummy` with most CSS removed. `AGENTS.md`, files named for what they test. `.git-history.sh`: the two hooks and someone's unrelated staged and unstaged work
- [ ] **`starlight`:** fresh from the official template, then the content in the plan above
- [ ] **`version-*`:** build the shared small site on the current Astro as `version-astro-7`, then copy it to `version-astro-5` and `version-astro-6` and downgrade each with exact versions; `version-starlight-astro-5` from the Starlight template of that era. READMEs say which never get upgraded
- [ ] **Switch over:** `app open-project` and `app reset` use `temp-test-projects/kitchen-sink`; remove `reset:testdata`, `reset:testprojects`, `make-git-test-repos.sh` and every `temp-dummy-astro-project` reference in config; update `AGENTS.md`, `CONTRIBUTING.md`, `testing.md`, `git.md` (including recreating the dropped git cases by hand), `agent-tooling.md`, `mdx-components.md`, `schema-system.md`, the `app-control` and `deps-update` skills, and `website/video/README.md`.
- [ ] Delete `test/`, and the old `temp-dummy-astro-project/` and `~/dev/temp-git-repos-for-ae-testing/` (ask Danny first). Update any of our tooling config like oxlint and oxfmt etc to remove any now unnececarry references to `test/` and any other old paths.

### Phase 4: Automated tests

Area 2. To plan when we get here.

### Phase 5: Scripts and tooling

Area 3. To plan when we get here.

### Phase 6: Docs review

Area 4. To plan when we get here.

### Phase 7: Slim-down

Area 5. To plan when we get here.
