# Scripts, package.json and developer CLI

A review of `scripts/`, the package.json scripts and the developer workflow around them, including worktrees and dependency updates.

**How we work:** much of this needs Danny's input. Discuss the options, settle the approach and write it into this doc **before** doing the work. Commit only when Danny asks.

## Where we are

`scripts/` holds about 5,000 lines, more than half of it `bun run app`.

| Script                                              | Lines | Run by                                         | What                                                                   |
| --------------------------------------------------- | ----- | ---------------------------------------------- | ---------------------------------------------------------------------- |
| `app.ts`                                            | 988   | Agents and Danny: `bun run app`                | The CLI, the bridge client, and the `shots` runner (about 330 lines)   |
| `app-shots.ts`                                      | 1,048 | `app.ts`                                       | The website's shot list, plus framing, cropping and contact sheets     |
| `app-logs.ts`, `app-diff.ts`                        | 450   | `app.ts`                                       | `app logs` and `app diff`                                              |
| `test-projects.ts`, `git-history.sh`                | 240   | `bun run test-projects`, `setup`, `app`        | Temp and external copies of the test projects; also exports `run` and `exists` that `setup` uses |
| `dev-slot.ts`                                       | 150   | `setup.ts`, `app.ts`, `test-projects.ts`, `tauri-dev.sh` | Dev slots for worktrees                                      |
| `setup.ts`                                          | 127   | `bun run setup`, worktrunk's `pre-start`       | Install (app and website, then the website's `astro sync`), missing temp copies, `docs/tasks-todo/temporary`; in a worktree, a slot and clones of `src-tauri/target` and `.serena` |
| `tauri-dev.sh`                                      | 25    | `bun run tauri:dev`                            | Dev app with the slot's identity, log capture                          |
| `react-compiler-check.ts`                           | 78    | `check:all`                                    | Fails if the React Compiler skips a component                          |
| `generate-icons.ts`                                 | 263   | Danny: `bun run generate-icons`                | Every copy of the app icon from `icons/` (needs Xcode, no sandbox)     |
| `prepare-release.js`, `test-build.js`               | 370   | Danny: `bun run prepare-release`, `test-build` | Releases. Run with `node`, unlike the rest; each has its own `askQuestion` |
| `release-version.js`                                | 124   | The two above, and `release.yml` (with `bun`)  | Version helpers                                                        |
| `starlight-components/generate.ts`, `overrides.ts`  | 640   | By hand: `bun scripts/starlight-components/generate.ts` | The bundled Starlight component list                          |

Tests for `app-diff`, `app-logs`, `app-shots`, `dev-slot` and `release-version` run in Vitest. `website/scripts/` has its own (`compose-images.mjs`, `generate-release-pages.ts`), and `website/` its own package scripts.

**`scripts/` is formatted but isn't typechecked or linted.** `tsconfig.json` includes only `src`, `tsconfig.node.json` only the two configs, and `.oxlintrc.json` ignores `scripts/**`. There's no `@types/bun`. A trial typecheck with Node's types found 113 errors: 76 in the Starlight generator, which uses TypeScript 6's JS API (TypeScript 7 has none; the script installs 6 into `node_modules/.cache`), 28 from the missing Bun types, and about ten real ones (`app.ts:909`, `test-projects.ts:160`, an unused import and unchecked indexing in `generate-icons.ts`, an implicit `any` in `setup.ts`, and `@babel/core` and the `.js` release helpers having no types).

**package.json has 34 scripts.** `dev` and `build` are Tauri's `beforeDevCommand` and `beforeBuildCommand`, and CI's frontend job runs `build`. Use by agents, from 182 session transcripts (including subagents) since 2026-10-16:

| Script | Uses | | Script | Uses |
| --- | --- | --- | --- | --- |
| `app` | 5,098 | | `ast:lint` | 36 |
| `check:all` | 439 | | `compiler:check` | 33 |
| `typecheck` | 297 | | `knip` | 22 (the hygiene skill) |
| `test:run` | 129 | | `tauri:dev` | 12 (in docs; agents never run it) |
| `lint` | 126 | | `test` (watch) | 11 |
| `build` | 107 (about 40 in `website/` or test projects) | | `setup` | 10 |
| `fix:all` | 104 | | `rust:test`, `rust:clippy` | 5 each |
| `test-projects` | 57 | | `generate-icons`, `rust:fmt`, `tauri:build` | 2–3 each |
| `format`, `format:check` | 51 each | | `jscpd` | 1 |

