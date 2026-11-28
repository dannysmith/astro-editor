# Scripts, package.json and developer CLI

A review of `scripts/`, the package.json scripts and the developer workflow around them, including worktrees and dependency updates.

**How we work:** much of this needs Danny's input. Discuss the options, settle the approach and write it into this doc **before** doing the work. Commit only when Danny asks.

## Where we are

| Script                                           | Run by                                         | What                                                     |
| ------------------------------------------------ | ---------------------------------------------- | -------------------------------------------------------- |
| `app.ts` (+ `app-diff`, `app-logs`, `app-shots`) | Agents and Danny: `bun run app`                | Drive the dev app, screenshots, logs, website shots      |
| `test-projects.ts`, `git-history.sh`             | `bun run test-projects`, `setup`               | Temp and external copies of the test projects (task 1)   |
| `dev-slot.ts`                                    | `setup.ts`, `app.ts`, `tauri-dev.sh`           | Dev slots for worktrees                                  |
| `setup.ts`                                       | `bun run setup`, worktrunk's `pre-start`       | Install, temp copies, slot, clone the Rust build         |
| `tauri-dev.sh`                                   | `bun run tauri:dev`                            | Dev app with the slot's identity, log capture            |
| `react-compiler-check.ts`                        | `check:all`                                    | Fails if the React Compiler skips a component            |
| `prepare-release.js`, `test-build.js`            | Danny: `bun run prepare-release`, `test-build` | Releases (run with `node`, unlike the rest)              |
| `release-version.js`                             | The two above and `release.yml`                | Version helpers                                          |
| `make-git-test-repos.sh`                         | By hand, outside the sandbox                   | The old git test repos; task 1 removes it                |
| `starlight-components/generate.ts`               | By hand, when Starlight is upgraded            | Generates the bundled Starlight component list           |

`website/scripts/` has its own (`compose-og-image.ts`, `generate-release-pages.ts`).

package.json has about 36 scripts. Several are only called through `check:all` and `fix:all` (`lint:fix`, `ast:fix`, `rust:clippy:fix`, `rust:fmt`…). Possible leftovers to check: `dev`, `preview`, `build` (may be Tauri's `beforeBuildCommand`), `tauri:check`, `test:all`, `test:coverage`, `knip`, `jscpd`. How often agents actually use each can be checked from session transcripts.

## Goals

- **Review each script**: how and where it's used, what it's for, and whether we still need it. Then review them together, in case some combine into a more coherent interface. Some must stay callable as they are (CI, `wt`); some are Danny's (prepare-release); many are for agents. Task 1 put the test project commands wherever was simplest; where they belong is this task's question.
- **Consider an internal CLI**, built more properly in the spirit of `bun run app`, possibly including Danny-only commands like prepare-release.
- **Make maintenance easier.** Dependency updates (the app and every test project) happen often. Today the `deps-update` skill drives them; tooling could run the checks across the app and all test projects, so agents at least see what needs doing. Updating test projects should be fairly mechanical, but needs the same care as the app. The frozen `version-*` projects are never upgraded.
- **Worktree workflow.** Danny wants one command that takes a branch name, fetches `origin/main` in the main repo and branches from that (not from whatever the main checkout has checked out), runs `wt switch -c <branch>`, and then just `cd`s to `../astro-editor.<branch>` rather than starting Claude, so he can split the terminal, open his editor, start the dev server and Claude himself. Also: easily see existing worktrees from the main checkout, which have uncommitted changes or unpushed commits, and remove them when done. The aim is to fire up many sessions quickly and clean them up once their PRs are open. This may become a cross-project tool later, but not now.
  - worktrunk may already cover most of this: `wt switch -c <branch> --base <base>` takes a base, `wt switch` changes directory with its shell integration, `wt list` shows worktrees and their status, and `wt remove` removes one. Check what's missing before building anything (perhaps just a fetch hook and an alias).
- **`setup` does everything a new worktree needs.** Task 1 added the test projects' temp copies and `website/`'s install and sync. Check nothing else is still done by hand.
- **Rationalise package.json scripts.** Check how often agents use each, and look at naming. Clear out any that aren't useful, but keep the useful ones: agents know about them.

## Open questions

- A single internal CLI, or keep `bun run app` for the app and add separate scripts?
- Should the `.js` release scripts become `.ts` run with bun, like the rest?
- Does the worktree helper live in this repo, in worktrunk config, or in Danny's dotfiles?
- What should the deps tooling do: report only, or also apply mechanical updates to the test projects?

## Phases

### Phase 1: Review and decide

- [ ] Review the scripts and package.json scripts (with usage from session transcripts), and the worktree workflow against what worktrunk already does
- [ ] Settle the open questions with Danny and record the decisions here

### Phase X: [TO PLAN]

To plan from the decisions.
