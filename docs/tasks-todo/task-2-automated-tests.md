# Automated tests review

A review of the automated tests on both sides (Vitest and Rust) with a test engineer's mindset. We've never looked at the suite as a whole: most tests were added while building the features they cover, sometimes to check an implementation against a large corpus of realistic data, which doesn't automatically make them good regression tests. This is separate from the test projects (task 1), which are for using the app by hand or when an agent is driving the dev app.

**How we work:** The planning of this needs Danny's input. Discuss the options, settle the approach and write it into this doc **before** doing the work. Commit only when Danny asks.

## Where we are

- About 1,185 Vitest tests in 101 files and 482 Rust tests, 5 of them `#[ignore]`d (counts from before task 1).
- Task 1 moved everything the tests read into `test-data/` at the root: `frontmatter/` (the frontmatter corpus, `values.txt`, `astro-values.mjs`), `mdx-imports/` (import blocks, `blocks.txt`, tiny sites per import style), `mdx-components/` (real-world components, plus `handwritten/`, the old dummy project's components, which `reads_handwritten_components` reads), `images/photo.heic`, and `loaders/` (the Astro site the `data_store.rs` and `collections.rs` tests scan, with its committed `.astro/data-store.json`). `test-data/README.md` says what each is for.
- The rule from task 1: nothing in `test-projects/` is used by automated tests.

## Goals

- **Inventory:** the levels and kinds of test we have (unit tests next to their source, `__tests__/` integration tests, the `scripts/` tests, Rust module tests, corpus and snapshot tests such as `values.txt` and `blocks.txt`, the git tests against real repos, ignored tests run by hand) and how fixtures are done in each (`src/test/fixtures.ts`, `tempfile`, `test-data/`, the global mocks).
- **Approach & Achitecture**. Based on the inventory and analysis above, let's critically think about our test architecture and setup and approach here and come up with a mental model and general way of thinking about test, it may be that we're already in a good position here.
- **Value:** find tests that are very unlikely to catch a regression (testing a mock, restating the implementation, duplicates across levels) and slim them down as needed.
- **Fragility:** tests depending on the date or timezone, real timers, the filesystem, ordering, data that may change, or global mocks a test can pass against unnoticed; circular dependencies between tests and setup.
- **`test-data/`:** keep it a top-level home for realistic corpora, since running regressions against a wide corpus of real data is valuable and any level of test can use it. Decide:
  - what `loaders` becomes: renamed and perhaps expanded into the one Astro site for testing how AE reads a project's config, data store and `.astro/` output, or partly replaced by smaller tests. The plain-file corpora (frontmatter, MDX components) stay separate from it: they come from many sites with schemas and imports we don't install, so they couldn't build inside one site. We should review the structure of each of these and also think about the value in them.
  - whether `images/photo.heic` moves next to the Rust tests that use it. All three (`converts_a_heic_photo` in `heic.rs`, and the add and paste tests in `commands/files.rs`) are `#[ignore]`d because sandboxes block macOS's HEVC decoder, so neither `check:all` nor CI runs them
- **Output:** a potentially slimmer, perhaps reorganised suite, and clear rules in `testing.md` for what to test at which level and how to do fixtures, and a clear mental model for how testing works in this application.

## Phases

### Phase 1: Review

- [ ] Various independent reviews, written up in `docs/tasks-todo/temporary/`
- [ ] Go through the findings with Danny and record the decisions here

### Phase X: [TO PLAN]

To plan from the decisions.