Never used: `preview`, `test:coverage`, `tauri:check`, `test:all`, and directly `lint:fix`, `ast:fix`, `rust:clippy:fix` (`fix:all` runs them). `prepare-release` and `test-build` are Danny's and run by hand. `preview` came with the `npm create tauri` scaffold: it serves the built frontend in a browser, where none of the Tauri APIs exist. `tauri:check` and `test:all` are subsets of `check:all`.

`bun run <name>` runs a `pre<name>` script first, as npm does, so a script can't be called `prerelease` alongside `release`.

Within `app`: `eval` 964, `click` 467, `tree` 432, `key` 376, `state` 331, `shot` 313, `open` 303, `run` 279, `logs` 278, `status` 218, `open-project` 197, `reload` 121, `shots` 102, `fill` 89, `reset` 86, `styleguide` 77, `type` 62, `diff` 52, `resize` 28, `goto` 14, `cursor` 1. Most `eval`s are debugging that no command could anticipate: measuring layout and scroll positions, reading the CodeMirror view, waiting with `setTimeout`.

**`check:all`** runs nine steps in sequence and takes about 22s warm (Vitest 9s, `cargo test` 7s, the rest 0–2s each). It stops at the first failure. `cargo test` prints about 360 lines, one per test. Agents usually redirect it to a log and grep.

**Worktrees.** `.config/wt.toml` runs `setup` as worktrunk's `pre-start` hook. README and `CONTRIBUTING.md` show `wt switch -c <branch> -x claude`. What worktrunk 0.83 already does:

- `wt switch -c <branch> --base origin/main` branches from the remote. Its default base is the local default branch, and nothing fetches first. A branch based on `origin/main` gets no upstream, since the names differ. There's no config setting for a default base, but an alias (`[aliases]` in user or project config) can fetch and then switch, and `wt switch` called from an alias still changes the shell's directory.
- `wt list` shows uncommitted changes, commits ahead of and behind main, and unpushed commits, and dims worktrees that are safe to remove. It spots squash-merged branches too. `wt list --full` adds CI and PR status. `wt switch` with no branch opens a picker with diffs, and Alt-x removes the selected worktree.
- `wt remove` deletes the branch only if it's merged (squash merges included). `wt step prune` removes every merged worktree older than a day. `--reap` stops processes running in the worktree, but not ones attached to a terminal, such as a `tauri:dev` started by hand.
- `wt step copy-ignored` was considered when worktrees were set up and left out, so that `setup` doesn't depend on worktrunk.

**Leftovers:** `.claude/settings.local.json` still allows writing to `~/dev/temp-git-repos-for-ae-testing`, which task 1 deleted. README's quick start says `setup` "creates a test Astro project".

**Dependencies:** `bun outdated` takes about 0.3s per project. The test projects that track the current Astro are out of step with each other: `version-astro-7` is on `^7.4.14`, while the rest and `test-data/project-scan` are on `^7.4.13`. The frozen ones (`version-astro-5`, `-5-legacy`, `-6`, `version-starlight-astro-5`) pin exact versions, and the `deps-update` skill lists them by name. Every test project and `test-data/project-scan` commits what `astro sync` writes to `.astro/` (the collection schemas and type files). Only `project-scan` commits `.astro/data-store.json`, which only `astro dev` writes there.

## Goals

