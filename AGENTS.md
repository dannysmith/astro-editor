# Astro Editor: instructions for AI agents

## Current status

@CLAUDE.local.md

## The project

Astro Editor (AE) is a native markdown editor for Astro content collections on macOS, Windows and Linux, built with Tauri v2 (Rust) and React. It reads a project's collections and schemas and gives writers a calm, iA Writer-style place to write, with frontmatter edited in a form generated from the schema. It's developed on macOS.

Product principles (from `website/src/content/docs/getting-started/philosophy.mdx`), which decide what gets built:

- **It's an interface for content files on disk,** like a terminal or VS Code is. It reads and writes the same files.
- **Writer mode only.** Every feature has to make writing and editing easier. Coder-mode work (building, deploying, previewing the site, managing a repository) is out of scope. A feature may touch it only to solve a problem a writer hits while writing: the Git tab commits and pushes the entry being worked on, and leaves branches, merges and conflicts to a git tool. Code blocks are highlighted, but only the one holding the cursor and in quiet default colours, so code stays out of the way of the prose.
- **Simplicity.** The UI is opinionated; settings exist mainly to make it work with a project's structure, not to customise its look. It's meant to become finished software.
- **Native, instant, and it never loses work.** Auto-save and data safety come before features (see `docs/developer/saving-and-loading.md`).

`website/` is a separate project (the docs and marketing site) with its own `website/AGENTS.md`. It's not part of the app's dependency tree.

## Working here

These are for AI agents working with Danny.

