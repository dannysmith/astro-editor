# Testing

TypeScript tests use Vitest with React Testing Library in jsdom. Rust tests are ordinary `cargo test` modules. `bun run check:all` runs both, and CI runs `check:all`.

## Where tests go

- **Unit tests sit next to their source:** `formatting.ts` and `formatting.test.ts` in the same folder. This covers single modules, hooks and components.
- **`__tests__/` is only for integration tests** that span modules, like store + query + Tauri flows. For example `src/store/__tests__/`.
- **`src/test/` is infrastructure only:** the global setup, `test-utils.tsx`, shared fixtures (`fixtures.ts`), helpers (`utils/integration-helpers.tsx`) and mocks (`mocks/toast.ts`). No tests.
- **`scripts/*.test.ts` run in the same suite.** `vitest.config.ts` has no `include`, so Vitest's default pattern picks them up alongside `src/`.

## Running them

- `bun run test` (watch) or `bun run test:run` (once). Not `bun test`, which is bun's own test runner and doesn't understand Vitest's mocks.
- **Vitest runs on Node,** through its `#!/usr/bin/env node` shebang, even when started with bun. Don't add `--bun`, which would run Vitest on bun's runtime instead; CI has a `setup-node` step for the same reason.
- `bun run rust:test` runs the Rust tests.

## Global mocks

`src/test/setup.ts` runs before every test file and mocks these globally:

- `invoke` (`@tauri-apps/api/core`) and `listen` (`@tauri-apps/api/event`). The mocks are on `globalThis.mockTauri`, with a `reset()`.
- `@tauri-apps/plugin-log`. Vitest loads plugin-log outside its module graph, so the `invoke` mock never reaches it and its real `invoke` throws. Mocking it once here lets app code import it directly.

Because these are global, a test can pass against a mock without anyone noticing. If you're testing code that reads settings or calls Tauri, check which version you're getting.

Settings are resolved in Rust and reach the frontend in the project scan, so tests that need a collection or its settings build one with `makeCollection` and `makeScan` from `src/test/fixtures.ts`.

## Mocking Tauri commands

Mock `commands` from `@/lib/bindings` when testing code that calls them. Commands that return a Rust `Result` don't throw: they resolve to `{ status: 'ok', data }` or `{ status: 'error', error }`, so mocks must return that shape. A mock that returns a bare value or rejects makes the code under test take a path it never takes in the app. `src/lib/files/fileProcessing.test.ts` shows mocks for both the `ok` and `error` shapes.

## Components and queries

`renderWithProviders` in `src/test/test-utils.tsx` wraps a component in a fresh `QueryClient` with `retry: false` and `refetchOnWindowFocus: false`, so a failing query fails at once instead of retrying until the test times out. It returns the `queryClient` too. `src/components/frontmatter/FrontmatterPanel.test.tsx` uses it.

`projectStore` imports the `queryClient` singleton from `lib/query-client` directly, so tests that drive the stores mock that module; otherwise `invalidateQueries` can hang. See the tests in `src/store/__tests__/`, which also show fake timers for auto-save.

## The `test/` projects

`test/dummy-astro-project`, `test/demo-project`, `test/starlight-minimal`, `test/unusual-structure` and `test/personal-site` are Astro sites for trying the app by hand, and for agents driving the dev app. No automated test uses them. Everything the automated tests read is in `test-data/` (see its README): the frontmatter, MDX import and MDX component corpora, a HEIC photo, and the `loaders` site.

- **`dummy-astro-project`** is the main test project: collections with most field types, references, images and MDX components. `bun run reset:testdata` (or `bun run app reset`) copies it to `temp-dummy-astro-project`, which is gitignored, so you can edit freely and reset.
- **`demo-project`** has the same shape with realistic articles, books and notes, for demos.
- **`starlight-minimal`** is the Starlight starter, for checking a Starlight `docs` collection.
- **`unusual-structure`** lays its collections out in ways that have to be read from the loaders: content outside `src/content`, a URL base, patterns with exclusions, a folder per entry, and a custom loader. Its README lists what each collection checks.
- **`personal-site`** is a realistic site for trying project and collection settings: fields AE can't detect, content AE can't find, two MDX components folders and a folder per page. Its README lists what each collection checks.
- **`test-data/loaders`** has a collection for each loader shape AE can't read from the content config: custom, third-party, inline, imported and spread, with and without files. It builds and runs, and commits its `.astro/data-store.json`, for comparing what AE infers with what Astro loaded. Rust tests read it. Its README lists what each collection checks.
- **`bun run test-projects reset [name…]`** (`scripts/test-projects.ts`) replaces the gitignored copies in `temp-test-projects/` with fresh ones from `test-projects/`, installed and synced; `missing` copies only projects without a copy, and `setup` runs it. `external <name> [--no-git]` makes a copy in `temp-external-test-projects-for-astro-editor/` next to this checkout instead, as a git repo with a bare remote and the history from the project's `.git-history.sh` (helpers in `scripts/git-history.sh`), for trying the Git tab. The `test/` sites above are being moved there.
- **Their generated `.astro/collections/*.schema.json` files are committed,** so the app can read the schemas without anyone installing the projects. After changing a project's content config, run `bun install` and `bun run astro sync` in it and commit the regenerated files.

## Rust tests

Rust tests are `#[cfg(test)] mod tests` blocks inside the module they test, using `tempfile` for anything that touches the filesystem.

One test is `#[ignore]`d on purpose: `export_bindings` in `src-tauri/src/bindings.rs` writes `src/lib/bindings.ts`, so it shouldn't run with every `cargo test`. AGENTS.md's Tauri commands section says when to run it.
