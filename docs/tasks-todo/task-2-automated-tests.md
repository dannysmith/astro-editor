# Automated tests review

A review of the automated tests on both sides (Vitest and Rust) with a test engineer's mindset, and the work that follows from it. Most tests were added while building the features they cover, which doesn't automatically make them good regression tests. This is separate from the test projects (task 1), which are for using the app by hand or when an agent is driving the dev app.

**How we work:** Phases 2 onwards are the plan settled with Danny on 2026-12-02; items marked **(Danny to decide)** still need his OK (none open now). The per-file detail behind each phase is in the five reviews in `docs/tasks-todo/temporary/` (`review-ts-lib-tests.md`, `review-ts-ui-store-tests.md`, `review-rust-tests.md`, `review-test-data.md`, `review-test-architecture.md`). They're gitignored working notes, so anything the plan depends on is written here too.

## Where we are

Both suites are fast and green: Vitest runs 1,213 tests in 101 files in about 10s, and `cargo test` runs 468 tests (plus 5 ignored) in about 6s once built. `check:all` runs both; CI runs `check:all` on Linux.

| Layer | Where | Fixtures and mocks |
| --- | --- | --- |
| Rust unit | `#[cfg(test)] mod tests` in 41 files | inputs inline, no mocks |
| Rust over real files and repos | commands, `git/` | `tempfile`; `git/test_repos.rs` builds real repos with the real `git` |
| Corpus | `frontmatter/corpus_tests.rs`, `mdx_components`, `mdx_esm/plan.rs` | `test-data/`, text snapshots (`values.txt`, `blocks.txt`, `cases.toml`) |
| TS logic | next to the source, mostly `src/lib/` (about 70 files) | plain inputs; CodeMirror `EditorState`/`EditorView` in jsdom |
| TS stores and flows | `src/store/`, hooks, `src/store/__tests__/` | real stores; Tauri faked three ways (global `mockTauri`, `vi.mock('@/lib/bindings')`, mocks of our own modules) |
| Components | mostly frontmatter fields (22 of 24 files); little elsewhere | `renderWithProviders`, `makeCollection`/`makeScan` |
| Whole app | nothing automated; `bun run app` by hand, and a launch check on the Windows CI build | |

**What the review found.** Both suites are two generations. The newer tests are good regression tests: named for a rule, driving real code, asserting outcomes (`useEditorActions`, `editorStore`, `projectSwitch`, `settingsChange`, `git/*`, `preferences`, `collections`, `frontmatter/write`, `mdx_esm`). The older ones are recognisable by name ("should …" in TS, `test_` in Rust) and test mocks, restate the code, or repeat near-identical cases: roughly 220 of 845 tests in `src/lib/` and `scripts/`, 166 of 368 in components, hooks and stores, and 140 of 473 in Rust (about 100 of those are merges into tables that keep every case). Speed is fine and no change is needed there. Verified along the way:

