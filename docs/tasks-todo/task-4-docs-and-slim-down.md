# Developer docs and slim-down

A review of the docs and agent files, then of everything else in the repo that isn't code.

**How we work:** much of this needs Danny's input. For each phase, review, recommend, and settle the decisions with Danny before making changes. Commit only when Danny asks.

## Phase 1: Developer docs, READMEs, AGENTS.md and CLAUDE.md

There was a big rewrite around 2026-10-27 that cut most docs hard (`testing.md` −803 lines, `architecture-guide.md` −615, `ui-patterns.md` −579). Since then feature work has added to them. Sizes before tasks 1–3: `AGENTS.md` 132 lines, `docs/developer/` 16 files and about 1,500 lines, skills about 175 lines, `README.md` 146, `website/AGENTS.md` 143. The biggest additions since the rewrite were `app-data.md` (+229), `releases.md` (+139), `git.md` (new, 124), `editor.md` (+113), `architecture-guide.md` (+110) and `mdx-components.md` (+76).

- Review the READMEs, developer docs and agent-facing files (`AGENTS.md`, `CLAUDE.md`, skills, `website/AGENTS.md`).
- Check each file's git history for additions since the rewrite and judge whether each still belongs.
- Make sure they're still effective, not too large, and free of needless content. Several developer docs matter to humans and agents alike; make sure none has bloated, But also that we haven't slimmed them down so much that they're a poor read for humans.
- Make sure everything tasks 1–3 changed is reflected (task 1 updates the docs that describe test projects as it goes).

- [ ] Review and recommendations
- [ ] Changes Danny approves

## Phase 2: General slim-down & final pass

We did a pass when we moved to the newer tooling. This is a broader look at everything that isn't code: files we no longer need, config files that can shrink because the defaults now cover them, and anything that doesn't help anywhere. What stays should be necessary for the app, helpful for working with AI and maintaining it, or necessary for an open source project like this.

Candidates noted earlier: `.coderabbit.yml`, `.serena/` (gitignored but cloned into worktrees by setup), `.vscode/`, `.git-blame-ignore-revs`, `bunfig.toml`, `components.json`, `knip.json`, `.jscpd.json`, `sgconfig.yml`, `index.html` and `styleguide.html`, `docs/archive/`, `bundle-stats.html` (gitignored build output). `website/` still has `eslint.config.js` and `prettier.config.js` while the app uses Oxlint and Oxfmt.

- [ ] Review and recommendations
- [ ] Changes Danny approves
