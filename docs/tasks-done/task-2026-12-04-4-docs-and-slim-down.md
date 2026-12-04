# Developer docs and slim-down

A review of the docs and agent files, then of everything else in the repo that isn't code.

**How we work:** much of this needs Danny's input. For each phase, review, recommend, and settle the decisions with Danny before making changes. Commit only when Danny asks.

## Phase 1: Developer docs, READMEs, AGENTS.md and CLAUDE.md

There was a big rewrite around 2026-10-27 that cut most docs hard (`testing.md` −803 lines, `architecture-guide.md` −615, `ui-patterns.md` −579). Since then feature work has added to them. Sizes before tasks 1–3: `AGENTS.md` 132 lines, `docs/developer/` 16 files and about 1,500 lines, skills about 175 lines, `README.md` 146, `website/AGENTS.md` 143. The biggest additions since the rewrite were `app-data.md` (+229), `releases.md` (+139), `git.md` (new, 124), `editor.md` (+113), `architecture-guide.md` (+110) and `mdx-components.md` (+76).

- Review the READMEs, developer docs and agent-facing files (`AGENTS.md`, `CLAUDE.md`, skills, `website/AGENTS.md`).
- Check each file's git history for additions since the rewrite and judge whether each still belongs.
- Make sure they're still effective, not too large, and free of needless content. Several developer docs matter to humans and agents alike; make sure none has bloated, But also that we haven't slimmed them down so much that they're a poor read for humans.
- Make sure everything tasks 1–3 changed is reflected (task 1 updates the docs that describe test projects as it goes).

- [x] Review and recommendations: the docs are accurate and evergreen, but `git.md`, the data-safety half of `editor.md` and `app-data.md` have grown into module specs that repeat code comments, with 20–30 bullets at one level
- [x] Changes Danny approves:
  - Fix what's wrong: architecture-guide's "No git", stale names (`FORMAT_EVENT_MAP`, `test_astro5_format_still_works`, `scripts/*.test.ts`), how menu events are typed, the log tag list (cut it), `editor-styles.md`'s URL brackets, `website/AGENTS.md` (GFM, `npx tsx`, its tree), `SECURITY.md` (a reporting channel, no 48-hour promise)
  - `git.md`: keep the product reasoning, the commit model, Pull's promise and Testing; leave the mechanics of running git, pushing and pulling to `runner.rs` and `remote.rs`
  - Split "how AE reads a project" out of `app-data.md` into its own doc; the project settings dialog's UX goes to `ui-patterns.md`
  - Group `editor.md`'s data-safety rules under subheadings, and move module mechanics (YAML splicing, `find_block`) into their modules
  - Trim `agent-tooling.md`'s screenshots internals, `ui-patterns.md`'s Forms inventory and other module detail; one home for each duplicated fact; `editor-styles.md`'s breakpoints as a table; define "AE" in AGENTS.md

## Phase 2: General slim-down & final pass

We did a pass when we moved to the newer tooling. This is a broader look at everything that isn't code: files we no longer need, config files that can shrink because the defaults now cover them, and anything that doesn't help anywhere. What stays should be necessary for the app, helpful for working with AI and maintaining it, or necessary for an open source project like this.

Candidates noted earlier: `.coderabbit.yml`, `.serena/` (gitignored but cloned into worktrees by setup), `.vscode/`, `.git-blame-ignore-revs`, `bunfig.toml`, `components.json`, `knip.json`, `.jscpd.json`, `sgconfig.yml`, `index.html` and `styleguide.html`, `docs/archive/`, `bundle-stats.html` (gitignored build output). `website/` still has `eslint.config.js` and `prettier.config.js` while the app uses Oxlint and Oxfmt.

- [x] Review and recommendations: almost every file is needed; the findings are inside configs, a few of them faults
- [x] Changes Danny approves:
  - Fix: `bunfig.toml`'s `"1d"` (Dependabot's bun rejects it, so the app's JS updates have failed since November), `.jscpd.json` (no `.tsx`, and files over 500 lines skipped), typecheck `vite.config.ts` and fix its type error, `.oxlintrc.json` on Oxlint's defaults instead of the migrated rule list, `sgconfig.yml`'s non-existent `output` key
  - Shrink: `knip.json`, `dependabot.yml`, Tauri v1 keys in `tauri.conf.json`, defaults in `rustfmt.toml`, `clippy.toml`, `.oxfmtrc.json` and `tsconfig.json`, `vite.config.ts`'s mobile-only and template leftovers, `index.html`'s missing icon, `package.json`'s `copyright`, `.coderabbit.yml`'s stale path, `.gitignore`'s template lines, `.vscode/settings.json`, `website/.prettierignore`
  - Keep `tauri.linux.conf.json`, so each platform's config is obvious, and the window settings explicit
  - Delete `docs/archive/`
  - Dependabot: only GitHub Actions version updates (security updates are a repo setting); `bun run deps` and the `deps-update` skill do the rest
  - The bundle visualizer no longer opens a browser tab
  - `SECURITY.md`: GitHub's private vulnerability reporting, kept simple
  - The website stays on ESLint and Prettier (Oxfmt can't format `.astro`), and on MIT
- [x] Done. Notes on how:
  - The Oxlint rules kept are exactly those its defaults don't turn on (checked against `oxlint --rules -f json`). Its defaults found four small things, fixed in `bridge.ts`, `diff.ts`, `FileItem.tsx` and `sonner.tsx`
  - `typecheck` now checks `tsconfig.node.json` too; it writes a `.tsbuildinfo`, now gitignored. `strict` stays in the tsconfigs for readers, though it's the default
  - Facts cut from the docs were checked against the code comments first; three that weren't there went into comments (pasted images as base64, TOML frontmatter, the collection listing's `enabled`)
  - The new doc is `project-scan.md`. The developer docs went from about 30,000 words to 25,000