- **A data-loss bug:** a body that starts with blank lines loses them on save (`split_esm_block` drops every blank line before the body; `assemble` writes the body as given). The reload then replaces the editor's text and the undo history goes with it. Reproduced in the dev app: deleting a note's first paragraph and pausing turned `"\n\nSecond paragraph.\n"` into `"Second paragraph.\n"`, and undo couldn't bring the paragraph back (it works on an ordinary edit). `saved_bodies_read_back_exactly` only tries eight hand-picked bodies.
- **Related:** `parse_frontmatter` doesn't know the file's extension (`commands/files.rs:471`), so a `.md` file whose first line parses as an `import` has that line split off as an MDX import block and hidden from the editor. It's written back, so nothing is lost.
- **"Unsaved edits win over disk" has no test.** Delete the guard at `useEditorFileContent.ts:35` and every test still passes.
- **Unmocked commands succeed:** the global `invoke` mock returns `undefined`, which the generated `typedError` turns into `{ status: 'ok' }`, so a save nobody mocked "succeeds". A mock that rejects with an `Error` makes the bindings rethrow, a path the app only takes when IPC itself breaks (Rust errors arrive as strings).
- **Order-dependent tests:** `paste/handlers.test.ts:75` and `quit.test.ts:61` fail under `--sequence.shuffle` (3 of 6 seeds). Nothing resets the Zustand stores or the `queryClient` singleton between tests either.
- **Locale and timezone:** under `TZ=America/New_York` and an Arabic locale, `dates.test.ts` and `projects/display.test.ts` each fail a test. In UTC, where CI runs, the guard against the `new Date('YYYY-MM-DD')` day shift can't fail.
- **Tests of their own mocks:** `store/__tests__/storeQueryIntegration.test.ts` and `editorStore.integration.test.ts` register a hand-written save callback that calls `invoke`, then assert `invoke` was called; neither integrates anything. `useEditorSetup.test.ts` mocks both of the hook's dependencies. `editorCommands.test.ts` checks wrappers call mocked functions.
- **Dead code with tests:** `getHeadingLevel` and `isHeading` (`lib/editor/markdown/headings.ts`) have no users; 23 tests cover them.
- **Tests pinning bugs:** `urls/detection.test.ts` expects `https://example.com/search?q=test(1)` to be detected as `…test(1` and `https://example.com,` to keep its comma, so Cmd+click opens the wrong URL.
- **A test that can't fail for its reason:** `test_delete_file_path_traversal` targets a file that doesn't exist, so it gets "Invalid file path" without reaching the out-of-project check.
- **`commands/files.rs`** makes 12 test folders in the shared system temp folder named by timestamp, which a failing test leaves behind; everything else uses `tempfile`.
- **Never run anywhere:** 6 Windows-only tests in `commands/project.rs` (plus the Windows paths in `ide.rs`), and the 3 HEIC tests outside a Mac without a sandbox. macOS-only code is only tested by local runs, since CI's checks are on Linux. Nothing checks `bindings.ts` is up to date with the Rust (it is today), and the 20-odd event names (`quit-requested`, `file-changed`…) are untyped strings on both sides.
- **`test-data/`:** six of the nine `mdx-components/` folders (about 55 real-world components) are read only by the ignored `dump_all_fixtures`, which asserts nothing. The `loaders` tests check 8 of its 14 collections and none of its 14 schemas, and no test needs its `node_modules`. The corpus edit check ignores blank lines (`corpus_tests.rs:240`), so a writer bug that drops the blank line after an edited key got past every test in a mutation experiment.
- **Docs:** `testing.md` says one test is ignored (there are five) and its "mock the query client or `invalidateQueries` hangs" advice looks stale. `schema-system.md` says Astro 7 added `$schema` and number references, but Astro 6.4.8 generates the same (`version-astro-6` and `-7` have byte-identical schemas for that reason).

## How we test (the model to write into `testing.md`)

Test each behaviour at the cheapest level that can see it go wrong. Logic goes as low as it can. A rule that only exists where pieces meet (the data-safety rules in `editor.md`) is tested where they meet, with only the outside world faked. Anything that depends on WebKit, AppKit or layout is checked in the app.

| Level | What belongs there | Fixtures and fakes |
| --- | --- | --- |
| Rust unit | Pure functions: frontmatter split and write, YAML, schemas, content config, MDX import planning | Inputs inline. No mocks |
| Rust over real files and repos | Commands and anything touching the filesystem or git. Commands stay thin wrappers over plain functions taking a `&Path`, which is what gets tested (no `tauri::test`) | `tempfile` always; `TestRepos` for git |
| Corpus | Reading and writing files real sites wrote. Invariants (round trip, edits change only what was edited) over the whole corpus, and text snapshots of what we read | `test-data/`, read-only |
| TS logic | `lib/` functions and CodeMirror state logic, asserting on the resulting text and selection | Plain inputs; a real `EditorView` from a shared helper. No `vi.mock` of our own modules |
| TS flows | Data-safety rules and anything spanning store, hooks, queries and IPC: saving, loading, switching, renaming, deleting, quitting, git writes. AE's most important TS tests | Real stores, a real `QueryClient`, the real bindings, IPC faked with `mockIPC`, fake timers. `useEditorActions.test.tsx` is the model |
| Components in jsdom | Components with logic a writer relies on that jsdom can see (a field's value and the store, the tag input's keys) | `renderWithProviders`, fixtures. Pure logic inside a component gets its own table test instead |
| The running app | A few scripted data-safety scenarios through the agent bridge; screenshots for visual changes | `temp-test-projects/` copies |
| By hand | Native menus, quitting with Cmd+Q, native dialogs, update install | A short checklist |