- **Start of a session:** check `docs/tasks-todo/` for the current task, and `git status`. Read `docs/developer/architecture-guide.md` before changing anything structural, and the area doc for what you're touching.
- **Check the app on Linux only when Danny asks.** `bun run linux` runs it in Docker; it isn't part of routine checks.
- **Never start a dev server.** Danny keeps `bun run tauri:dev` running in each checkout. To see the app, use `bun run app` (the `app-control` skill). If it isn't running, ask.
- **You may be in a git worktree.** Your checkout is `git rev-parse --show-toplevel`: work only there, never in the main checkout or another worktree. `bun run app` always talks to this checkout's own dev app (`app status` shows its slot and branch). A new worktree needs `bun run setup` once (worktrunk runs it). Branch from `origin/main` unless told the work is stacked, and never commit to `main` from a worktree. See "Worktrees and dev slots" in `agent-tooling.md`.
- **Commit only when asked.** Delete files with `rm -f` (`rm` is interactive in Danny's shell).
- **Before finishing significant work:** check it against the architecture guide, remove debug code and leftovers from abandoned approaches, run `bun run check:all` and fix everything it reports.
- **Use current docs.** Context7 first, then the web. Tauri **v2** only (v1 APIs differ and models default to them). Versions: React 19, TypeScript 7, Zustand 5, TanStack Query 5, Tailwind 4, shadcn 4 on Base UI, CodeMirror 6, Vite 8, Vitest 5.
- **Rust:** modern formatting, `format!("{variable}")`. Clippy runs with `-D warnings` on all targets, tests included.
- **Keep docs current.** When a change adds a pattern or invalidates one, update the doc in `docs/developer/`. Docs hold what the code can't say (reasons, constraints, gotchas); knowledge about one module goes in a comment next to it.
- **Keep docs evergreen.** Describe how things are and why, not their history, and don't cite our own PRs or issues (a known bug is described, not linked). An upstream issue that explains a constraint, like tauri#9198, is fine.

## Rules

Breaking any of these causes bugs or wasted work. The reasons are in the architecture guide or the area doc a rule names. Rules tagged *(ast-grep)*, *(Oxlint)*, *(Clippy)* or *(compiler:check)* fail `check:all`.

- **Never destructure a Zustand store** (`const { a } = useStore()`). Select each value: `useStore(s => s.a)`. Destructuring subscribes to the whole store, which caused 15+ re-renders per keystroke. Use `useShallow` when a selector builds an object or array. *(ast-grep)*
- **Use `getState()` in callbacks, effects and async code** to read store state without subscribing, so callbacks stay stable and never go stale.
- **No React Hook Form.** Frontmatter fields read and write the store directly (the Direct Store Pattern). Hook Form and Zustand together looped infinitely, and auto-save needs every change in the store at once.
- **Hooks go in `hooks/`; `lib/` stays free of React** and reads stores only with `getState()`, or follows one with `.subscribe()` in a CodeMirror extension (the one exception is `lib/theme-provider.tsx`). *(ast-grep)*
- **Colours only through the tokens in `src/App.css`.** No Tailwind palette classes or literal colours; tokens use `light-dark()`, so one change covers both themes. See `color-system.md`. *(ast-grep)*
- **Log through `@tauri-apps/plugin-log`, not `console`.** Release builds strip `console.*`, so it never reaches a user's log. Release builds also log at debug level, so anything that fires per keystroke or per save goes behind `import.meta.env.DEV`. *(Oxlint)*
- **Keep stateful panels mounted** and hide them instead, with `<Activity>` when they should stop working while hidden. Unmounting loses panel sizes, scroll position and editor state.
- **Don't add `useMemo`, `useCallback` or `React.memo` by default.** The React Compiler handles memoisation; it doesn't change the Zustand rules.
- **Every component and hook must compile with the React Compiler.** It silently skips ones that break the Rules of React or use `try`/`finally`, `throw` inside `try`, or `?:`/`&&`/`||`/`??`/`?.` inside `try`; move that logic into a plain function. See the architecture guide. *(compiler:check)*
- **One copy of each `@lezer/*` and `@codemirror/*` package.** Duplicates break highlighting at runtime and typecheck. After `bun update`, `grep -E '"[^"]+/@(codemirror|lezer)/' bun.lock` must print nothing (`bun run deps` checks this too); if it doesn't, run `rm -rf node_modules bun.lock && bun install`.
- **Keep `@babel/core` on 7.** `babel-plugin-react-compiler` is built against Babel 7, and nothing else pins it, so dependency updates will offer 8.
- **Test in the app, not Chrome.** macOS runs WebKit, so CSS and behaviour that work in Chrome DevTools can fail. For example, `field-sizing: content` isn't supported (use `AutoExpandingTextarea`).
- **Read YAML only through `src-tauri/src/yaml.rs`,** which reads it as Astro does, and upgrade serde-saphyr only after the frontmatter corpus tests and the comparison with Astro pass. Its defaults change between versions, which would change how writers' frontmatter reads. See the architecture guide. *(Clippy)*
- **Unsaved edits are never overwritten** by a reload from disk: a change to the body on disk is merged into them, and a save checks for one before it writes. Reading a saved file back must give exactly the text the editor holds, or it's taken for a change on disk. See `saving-and-loading.md` before touching saving, file loading or the Rust parser.

## Where things live

- `src/components/`: UI by feature (`layout/`, `editor/`, `frontmatter/`, `copyedit/`, `preferences/`, `command-palette/`, …), shadcn in `ui/`
- `src/hooks/`: hooks, including queries and mutations (`queries/`, `mutations/`) and actions (`editor/useEditorActions.ts`)
- `src/store/`: Zustand stores
- `src/lib/`: logic without React: `editor/` (CodeMirror extensions and commands; `extensions/harper/` is the spelling, grammar and style checks), `commands/` (command palette), `right-sidebar.ts` (its tabs), `project-scan.ts` (the open project's collections and resolved settings), `files/`, `git/` (the Git tab: which files go with an entry, staging, its writes and menus), `path-menu.ts` (Reveal in Finder, Open in IDE and Copy Path, for any file's context menu), `schema.ts`, `query-keys.ts`, `dates.ts` (always use these for dates; `new Date('YYYY-MM-DD')` shifts days by timezone), `toast.ts`, `ide.ts`
- `src/lib/bindings.ts`: generated Tauri command bindings
- `src/App.css`: colour tokens and global styles
- `src/styleguide/`: the component styleguide (`localhost:1420/styleguide.html`, or the dev slot's port in a worktree), dev only
- `src-tauri/src/`: Rust: `commands/` (one file per area), `content_config/` (reading collections and loaders from the content config), `collections.rs` (resolving collections with their settings), `preferences.rs` (the settings files), `frontmatter/` (splitting a content file into frontmatter, imports and body, and putting it back), `yaml.rs` (every YAML read, matching Astro), `parser.rs` and `schema_merger.rs` (schemas), `mdx_components/` (reading component props for the MDX builder), `mdx_esm/` (finding an MDX file's import block, and planning imports to add), `git/` (running the user's `git` for the Git tab), `shell_env.rs` (the user's login-shell environment, for the programs AE runs), `process.rs` (running a child process with a timeout), `heic.rs` (converting HEIC photos to JPEG as they're added), `outside_changes.rs` (the records of the experimental Outside changes feature), `agent_bridge/` (dev only)
- `test-projects/`: Astro sites for using the app by hand and driving it: `kitchen-sink` for agents, plus `dummy`, `demo`, `starlight`, `unusual-structure` and one per Astro version. See its README. Work in their gitignored copies in `temp-test-projects/`, which `bun run test-projects reset [name]` recreates
- `test-data/`: everything the automated tests read: frontmatter, MDX import and MDX component corpora, images, and the `project-scan` site. See its README
- `scripts/`: the repo's scripts. `app/` is the `app` CLI, `linux/` the container `linux.ts` runs the dev app in, `release/` the release scripts, and `lib/` what more than one script uses: the CLI conventions every script follows (`cli.ts`: `help`, strict flags, `<cli>: <message>` errors), dev slots, and the test projects' copies. Beside them are `setup.ts`, `test-projects.ts`, `linux.ts`, `deps.ts`, `generate-icons.ts`, the dev launcher `tauri-dev.sh`, the React Compiler check and the Starlight component list's generator. `scripts/` is typechecked and linted like `src/`
- `icons/`: the app icon. `icon.svg` and the 3D `icon-display.png` are the originals; every other copy (in `src-tauri/icons/` and `website/`) is generated from them by `bun run generate-icons`, so edit these, not the copies. See its README

Naming: `kebab-case` directories, `PascalCase` components, `index.ts` barrel exports.

## Tauri commands

Commands are typed end to end with tauri-specta. To add one:

1. Define it in Rust with `#[tauri::command]` and `#[specta::specta]`.
2. Add it to `collect_commands![]` in `src-tauri/src/bindings.rs`.
3. Regenerate the bindings: `cd src-tauri && cargo test export_bindings -- --ignored` (no app launch needed; `tauri:dev` also regenerates them).
4. Commit the updated `src/lib/bindings.ts`. `cargo test` fails while it's out of date.
5. If it exposes a new type, add JSDoc for it in `src/types/domain.ts`.

Call commands through `commands` from `@/lib/bindings`. They return a `Result` instead of throwing:

```typescript
const result = await commands.scanProject(path)
if (result.status === 'error') throw new Error(result.error)
```

## Scripts

```bash
bun run check:all       # typecheck, Oxlint, ast-grep, React Compiler check, Oxfmt, cargo fmt, Clippy, all tests. Run before finishing
bun run fix:all         # auto-fix lint and formatting
bun run test            # Vitest in watch mode (test:run once; rust:test for cargo). `bun test` is bun's own runner and won't work
bun run app help        # drive, inspect and screenshot the running dev app
bun run app logs        # recent warnings and errors from Rust, the webview and tauri:dev
bun run linux up        # the dev app on Linux in Docker, only when Danny asks (outside the sandbox)
bun run test-projects reset # reset temp-test-projects/ from test-projects/ (or name projects)
bun run deps            # what's outdated in the app, its crates, the website and the Astro sites (read-only)
bun run generate-icons  # write every copy of the app icon from icons/ (needs Xcode; not in a sandbox)
bun run setup           # get a checkout ready; in a worktree, claim a dev slot and clone the Rust build
bun run tauri:dev       # this checkout's dev app (agents: Danny keeps it running; never start it)
```

Dev builds run as a separate app (`is.danny.astroeditor.dev`, "Astro Editor Dev") with their own settings, data and logs, so they never touch the installed app. See `docs/developer/agent-tooling.md`.

## Skills

Project skills in `.claude/skills/`:

- **app-control:** see and drive the running dev app: screenshots in light and dark, the UI outline, clicks and typing, the test projects, the styleguide, logs. Use it whenever a change affects the UI.
- **deps-update:** an interactive dependency update session across the repo, tracked in a task doc.
- **codebase-hygiene:** find unused code and dependencies (knip) and duplication (jscpd), then clean up what Danny approves.

## Developer docs

In `docs/developer/`. Read the ones for the area you're working in.

- `architecture-guide.md`: how the app fits together and why: state, the Zustand rules, boundaries, events, logging, deliberate choices
- `editor.md`: CodeMirror integration, scrolling and focus, highlighting, the Copyedit checks
- `saving-and-loading.md`: auto-save and data safety, following the file on disk and merging changes there into unsaved edits, and reading and writing frontmatter and imports
- `schema-system.md`: how collection schemas are found, parsed and merged, what Astro generates, and why fields go missing
- `mdx-components.md`: how the MDX component builder reads props, Starlight's bundled components, and the test fixtures
- `commands-and-shortcuts.md`: the editor and palette command systems, native menus, keyboard shortcuts
- `ui-patterns.md`: design principles, Base UI and shadcn, forms, notifications
- `color-system.md`: colour tokens and dark mode
- `editor-styles.md`: the editor's colour and typography spec
- `project-scan.md`: how AE reads a project: the content config, loaders and the data store, which files are entries, and the settings that override them
- `app-data.md`: what AE stores and where: the settings files, the project registry and recovery files
- `cross-platform.md`: webview versions, platform config, window behaviour
- `testing.md`: what to test at which level, the conventions, the fakes and fixtures, snapshots, and tests worth copying
- `ast-grep-linting.md`: the architecture lint rules
- `optimization.md`: build and bundle settings
- `releases.md`: cutting a release, hotfixes, prereleases, CI, updates and signing
- `agent-tooling.md`: the dev identity, agent bridge, styleguide and logs
- `git.md`: the experimental Git panel: what it's for and what it isn't, running the user's git and its environment, which files go with an entry, staging and committing, pushing and pulling safely, and the external test copies

## Tasks

Tasks live in `docs/tasks-todo/` as `task-[number]-[name].md` (lowest number is next; `x` means unprioritised). When one is done, move it to `docs/tasks-done/` renamed `task-YYYY-MM-DD-[number]-[name].md` with the completion date. `docs/tasks-done/` is history, and often out of date.
