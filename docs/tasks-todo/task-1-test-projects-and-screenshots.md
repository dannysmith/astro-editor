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
- Use the showcase article for the main image, distraction-free, focus mode, typewriter mode and Copyedit. Keep the other shots on the files they use today (listed in `demo`'s README).
- Retake the hand-taken shots that are of AE (focus mode, typewriter mode, the clean editor, the content linker, the image preview, Copyedit highlights, the editor at light, dark and narrow sizes), by adding them to the script where that's practical. Use one new-file type (Markdown or MDX) across every shot, and leave out stray text like "This is some typing" and the personal photo in today's `image-preview-demo`.
- An audit of every screenshot the website uses, with what each depends on, is in `docs/tasks-todo/temporary/website-screenshot-audit.md`.
- Not ours to retake here: the project list (several projects, one missing), unusual Git states, the OG image, the release-note shots (historical), and the VS Code shot, which Danny takes by hand of the same showcase file.

**The website** (`website/`, its own project):

- The home page keeps using the `<Screenshot>` component directly (`src: …`, `darkSrc: …`).
- The docs keep Markdown image syntax. A plugin turns an image whose file name ends in `.screenshot.png` or `.screenshot.jpeg` into a `<Screenshot>`: `![Alt text](../../assets/intro-image.screenshot.png 'Caption')` becomes the component with that alt, the title as an optional caption underneath, and `intro-image.screenshot.dark.png` as `darkSrc` when that file exists. Other images stay plain images.
- To work out: How to do this in the most modern way. This should probably be a Saterri plugin (not remark/rehype?).
- Then move every screenshot on the website to the new pairs, delete the old files, and review the website's images with Danny (where more images would help, and whether any should change).

- [ ] Point the script at `demo`'s external copy, and have it set the project's settings
- [ ] Light and dark for every shot, the new names, the default window size and panel widths, smaller windows for overlays
- [ ] Add the hand-taken shots of AE to the script where practical
- [ ] The website plugin for `.screenshot.` images, with captions and automatic dark variants
- [ ] Take the shots, move the website over to them, delete the old images
- [ ] Review the website's images with Danny
- [ ] Danny retakes the VS Code shot

## Phase 6: `kitchen-sink`

For agents. Lorem ipsum is fine except where screenshots need realistic content; in practice a mix of filler and written text. An `AGENTS.md` at the root, and files named for what they test, each opening with a short note on what it's for. Start from `dummy` with most of its CSS and layout removed: it must still run under `astro dev` and render at least a home page without errors (warnings are fine, e.g. from the schemaless collection), but nobody needs to browse it. Today's `test/dummy-astro-project` test files (`schema-testing-article`, `nullable-schema-test`, `zod4-shapes-test`, `frontmatter-preservation-test` and so on) and its components come here.

We probably want to use our new `dummy` and/or `demo` Project as a starting point here, but we may significantly rework them. 

A starting point, to design in detail with Danny:

- `fields`: one field of every type and control: strings with min/max, enums, numbers with bounds, booleans, dates, `image()`, arrays of strings, numbers and images, references (single and array), defaults, `.describe()` text, nullable and nullish shapes, Zod 4 shapes (literal unions, tuples, discriminated unions, records)
- `nested`: nested objects several levels deep, objects containing images and arrays
- `markdown`: all Markdown syntax; a code-heavy file; deep headings for focus mode and heading navigation; a long file for scrolling; a file of links; an MDX file using every component
- `copyedit`: well-written text full of spelling, grammar and style mistakes
- `frontmatter`: comments, odd quoting, unknown keys, empty frontmatter, none at all, a BOM, CRLF
- collections that sort differently: dated, undated, timestamp file names, dates in file names only
- a schemaless collection, a `file()` collection and a simple custom loader
- MDX components covering each prop kind and framework pattern (today's dummy set)
- a page for every entry, so a missing or wrong import that the component builder added fails `astro build`. Today `test/dummy-astro-project` does this (and `src/pages/components.astro` renders its Astro components), and `mdx-components.md` sends people there to check added imports by hand

- [ ] Design the collections with Danny
- [ ] Build it, with its README, `AGENTS.md` and favicon (a tap)
- [ ] `.git-history.sh`: the two hooks and someone's unrelated staged and unstaged work (a staged `astro.config.mjs` edit and an unstaged `README.md` edit)
- [ ] Mention it in the `app-control` skill, and point `mdx-components.md`'s section on checking added imports at it instead of `temp-dummy-astro-project`

## Phase 7: `starlight`

Fresh from the official Starlight template, then:

- `docs` laid out the way Starlight sites do: sections in folders, `sidebar.order` and numbered file names, a page with `hero`, a page with a long heading structure. Starlight's own components (Tabs, Cards, Asides, Steps) used properly in the site; AE already offers them, so they need no MDX component files. One or two of our own MDX components alongside, to show them working together
- a second collection, such as a `blog`, so it isn't only docs, and perhaps a JSON collection used as a reference (look at what real Starlight sites do, e.g. authors)
- perhaps an extended docs schema (`docsSchema({ extend })`)
- a star favicon in the shared style

- [ ] Agree the content with Danny
- [ ] Build it

## Phase 8: `version-*`

The same small site in each: one collection with a representative schema (strings, a date, an image, a reference, a nested object, nullable fields), a `file()` collection and an MDX file with one component, close enough to compare what AE reads and the generated `.astro/` files across versions. No Astro 4: AE only claims Astro 5+.

- [ ] `version-astro-7` on the current Astro. It tracks the current major: when Astro 8 comes out, freeze a copy as `version-astro-7` and the tracking one becomes `version-astro-8`
- [ ] Copy it to `version-astro-5` and `version-astro-6` and downgrade each with exact versions and a committed lockfile. READMEs say they're never upgraded
- [ ] `version-starlight-astro-5`: a basic Starlight site on the last Starlight release for Astro 5, frozen
- [ ] Favicons: the version number (a star and the number for the Starlight one)

## Phase 9: Wrapping up

- [ ] Switch over: `app open-project` and `app reset` use `temp-test-projects/kitchen-sink`; remove `reset:testdata`, `reset:testprojects`, `make-git-test-repos.sh` and every `temp-dummy-astro-project` reference in config
- [ ] Update the docs that describe test projects: `AGENTS.md`, `CONTRIBUTING.md`, `testing.md`, `git.md` (including how to recreate the git cases that aren't kept), `agent-tooling.md`, `mdx-components.md`, `schema-system.md`, the `app-control` and `deps-update` skills, and `website/video/README.md`
- [ ] Delete `test/`, `temp-dummy-astro-project/` and `~/dev/temp-git-repos-for-ae-testing/` (ask Danny first), and remove the old paths from tooling config (Oxlint, Oxfmt, jscpd, `.gitignore` and so on)
- [ ] Delete the old `task-1-developer-tooling-review.md` once nothing in it is missing from these task docs

## Phase 10: Review and cleaning up

This phase doesn't need to focus much on the actual content of the demo sites, but instead we should use it to take a step back and maybe have some sub-agents do a review of the code that we have written outside our demo sites in this branch for opportunities to simplify and refactor. We should also look over our docs, developer docs, and anywhere else in here for anything which is now incorrect or misleading or overcomplicated. This is really just a final pass before we call this task complete.