Rules that go with it: fake the outside world (IPC), never our own modules; an unstubbed command fails loudly; fake errors look like Rust's (strings); test names say the behaviour (no "should", no `test_`); several cases of one behaviour are a table (`it.each`, or a `for` loop with the case in the message); assertions are exact; Rust tests never `set_var`, they pass the environment in.

## Phases

### Phase 1: Review

- [x] Inventory and five independent reviews
- [x] Go through the findings with Danny and record the plan

### Phase 2: Fix the bugs the review found

- [x] **Blank lines before the body.** `read(write(body)) == body` now holds for every body. `parse_frontmatter` drops only the one blank line `assemble` writes after the frontmatter, and `split_esm_block` only the one after the import block; with no block the body is the whole text. It works on the text with CRLF made LF instead of re-joining `lines()`, so trailing newlines need no special case. Checked in the dev app with the steps that reproduced it: the editor kept its text after the save and undo brought the paragraph back. In the test sites and corpora, 565 files have one blank line after the frontmatter, 4 have none and none have more, so the visible change (extra blank lines now show at the top of the editor instead of being removed on the first save) is rare.
- [x] **Generated round-trip test.** `saved_bodies_read_back_exactly` tries every body of up to three lines from an alphabet of awkward lines, with three endings, with and without frontmatter, in Markdown and in MDX with and without imports (thousands of cases), asserting frontmatter, imports and body come back exactly. The exceptions are stated in it: in MDX a body starting with ESM is part of the import block, and with nothing before it a body starting with a fence can be frontmatter. CRLF becoming LF has its own test. It fails against the old parser.
- [x] **`.md` files and import blocks:** `parse_frontmatter` takes `mdx` (from the extension, `is_mdx`), and only MDX files get an import block.
- [x] **URL detection:** plain URLs drop trailing punctuation and quotes and an unmatched `)`, as GitHub's autolinks do, and link destinations keep balanced parentheses and allow a title. The pinned tests are replaced by a table of cases.
- [x] **`create_file` never replaces a file:** it opens with `create_new`, and `creating_a_file_never_replaces_one` tests it.
- [x] Deleted `getHeadingLevel` and `isHeading` and their tests.
- [x] Fixed `schema-system.md`'s Astro 6/7 claims: Astro 6.4.8 already has the number branch in references and `$schema`; Astro 5 has neither. `editor.md` now says why blank lines at the start of the body matter and that Markdown files have no import block.

### Phase 3: Test infrastructure

