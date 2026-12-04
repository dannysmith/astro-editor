# Testing

TypeScript tests use Vitest with React Testing Library in jsdom. Rust tests are ordinary `cargo test` modules. `bun run check:all` runs both, and CI runs `check:all` on macOS.

## What to test where

Test each behaviour at the cheapest level that can see it go wrong. Logic goes as low as it can. A rule that only exists where pieces meet, like the data-safety rules in `editor.md`, is tested where they meet, with only the outside world faked. Anything that depends on WebKit, AppKit or layout is checked in the app.

| Level | What belongs there | Fixtures and fakes |
| --- | --- | --- |
| Rust unit | Pure functions: splitting and writing frontmatter, YAML, schemas, the content config, planning MDX imports | Inputs inline, no mocks |
| Rust over real files and repos | Commands and anything touching the filesystem or git | `tempfile`, `Site`, `TestRepos` |
| Corpus | Reading and writing files real sites wrote: invariants over the whole corpus (a round trip changes nothing, an edit changes only what was edited), and text snapshots of what AE reads | `test-data/`, read-only |
| TS logic | `lib/` functions and CodeMirror state, asserting on the resulting text and selection | Plain inputs, a real `EditorView` |
| TS flows | The data-safety rules, and anything spanning stores, hooks, queries and IPC: saving, loading, switching, renaming, deleting, quitting, git writes. AE's most important TS tests | Real stores, `queryClient` and bindings, IPC faked, fake timers |
| Components | Components with logic a writer relies on that jsdom can see: a field's value and the store, the tag input's keys | `renderWithProviders`, fixtures |
| The running app | Changes that need the real app to see: drive the dev app with `bun run app`, and take screenshots of visual changes | `temp-test-projects/` copies |
| By hand | Native menus, quitting with Cmd+Q, native dialogs, installing an update | |

Pure logic inside a component gets its own table test, not a render.

## Conventions

- **Fake the outside world, never our own modules.** IPC, and plugins that open native UI. A hand-written stand-in for our code can drift from it and still pass.
- **Names say the behaviour:** `it('keeps unsaved edits when the file changes on disk')`, `fn never_overwrites_a_broken_file()`. No "should", no `test_` prefix.
- **Several cases of one behaviour are a table:** `it.each` in TypeScript, and in Rust a `for` loop over the cases with the case in each assertion's message (`assert_eq!(saved, expected, "{file:?}")`).
- **Assertions are exact.** Check the whole value (`toEqual`, `assert_eq!`) rather than that something is truthy or contains a part, so a wrong extra comes out too.
- **A test must fail for its reason.** For a bug fix or a rule, check the test fails with the fix or rule taken out.
- **No tests of deleted features,** or that only repeat what the code says.

## Where tests go

- **Unit tests sit next to their source:** `formatting.ts` and `formatting.test.ts` in the same folder. This covers single modules, hooks and components.
- **`__tests__/` is only for flows** that span modules, like store, query and IPC. For example `src/store/__tests__/`.
- **`src/test/` is infrastructure only:** the global setup, the fake Rust side (`ipc.ts`), `renderWithProviders` (`test-utils.tsx`), fixtures (`fixtures.ts`) and real editor views (`editor.ts`). No tests.
- **`scripts/*.test.ts` run in the same suite.** `vitest.config.ts` has no `include`, so Vitest's default pattern picks them up alongside `src/`.
- **Rust tests are `#[cfg(test)] mod tests`** inside the module they test, or a `tests.rs` beside it when they're long (`frontmatter/tests.rs`).

## Running them

- `bun run test` (watch) or `bun run test:run` (once). Not `bun test`, which is bun's own test runner and doesn't understand Vitest's mocks.
- **Vitest runs on Node,** through its `#!/usr/bin/env node` shebang, even when started with bun. Don't add `--bun`, which would run Vitest on bun's runtime instead; CI has a `setup-node` step for the same reason.
- `bun run rust:test` runs the Rust tests.
- **Tests run in any order.** `bun run test:run --sequence.shuffle` checks a change hasn't made one depend on another.

## What every test starts with

`src/test/setup.ts` and `vitest.config.ts` give every test the same start:

- **A fake Rust side** (`src/test/ipc.ts`), installed with Tauri's own `mockIPC`. The real bindings, event API and plugin-log run on top of it. Any command the test hasn't stubbed fails the test, even when the app code catches the error, so nothing "succeeds" by accident.
- **Every Zustand store back at its initial state.** Setup mocks Zustand's `create` to remember each store's initial state and puts it back after each test.
- **An empty `queryClient` singleton** (`lib/query-client`), which `projectStore` and `editorStore` use directly. Tests seed it with `setQueryData` and read it back. `invalidateQueries` waits for the queries something is subscribed to (a mounted hook) to refetch, and the singleton retries a failing query three times, which takes longer than a test's 5s timeout: stub every command such a refetch calls.
- **Mocks reset** (`mockReset`): calls cleared and implementations back to the ones each `vi.fn` was made with.
- **New York time and US English** (`TZ` and `LC_ALL` in `vitest.config.ts`). West of UTC, `new Date('YYYY-MM-DD')` lands on the day before, so the date tests can catch it; in UTC, where CI runs, they couldn't.

## Faking Tauri commands

Stub the commands the code under test calls with `mockCommands`, named as in `commands` and given the binding's arguments in order. Handlers return what the Rust command returns, or fail with `commandError(message)`, which arrives as Rust's errors do (a string, so the binding resolves to `{ status: 'error' }`). A `vi.fn` handler records the calls:

```ts
const saveMarkdownContent = vi.fn(() => '---\ntitle: A\n---')
mockCommands({ saveMarkdownContent, saveRecoveryData: () => commandError('disk full') })
// …
expect(saveMarkdownContent.mock.calls[0]![4]).toBe(imports)
```

Don't `vi.mock` `@/lib/bindings` or other modules of our own. To check a toast, spy on it: `vi.spyOn(toast, 'error')`. Rust's events go through the same fake: `events.fileChanged.emit(payload)` (from `@/lib/bindings`) reaches the app's listeners.

## Fixtures

- `makeCollection` and `makeScan` build collections and a project scan as Rust resolves them, settings included (settings reach the frontend in the scan).
- `makeFileEntry('blog/post')` is an entry as `scan_directory` lists it, and `makeGlobalSettings()` the global settings at their defaults.
- `makeEditor(doc, { selection, extensions })` (`src/test/editor.ts`) is a real CodeMirror view, destroyed when the test ends. `editorWith('Hello «world»')` makes one with the selection marked in the text (`|` for a cursor), and `marked(view)` gives the text back marked the same way, so editor command tests read as before and after: `expect(marked(view)).toBe('**«world»**')`.
- `renderWithProviders` (`src/test/test-utils.tsx`) wraps a component in a fresh `QueryClient` with `retry: false` and `refetchOnWindowFocus: false`, so a failing query fails at once instead of retrying until the test times out. It returns the `queryClient` too.

## Rust tests

- **Anything that touches the filesystem uses `tempfile`,** never a fixed path or the shared temp folder, so a failing test leaves nothing behind.
- **`src-tauri/src/test_support.rs` holds what tests share:** `Site`, a project in a temporary folder (`Site::new(config).file(path, content)`, or `Site::copy_of` a site in `test-data/`), `test_data()`, and `check_snapshot`.
- **Git tests use `TestRepos`** (`git/test_repos.rs`): real repositories made with the real `git`, which can't see above their folder or read the developer's git config.
- **Commands stay thin.** A command is a wrapper over a plain function taking a `&Path` (like `write_recovery_files` in `commands/files.rs`), and the tests call that function. Nothing uses `tauri::test`.
- **Tests never `set_var`.** It changes the environment of every test running at once. Code that reads the environment takes it as an argument instead, as `TestRepos` gives `git` its `PATH` and variables through `Git::find_on` and `Git::with_env`.

### Snapshots

The corpus and scan tests compare what AE reads with a text file in `test-data/`: `frontmatter/values.txt`, `mdx-imports/files/blocks.txt`, `mdx-components/components.txt` and `project-scan/scan.txt`. When one differs, `check_snapshot` shows the first section that does. If the change is intended, rerun the tests with `UPDATE_SNAPSHOTS=1` and read the diff before committing it: the diff is the review.

### Ignored tests

Four tests are `#[ignore]`d on purpose:

- **`export_bindings`** in `src-tauri/src/bindings.rs` writes `src/lib/bindings.ts`, so it shouldn't run with every `cargo test`; AGENTS.md's Tauri commands section says when to run it. Next to it, `committed_bindings_match_the_rust` fails when the committed file is out of date.
- **The three HEIC tests** need macOS's HEVC decoder, which sandboxes block. CI runs them; locally, run `cargo test heic -- --ignored` in `src-tauri` outside a sandbox.

## Tests worth copying

- **Flows:** `src/hooks/editor/useEditorActions.test.tsx` (saving while the file changes), `src/store/editorStore.test.ts` (opening and switching files), `src/store/__tests__/projectSwitch.test.ts` (switching projects with unsaved edits)
- **Components:** `src/components/ui/tag-input.test.tsx` (driving a control with the keyboard), `src/components/frontmatter/fields/JsonField.test.tsx` (a field and the store)
- **Rust:** `src-tauri/src/frontmatter/write.rs` (one rule per test), `src-tauri/src/preferences.rs` (files on disk), `src-tauri/src/git/remote.rs` (real repos with a remote)

## Test projects

`test-projects/` holds Astro sites for trying the app by hand, and for agents driving the dev app; its README says what each is for. No automated test uses them, so they can change whenever it's useful. Everything the automated tests read is in `test-data/` (see its README): the frontmatter, MDX import and MDX component corpora, a HEIC photo, and the `project-scan` site.

- **Work in the copies, never the originals.** `bun run test-projects reset [name…]` (`scripts/test-projects.ts`, with the copying in `scripts/lib/test-projects.ts`) replaces the gitignored copies in `temp-test-projects/` with fresh ones from `test-projects/`, installed and synced; `missing` copies only projects without a copy, and `setup` runs it. `bun run app open-project` and `app reset` use `kitchen-sink`'s copy.
- **For the Git tab,** `external <name> [--no-git]` makes a copy in `temp-external-test-projects-for-astro-editor/`, next to the main checkout and shared by every worktree, as a git repo with a bare remote. See `git.md`.
- **Each is a real site** that runs with `astro dev` and builds. Each commits its `bun.lock` and its `.astro/` output from `astro sync`, so what Astro generates can be read and diffed (between Astro versions, say) without installing anything. After changing a project's content config, run `bun install` and `bun run astro sync` in it and commit the regenerated files. `bun run deps update-sites` updates every site's dependencies together and regenerates the same files, except the frozen ones on older Astro majors (`FROZEN_PROJECTS` in `scripts/lib/test-projects.ts`), which are never updated.
