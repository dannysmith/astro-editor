# Testing

TypeScript tests use Vitest with React Testing Library in jsdom. Rust tests are ordinary `cargo test` modules. `bun run check:all` runs both, and CI runs `check:all`.

## Where tests go

- **Unit tests sit next to their source:** `formatting.ts` and `formatting.test.ts` in the same folder. This covers single modules, hooks and components.
- **`__tests__/` is only for integration tests** that span modules, like store + query + Tauri flows. For example `src/store/__tests__/`.
- **`src/test/` is infrastructure only:** the global setup, the fake Rust side (`ipc.ts`), `renderWithProviders` (`test-utils.tsx`), fixtures (`fixtures.ts`) and real editor views (`editor.ts`). No tests.
- **`scripts/*.test.ts` run in the same suite.** `vitest.config.ts` has no `include`, so Vitest's default pattern picks them up alongside `src/`.

## Running them

- `bun run test` (watch) or `bun run test:run` (once). Not `bun test`, which is bun's own test runner and doesn't understand Vitest's mocks.
- **Vitest runs on Node,** through its `#!/usr/bin/env node` shebang, even when started with bun. Don't add `--bun`, which would run Vitest on bun's runtime instead; CI has a `setup-node` step for the same reason.
- `bun run rust:test` runs the Rust tests.

## What every test starts with

`src/test/setup.ts` and `vitest.config.ts` give every test the same start, so tests can run in any order (`--sequence.shuffle` passes):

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

Don't `vi.mock` `@/lib/bindings` or other modules of our own: a hand-written stand-in for our code can drift from it and still pass. To check a toast, spy on it: `vi.spyOn(toast, 'error')`. Fake only the outside world: IPC, and plugins like `@tauri-apps/plugin-dialog` that open native UI. Rust's events go through the same fake: `events.fileChanged.emit(payload)` (from `@/lib/bindings`) reaches the app's listeners. `src/hooks/editor/useEditorActions.test.tsx` is the model for tests of a flow.

## Fixtures

- `makeCollection` and `makeScan` build collections and a project scan as Rust resolves them, settings included (settings reach the frontend in the scan).
- `makeFileEntry('blog/post')` is an entry as `scan_directory` lists it, and `makeGlobalSettings()` the global settings at their defaults.
- `makeEditor(doc, { selection, extensions })` (`src/test/editor.ts`) is a real CodeMirror view, destroyed when the test ends. `editorWith('Hello «world»')` makes one with the selection marked in the text (`|` for a cursor), and `marked(view)` gives the text back marked the same way, so editor command tests read as before and after: `expect(marked(view)).toBe('**«world»**')`.
- `renderWithProviders` (`src/test/test-utils.tsx`) wraps a component in a fresh `QueryClient` with `retry: false` and `refetchOnWindowFocus: false`, so a failing query fails at once instead of retrying until the test times out. It returns the `queryClient` too.

## Test projects

`test-projects/` holds Astro sites for trying the app by hand, and for agents driving the dev app; its README says what each is for. No automated test uses them, so they can change whenever it's useful. Everything the automated tests read is in `test-data/` (see its README): the frontmatter, MDX import and MDX component corpora, a HEIC photo, and the `project-scan` site.

- **Work in the copies, never the originals.** `bun run test-projects reset [name…]` (`scripts/test-projects.ts`) replaces the gitignored copies in `temp-test-projects/` with fresh ones from `test-projects/`, installed and synced; `missing` copies only projects without a copy, and `setup` runs it. `bun run app open-project` and `app reset` use `kitchen-sink`'s copy.
- **For the Git tab,** `external <name> [--no-git]` makes a copy in `temp-external-test-projects-for-astro-editor/`, next to the main checkout and shared by every worktree, as a git repo with a bare remote. See `git.md`.
- **Each is a real site** that runs with `astro dev` and builds. Each commits its `bun.lock` and its `.astro/` output from `astro sync`, so what Astro generates can be read and diffed (between Astro versions, say) without installing anything. After changing a project's content config, run `bun install` and `bun run astro sync` in it and commit the regenerated files.

## Rust tests

Rust tests are `#[cfg(test)] mod tests` blocks inside the module they test, using `tempfile` for anything that touches the filesystem. `src-tauri/src/test_support.rs` holds what tests share: `Site`, a project in a temporary folder (`Site::new(config).file(path, content)`, or `Site::copy_of` a site in `test-data/`), `test_data()`, and `check_snapshot` for text snapshots.

Four tests are `#[ignore]`d on purpose. `export_bindings` in `src-tauri/src/bindings.rs` writes `src/lib/bindings.ts`, so it shouldn't run with every `cargo test`; AGENTS.md's Tauri commands section says when to run it. Next to it, `committed_bindings_match_the_rust` fails when the committed file is out of date. The three HEIC tests need macOS's HEVC decoder, which sandboxes block; CI runs them, and `test-data/README.md` says how to run them locally.