- [x] **One way to fake Tauri:** `src/test/ipc.ts` installs Tauri's `mockIPC` (with `shouldMockEvents`) before every test. `mockCommands({ saveMarkdownContent: … })` stubs commands by their `commands` names, typed from the bindings (the handler gets the binding's arguments in order and returns the command's data), and `commandError(message)` fails one as Rust does, with a string. A command nobody stubbed throws where it's called and also fails the test afterwards, since app code often catches the error: removing one stub from `useEditorActions.test.tsx` fails the three tests that reach it. plugin-log runs on the same fake, so its mock is gone, and so are `globalThis.mockTauri` and `src/test/types.ts`. The 11 files on the old global mock moved over; the two that only tested their own mocks (`storeQueryIntegration`, `editorStore.integration`) were deleted instead, after moving their real tests (the forced-save rule, `updateFrontmatterField` and files differing by extension into `editorStore.test.ts`, imports being written into `useEditorActions.test.tsx`).
- [x] **Isolation:** setup mocks Zustand's `create` (the pattern Zustand's testing docs give) so every store goes back to its initial state after each test, and clears the `queryClient` singleton; `mockReset: true`. Of the two order-dependent tests, `quit.test.ts` passes shuffled with the store reset alone; `paste/handlers.test.ts` mocked our own `isValidUrl`, so its `isClipboardUrl` tests are now a table against the real one (every value the mock returned matched the real function anyway). The whole suite passes with `--sequence.shuffle` (three seeds). `lib/query-client` is still mocked only by `projectSwitch` and `settingsChange`, which also mock `@/lib/bindings`; they move to the real client and `mockCommands` in phase 4.
- [x] **Clock zone and locale:** `vitest.config.ts` sets `TZ=America/New_York` and `LC_ALL=en_US.UTF-8`, which the workers inherit. Putting `new Date('YYYY-MM-DD')` back into `parseIsoDate` now fails 14 date tests.
- [x] **`src/test/`:** deleted `utils/integration-helpers.tsx` and the mock data and RTL re-export in `test-utils.tsx`. Added `makeFileEntry('blog/post')` and `makeGlobalSettings()` to `fixtures.ts` and `makeEditor(doc, { selection, extensions })` in `editor.ts` (destroyed by `onTestFinished`). Files touched in this phase use them; `load-document` and `editability` use `makeEditor`.
- [x] **Rust:** `Site` is in `test_support.rs` (`new`, `copy_of`, `file`, `dir`, `root`, `path`); `collections` adds its `scan` helpers in its own `impl`, and `commands/mdx_components`, `data_store` and `commands/project`'s two site helpers use it. `commands/files.rs`'s 12 timestamped folders are `tempfile` folders. `project.rs`'s `test_resolve_*` tests keep their own folders until phase 5 turns them into a table. `testing.md` describes all of this.

### Phase 4: TypeScript sweep

Done by four agents working in parallel on separate files, then reviewed. Their per-file reports are in `docs/tasks-todo/temporary/phase-4-*.md`. Vitest went from 1,177 tests to 956, passing on three shuffled seeds. Each agent broke the main rules in the source one at a time and saw the tests fail (about 25 checks in all).

- [x] **Deleted** `editorCommands.test.ts` and `useEditorSetup.test.ts`; both only checked that mocks were called. `CommandRegistry.test.ts` now runs `createEditorCommandRegistry()` on a real view and checks the text.
- [x] **Trimmed into tables:**
  - `urls/detection` 59 → 43 (the unused `urlRegex` export is gone)
  - `pos-matching` 43 → 34 (wrong hand-typed offsets fixed; two tests on real `nlp()`)
  - `dragdrop/fileProcessing` 29 → 9 and `files/fileProcessing` 17 → 13 (one `extractFilename` now, in `lib/files`)
  - `schema` 32 → 11
  - `object-utils` 42 → 29
  - `dates` 23 → 20 (`todayIsoDate` checked at 23:30 local)
  - `files/sorting` 26 → 17 (added "the first mapped date field wins")
  - `files/filtering` 8 → 5
  - `updateStore` 24 → 5
  - `uiStore` 11 → 5
  - `useEditorHandlers` 12 → 4
  - `CommandPalette` 4 → 3

  No contract test for `schema` against real Rust output: nothing in the repo holds the JSON Rust sends, so it would need a Rust test writing a fixture.
- [x] **Real views:**
  - `formatting`, `headings`, `handlePaste`, `addCursorsToLineEnds` and `urls/handlers` assert the text and selection.
  - `urls/handlers` uses the real `findUrlsInText` and stubs only `posAtCoords` and the opener.
  - `editorWith('Hello «world»')` and `marked(view)` in `src/test/editor.ts` read and write the selection as markup.
- [x] **Frontmatter components:**
  - `fieldControl` is one table in `src/lib/field-control.test.ts`.
  - The switch rule is `switchIsOn` in `components/frontmatter/utils.ts`, tested as a table.
  - `utils.test.tsx` (45) became `utils.test.ts` (25 rows, including `showsEmojiButton`).
  - Renders kept for wiring, labels and stickiness: `BooleanField` 26 → 3, `FrontmatterField` 30 → 26, `ArrayField` 19 → 10 (number lists added), `FrontmatterPanel` 13 → 7.
  - The panel tests now cover the previous file's values while the next loads, the load error and unreadable frontmatter, and no longer mock `useCollectionsQuery`.
  - Every component test uses the real `updateFrontmatterField`.