- **Review each script**: how and where it's used, what it's for, and whether we still need it. Then review them together, in case some combine into a more coherent interface. Some must stay callable as they are (CI, `wt`); some are Danny's (prepare-release); many are for agents. Task 1 put the test project commands wherever was simplest; where they belong is this task's question.
- **Consider an internal CLI**, built more properly in the spirit of `bun run app`, possibly including Danny-only commands like prepare-release.
- **Make maintenance easier.** Dependency updates (the app and every test project) happen often. Today the `deps-update` skill drives them; tooling could run the checks across the app and all test projects, so agents at least see what needs doing. Updating test projects should be fairly mechanical, but needs the same care as the app. The frozen `version-*` projects are never upgraded.
- **Worktree workflow.** Danny wants one command that takes a branch name, fetches `origin/main` in the main repo and branches from that (not from whatever the main checkout has checked out), runs `wt switch -c <branch>`, and then just `cd`s to `../astro-editor.<branch>` rather than starting Claude, so he can split the terminal, open his editor, start the dev server and Claude himself. Also: easily see existing worktrees from the main checkout, which have uncommitted changes or unpushed commits, and remove them when done. The aim is to fire up many sessions quickly and clean them up once their PRs are open. This may become a cross-project tool later, but not now.
  - worktrunk may already cover most of this: `wt switch -c <branch> --base <base>` takes a base, `wt switch` changes directory with its shell integration, `wt list` shows worktrees and their status, and `wt remove` removes one. Check what's missing before building anything (perhaps just a fetch hook and an alias).
- **`setup` does everything a new worktree needs.** Task 1 added the test projects' temp copies and `website/`'s install and sync. Check nothing else is still done by hand.
- **Rationalise package.json scripts.** Check how often agents use each, and look at naming. Clear out any that aren't useful, but keep the useful ones: agents know about them.

## Decisions