- [x] **Moved to `projectStore.test.ts` and `mockCommands`:** `globalSettings.test.ts` became `projectStore.test.ts`.
  - `projectSwitch` and `settingsChange` keep every case, on the real `queryClient` and `mockCommands`.
  - `quit`, `componentBuilderStore`, `useCollectionEntriesQuery`, `files/fileProcessing`, `copyedit-mode/highlights` and `harper/settings` use `mockCommands` too.
  - No test mocks `@/lib/bindings`, `lib/query-client` or `lib/toast` now: `src/test/mocks/toast.ts` is deleted, and tests spy on `toast`.
  - The "`invalidateQueries` can hang" claim turned out to be a failing refetch retrying three times (about 7s), past the 5s test timeout; `testing.md` says so.
- **Found along the way, not fixed:**
  - `useCollectionEntriesQuery` calls `load_file_based_collection` for every collection, glob ones included, until the scan answers (wasted calls).
  - A settings change waits about 7s before restarting the watcher when a shown listing is failing.
  - A URL pasted over a selection keeps a trailing space inside the link text (`[this awesome ](url)`).
  - These and the two bugs above are under "App changes" in phase 6.

### Phase 5: Rust sweep

Done by three agents in parallel, each owning its files; their per-module reports are in `docs/tasks-todo/temporary/phase-5-{schema,components,commands}.md`. `cargo test` went from 473 tests (4 ignored) to 333 (4 ignored), and no test name starts with `test_`. Each agent broke the rules its tests guard in the source, one at a time, and the right tests failed (about 30 mutations).

- [x] **The older modules are tables tested through each module's public function**, with behaviour names:
  - `parser.rs` 30 → 4: one table through `extract_helpers` (top-level, nested, deep, Prettier-broken chains, arrays of images and references, comments), the JSON `schema_merger` reads, non-ASCII text, and comment stripping. The tests of private helpers went.
  - `schema_merger.rs` 35 → 9: one hand-written fixture per dialect (Astro 5's draft-07, Astro 6+'s flat 2020-12) holding every shape the 22 one-field tests had, each asserted as one exact list of fields, one line per field. Both also merge in the parser's real output.
  - `mdx_components/mod.rs` 32 → 12 unit tests: one table per framework (source → exact props and slot), one error table, and an exact all-frameworks scan. The handwritten corpus holds the patterns it already had; the tables hold the rest. `prop_types.rs`'s two tests that built SWC AST nodes by hand now go through `parse_astro_props`.
  - `frontmatter/tests.rs` 19 → 11 (the YAML-value tests went; the CRLF tests are one table that checks the save too); `frontmatter/write.rs` 33 → 32 (renames, one exact assertion).
  - `commands/updater.rs` 25 → 4, `utils/path.rs` 14 → 3 plus the `validate_project_path` table moved in from `files.rs` (with a symlink pointing out of the project), `commands/ide.rs` 8 → 3, `models/*` 8 → 1, `commands/files.rs` 26 → 18, `commands/project.rs` 37 → 23.
- [x] **The traversal tests reach the check:** read, create and delete each point at a file that exists beside the project and assert `"File outside project directory"`. The component scan's test now scans a sibling folder and a symlink out of the project; the old one scanned a folder that didn't exist, so it passed with both bounds checks removed.
- [x] **Windows-only tests run everywhere:** `is_blocked_directory`'s pattern lists are two consts (`UNIX_BLOCKED`, `WINDOWS_BLOCKED`) and the matching is a plain `is_blocked(path, home, blocked)`, so both tables run on every platform with a fixed home folder. `fonts.rs`'s Linux parsers compile under `test` too, so their tests run on macOS. `ide.rs`'s Windows test is a case in a table that runs everywhere.
- [x] Left the `git/*`, `preferences`, `collections`, `mdx_esm`, `content_config`, `yaml`, `process` and `shell_env` tests alone.
- Found along the way: see "App changes" under phase 6.

### Phase 6: Fill the gaps that matter

- [ ] **Unsaved edits win over disk:** a test in `useEditorFileContent.test.ts` with a dirty store and newer query data, asserting the store is unchanged.
- [ ] **Git tab order:** tests for `pullBranch` and `commitFiles` in `lib/git/actions.ts` with faked IPC and the real editor store: fetch, pause editing, save, pull, reload, unpause (also on failure), and no commit or pull if the save failed.
- [ ] **Recovery files:** split `save_recovery_data`'s logic from its `AppHandle` (as `preferences.rs` does) and test that the recovery file holds the content.

**App changes (Danny to decide).** Bugs and oddities in the app that the sweeps found. Each fix comes with a test.

- [ ] **Copyedit highlights ignore the part of speech (Danny to decide).** Found in phase 4 and checked: `getMatchRanges` (`copyedit-mode/pos-matching.ts`) reads `match.offset`, which Compromise 14 never sets (offsets only come from `.json({ offset: true })`). So it always falls back to a regex and highlights every occurrence of a matched word. In "I run every day. The run was long.", both "run"s show as nouns. Fix with the offsets from `json({ offset: true })`, and test it on real `nlp()`.
- [ ] **A list field drops values that don't fit its schema (Danny to decide).** Found in phase 4 and checked in the code: `fieldControl` gives every typed array of strings or numbers the tag input. `ArrayField` shows no tags when the file's list doesn't fit (`['react', 123]` for strings), and for a number list it shows only the numbers (`[1, 'x', 2]`). The first edit then writes only what it showed, dropping the rest. Astro's build would reject such a file anyway, so it's rare. A fix could send a list that doesn't fit its schema to the JSON control, as untyped values already are.
- [ ] **The schema parser loses image and reference fields (Danny to decide).** Found in phase 5 (repros in `phase-5-schema.md`). `parser.rs` finds `image()` and `reference()` by regex over the schema source, and misses them in three cases: a chained schema, which Prettier formats as `z` then `.object({` on the next line (`z.object({…}).strict()`), since `z\.object\s*\(` doesn't match across the break; a regex or template literal holding `/*` or `//`, which the comment stripper takes as a comment; and an unbalanced brace in a string. Images then show as text fields and references lose their collection. The first is common and a one-line regex fix; all three would go if the parser used the oxc parse `content_config` already does.
- [ ] **`ide.rs` won't open paths with `;`, `|`, `&&`, backticks or `$(` (Danny to decide).** `validate_file_path` rejects them as shell injection, but the path is passed to the IDE as one argument with no shell (and Rust escapes arguments to `.cmd` programs on Windows), so it protects nothing and a writer's `Notes; draft.md` can't be opened. Proposed: drop those checks, keep the absolute-path and network-path ones. Unverified, related: on Windows `Command::new("code")` may not find VS Code's `code.cmd`.
- [ ] **A required field inside an optional object shows as missing (Danny to decide).** `schema_merger` marks `meta.author.name` required when `name` is required but `meta` is optional, so `FieldWrapper` flags it as missing when it's empty, though a writer can leave out the whole object. Found in phase 5; the Astro 5 fixture pins today's behaviour. A fix: a nested field is required only when every object above it is.
- [ ] **A URL pasted over a selection keeps trailing spaces in the link text (Danny to decide).** Select "this awesome " (with the space) and paste a URL: `[this awesome ](https://…)`. Found in phase 4, not tested either way now.
- [ ] **A settings change waits about 7s to restart the watcher when a shown listing is failing (Danny to decide).** Found in phase 4, not checked in the app: the change awaits `invalidateQueries`, which waits for the failing refetch's three retries.
- [ ] **`useCollectionEntriesQuery` loads every collection as a file collection until the scan answers (Danny to decide).** Found in phase 4, not checked in the app: wasted `load_file_based_collection` calls for glob collections.
- [ ] **`FileEntry::is_markdown` is unused** (`#[allow(dead_code)]`), and its only test went in phase 5. Delete it.
- [ ] **Typed events:** declare the events with tauri-specta (`collect_events!`), at least `quit-requested` and `file-changed`, so renaming one side is a type error. A code change rather than a test.

### Phase 7: `test-data/`

Done first, out of order, at Danny's request. `check_snapshot` and the path to `test-data/` moved to `src-tauri/src/test_support.rs` for every module's tests.