- **No umbrella CLI.** `bun run <name>` is already the top level. `bun run app` stays the app's CLI and only the app's; the other scripts stay separate.
- **The CLIs behave alike** (`app`, `test-projects`, `deps`, the release scripts, `setup` where it applies): `help` and `--help` print usage, unknown commands and flags are errors, and errors print as `<cli>: <message>` to stderr with exit code 1. They're allowed to differ where there's a reason to, not by accident. `app` already works this way, so the others follow it.
- **`scripts/` gets the same checks as `src/`:** typechecked (with Bun's types) and linted by Oxlint, as well as formatted, wherever that makes sense. The Starlight generator runs on TypeScript 6's API, so it may stay out of the typecheck.
- **`app` becomes a folder,** `scripts/app/` (the CLI, the bridge client, the shots runner, the shot list, images, logs, diff, with their tests). Code more than one CLI uses goes in `scripts/lib/` (running commands, `exists`, the prompt helper, usage and errors). Nothing goes there for a single caller.
- **Release scripts move to `scripts/release/`,** in TypeScript run with bun, sharing one prompt helper. They're Danny's and run by hand. Names: `bun run prepare-release` stays, since preparing is what it does (CI does the releasing), and `test-build` becomes `bun run prerelease`, since it makes a prerelease on GitHub. The docs and comments call those "prereleases" rather than "test builds". There must be no `release` script, or bun would run `prerelease` before it. The `-test.N` tag suffix stays unless we decide otherwise: `release.yml` and the version helpers read it.
- **`check:all` stays as it is.** It takes about 22s, its output is predictable, and agents can grep a log of it.
- **package.json:** remove `preview`, `tauri:check`, `test:all` and `test:coverage`, with `@vitest/coverage-v8`, Vitest's coverage config and the `coverage/` ignore. An agent that wants coverage can run it directly.
- **Worktrees: worktrunk does it.** Danny adds an alias to his user worktrunk config (it works in any repo): `new = "git fetch origin {{ default_branch }} && wt switch --create {{ args }} --base origin/{{ default_branch }}"`. Then `wt list` shows them, and `wt remove` and `wt step prune` clean up. The repo's docs stop suggesting `-x claude`.
- **`setup` stays as it is.** Creating a worktree is quick, and a few minutes would be fine anyway.
- **Test-project settings per dev slot: deferred.** A settings file per test project could make the dev app behave differently from a user's, and newer work on `main` touches local config files. New slots keep applying settings with `app eval` as the READMEs say.
- **Deps tooling** (`scripts/deps.ts`):
  - `bun run deps` reports what's outdated across the app, every Astro site that isn't frozen (`test-projects/` and `test-data/project-scan`), `website/` and Cargo. It's read-only and should be quick to take in: one section per project, majors marked, up-to-date and frozen projects listed on one line each, versions that differ between the sites called out, and any nested `@codemirror/*` or `@lezer/*` copies in the lockfile flagged.
  - `bun run deps update-sites` updates every non-frozen Astro site to the same versions, then runs `astro sync` and `astro build` in each, and briefly `astro dev` where `.astro/data-store.json` is committed, so every committed generated file is current. It ends by listing what changed. It stops at a new Astro major: the skill freezes the old `version-astro-<n>` first. Reviewing changes, snapshots and `test-projects reset` stay with the `deps-update` skill.
  - The list of frozen projects lives in one place in the scripts, and the skill points to it.
- **Leftovers** (Phase 7): README's `setup` wording, the stale `temp-git-repos-for-ae-testing` path in `.claude/settings.local.json` (Danny's file; the sandbox can't write it), and the version drift between the tracking test projects, which `update-sites` fixes.

## Phases

### Phase 1: Review and decide

- [x] Review the scripts and package.json scripts (with usage from session transcripts), and the worktree workflow against what worktrunk already does
- [x] Settle the open questions with Danny and record the decisions here

### Phase 2: Check `scripts/`, and trim package.json

- [x] Add `@types/bun`, and typecheck `scripts/` as part of `typecheck`, with `scripts/tsconfig.json`. `src` now loads only Node's global types, so Bun's don't leak into the app. The scripts' config has DOM, JSX and the `@/` paths, because `app` and the shot list import the agent bridge's and the bindings' types from `src`. The Starlight generator stays out: it uses TypeScript 6's API, which TypeScript 7 has no types for
- [x] Stop Oxlint ignoring `scripts/**`. The Starlight generator turns off the `no-unsafe-*` rules for the same reason
- [x] Fix what they found: `--source` in `app logs` (now `parseSource`, like `parseLevel`), an unused import and unchecked gradient stops in `generate-icons`, a typed `tauri.conf.json` there, an argument in `test-projects`, the ANSI regex in `app-logs`, the Zod shape in the Starlight generator, and `@types/babel__core` for the compiler check
- [x] Remove `preview`, `tauri:check`, `test:all`, `test:coverage`, `@vitest/coverage-v8`, Vitest's coverage config and the `coverage/` ignore
- [x] `check:all` passes, and knip shows nothing new

### Phase 3: `scripts/app/`, `scripts/lib/` and one way of behaving

- [x] Move `app.ts`, `app-shots.ts`, `app-logs.ts`, `app-diff.ts` and their tests into `scripts/app/`: `cli.ts` (usage, flags and the commands), `bridge.ts` (calling the bridge and the page API), `shots.ts` (`shot`, `styleguide` and the listed shots), `shot-list.ts`, `images.ts` (framing and contact sheets), `logs.ts` and `diff.ts`. The package script stays `bun run app`
- [x] `scripts/lib/`: `cli.ts` (the conventions: `runCommands` and `runScript`, flag checking, `print`), `files.ts` (`root`, `exists`, `run`), `dev-slot.ts`, and `test-projects.ts` with `git-history.sh` (the copies, which `app`, `setup` and the `test-projects` CLI use)
- [x] `test-projects` and `setup` use the same runner: `help`, strict flags, `<cli>: <message>` errors. `setup --help` no longer runs setup. Hidden folders in `test-projects/` (Claude Code leaves a `.claude` there) are no longer taken for projects, which broke `missing` and so `setup`
- [x] Fix the paths that would otherwise be wrong: knip's entries, `tauri-dev.sh`, comments, `agent-tooling.md`, `testing.md`, `git.md` and the `app-control` skill
- [x] Check the commands against the running dev app, errors included. `shots main-demo-image` comes out byte for byte the same with the old scripts and the new. (Both differ from the committed image in the cover image and its alt field, so the website's shots are due a retake)

### Phase 4: Release scripts

- [x] Move `prepare-release.js`, `test-build.js` and `release-version.js` (and its test) to `scripts/release/` as TypeScript: `prepare-release.ts`, `prerelease.ts` and `version.ts`. `ask` and `confirm` are in `scripts/lib/cli.ts` (readline: Bun's own `prompt` and `confirm` misread piped input), and commands go through `lib/`'s `run` and `dev-slot`'s `git`
- [x] Rename `test-build` to `prerelease` (and `nextTestVersion` to `nextPrereleaseVersion`), and "test build" to "prerelease" in `releases.md`, AGENTS.md, `release.yml` (comments, step and job names, env and matrix keys) and `publish-release-notes.yml`'s comment. The GitHub release's name is now "Prerelease 1.2.2-test.1 (branch)". `prerelease` checks for the `publish-prerelease` job, so it tells a branch from before this change to rebase onto main
- [x] Keep the `-test.N` tag suffix and the app's "Test build" title bar pill: they're what testers see, and "test" describes them well
- [x] Tidy: the scripts use `runScript`, so `help`, strict flags and `<cli>: <message>` errors; failures throw instead of printing and exiting; `prepare-release`'s git commands are listed once and run from the same list; `run` now passes the terminal's input through, which git needs for the GPG passphrase
- [x] Point `release.yml` at `scripts/release/version.ts` (run with bun, as before)
- [x] Remove the `scripts/*.js` Oxlint ignore and the `release-version.test.ts` exclude, so the release scripts are checked like the rest. knip has them as entries
- [x] Verify: the version tests pass; `version.ts` sets all three files (and the WiX version) and refuses no version; `remoteTags` reads GitHub's 62 tags (next prerelease 1.2.2-test.1); `prepare-release` stops when told not to release from a branch; `prerelease` refuses a dirty tree; both reject unknown flags. Danny checks the next real release and prerelease, since nothing past the first prompt can run without tagging

### Phase 5: Deps tooling

- [x] `scripts/deps.ts` with `bun run deps` (the report) and `bun run deps update-sites`, as decided above. The report runs `bun outdated` for the app, the website and the sites that aren't frozen, and `cargo update --dry-run --verbose` for the app's direct crates (`cargo outdated` can't run in the sandbox), all at once. It also lists ranges that differ between the sites and nested CodeMirror or Lezer copies. `update-sites` runs `bun update`, `astro sync` and `astro build` in each site, then `astro dev` in `project-scan` until it has rewritten the data store. With `--latest` it refuses to start when a new Astro major is out. The parsing and formatting have tests
- [x] Every bun command in it passes the root `bunfig.toml` as an absolute `--config=`, since bun reads the minimum release age only from the folder it runs in
- [x] `astro dev` runs with `ASTRO_DEV_BACKGROUND=0`: when Astro thinks an agent started it, it runs the server in the background and writes a JSON logger into the stored config. The data store also records the port, so `update-sites` refuses to start while 4321 is taken
- [x] The frozen projects listed once, as `FROZEN_PROJECTS` in `scripts/lib/test-projects.ts`. `version-astro-7`'s README says to add it there when Astro 8 comes out
- [x] Run `update-sites` for real: every site is now on Astro 7.4.14, with the same ranges. The data store's only change is the Astro version, and the `project-scan` snapshot is unchanged
- [x] Update the `deps-update` skill to use both commands and point at `FROZEN_PROJECTS`

### Phase 6: Worktrees

- [x] Danny adds the `new` alias to his user worktrunk config (`~/.config/worktrunk/config.toml`)
- [x] README, `CONTRIBUTING.md` and `agent-tooling.md`: `wt switch -c <branch>` without `-x claude`, branching from `origin/main` (`--base origin/main`), and `wt list`, `wt remove` and `wt step prune` for cleaning up. `CONTRIBUTING.md` also gives the `new` alias

### Phase 7: Leftovers and docs

- [x] README's quick start: what `setup` actually does
- [x] Danny removes the stale path from `.claude/settings.local.json`
- [x] Bring the docs in line with everything this task changed: AGENTS.md's "Where things live" describes `scripts/`'s folders and conventions, and its Scripts list and Lezer rule mention `bun run deps`; `testing.md` mentions `update-sites` and `FROZEN_PROJECTS`; `project-scan`'s README says how to regenerate its data store safely; the agent bridge's module comment points at `scripts/app/`. Every `scripts/` path named in the docs, skills and code exists
- [x] `check:all`, then move this doc to `docs/tasks-done/`

**Follow-up:** the website's screenshots are out of date (the demo's cover image and its alt field), so they're due a retake with `bun run app shots`.