- [x] **Rename `loaders/` to `project-scan/`** and update every path, README and doc that names it (and the deps-update skill). Fixed its README's claim that the tests check every collection, and the leftover "personal site" comment. The tests now scan a copy without `node_modules` (`Site::copy_of`), so a local run reads the committed data store as CI does. Its committed store holds two absolute paths (`astro-loader-i18n` always stores `contentPath` absolute); AE doesn't read them, so they're left as generated.
- [x] **Snapshot what AE reads from `project-scan/`:** `project_scan_site_matches_the_snapshot` writes each collection's kind, loader, folder and its source, patterns, detected title/description/date/draft fields, schema status and fields to `scan.txt`. Nothing wrong found in it: data collections show their file as a `Missing` folder, which nothing reads for them, and `podcasts.host` has no target collection because it's defined in another file and Astro's JSON schema doesn't say.
- [x] **Snapshot the component corpus:** `dump_all_fixtures` became `fixtures_match_the_snapshot`, writing `mdx-components/components.txt` (356 lines), sorted by name then file and skipping dot folders. The three assertion tests stay as what's right.
- [x] **Count blank lines in the corpus edit check:** an edited key's blank lines after it must survive (deletions may still move them). It found that editing a key turned a whitespace-only blank line after it into an empty one; `splice` now puts the original lines back. The check also requires every file's keys to split apart except the two with anchors, and `inline-lists.md` has a list closing `]` at column 0 (Astro reads it the same). Both mutations from the review now fail the suite.
- [x] `images/photo.heic` stays where it is; the HEIC tests run in CI on macOS (phase 8).
- [x] No Astro 5 or 6 output in `test-data/`: `schema_merger.rs` holds hand-copied samples of each schema format, and the `version-*` projects are checked by driving the app.

### Phase 8: CI and checks

- [ ] **Bindings drift:** `check:all` runs `export_bindings` and fails if `src/lib/bindings.ts` changed.
- [ ] **Run CI's `checks` job on macOS** (the repo is public, so the runners are free), so macOS-only code and APFS behaviour (case-only renames) are tested. The Linux build job still compiles Linux. Check how much slower it is with the Rust cache.
- [ ] **Run the HEIC tests there** (`cargo test heic -- --ignored`) once we've confirmed GitHub's macOS runner can decode HEVC. If it can't, they stay by-hand.

### Phase 9: `bun run app check`

- [ ] A small command in `scripts/app.ts` that resets kitchen-sink's copy and runs five or six data-safety scenarios through the agent bridge against the real dev app, reading the file on disk and the app's state: type and wait (disk has the text; the editor's document and undo history weren't replaced), including bodies starting with blank lines, MDX imports and CRLF; a clean file follows disk; a dirty file wins over an outside write; a frontmatter edit changes only that key's line; switching files saves first; renaming a dirty file keeps the edits. Poll state with a timeout rather than sleeping; on failure print the app's log tail. Run before releases and after touching saving, loading, the watcher or the frontmatter writer. It would have caught the blank-line bug. Task 3 decides where the command finally lives.
- [ ] A short by-hand checklist for quitting (Cmd+Q straight after typing; a save made to fail), in `releases.md`.

### Phase 10: Docs

- [ ] Rewrite `testing.md` around the model above: the levels and what belongs where, the fakes and fixtures (`mockIPC` and the typed helper, `fixtures.ts`, `tempfile`, `test-data/`), naming and table conventions, the files to copy (`useEditorActions.test.tsx`, `editorStore.test.ts`, `projectSwitch.test.ts`, `tag-input.test.tsx`, `JsonField.test.tsx`, `git/remote.rs`, `preferences.rs`, `frontmatter/write.rs`), the snapshot workflow (`UPDATE_SNAPSHOTS=1`, review the diff), the ignored tests and how to run them, and `app check`. Drop the stale query-client advice.
- [ ] Update `test-data/README.md` and the sub-folder READMEs, `AGENTS.md` (scripts, rules that change) and `editor.md` where the data-safety rules name their tests.
- [ ] `bun run check:all` passes; run the suite shuffled once more.
