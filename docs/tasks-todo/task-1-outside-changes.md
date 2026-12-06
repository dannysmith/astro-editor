# Task 1: Outside changes

When an AI agent (or VS Code, or anything else) changes an entry on disk, the writer should see, when they come back to AE, which words they didn't write, edit their way through them, and accept or revert what's left. From [#402](https://github.com/dannysmith/astro-editor/issues/402).

This is an experiment on `experiment/ai-provenance`. A working version is in the app behind a setting (Copyedit panel → Outside changes). The aim is to get it good enough to use for real writing, use it for a while, and only then decide whether this is the approach to ship.

## Background

Writers increasingly have an agent in a terminal next to AE: proofreading a draft, rewording paragraphs, or drafting a whole piece from an outline that the writer then rewrites. AE reloads a clean file when it changes on disk, so the agent's words appear, but nothing says which ones they are.

What the writer needs depends on the situation:

| Situation                         | What you want to see                    | How it's resolved                         |
| --------------------------------- | --------------------------------------- | ----------------------------------------- |
| Agent proofread my draft          | Each small change, and what it replaced | Glance, accept all, revert the odd one    |
| Agent reworded some paragraphs    | Which paragraphs, and the old version   | Edit through them, or revert some         |
| Agent drafted from my outline     | Which words aren't mine yet             | Rewrite down the page                     |
| Agent touched 8 pages of a site   | Which entries changed                   | Go through them one by one                |
| I edited in VS Code / git pulled  | Ideally nothing, or one click to clear  | Mark all reviewed                         |
| Agent wrote while I was typing    | Both sets of edits kept                 | Merge (phase 3)                           |

### What other tools do

The full research with sources is in `docs/tasks-todo/temporary/research-change-ux.md` (not committed), with iA's screenshots in `ia-reference/` next to it.

- **iA Writer Authorship** colours text you didn't write, and typing over it makes it yours, word by word. There's no accept or reject and deletions aren't shown. Authorship is stored in a block at the end of the file, which AE won't do: it would write into the writer's files.
- **Obsidian's Agent Change Review plugin** is almost exactly this design: a "last reviewed" copy of each note, your typing moves it forward, a hover with Accept and Revert, and a panel of changed notes. On install it records every note as reviewed.
- **Ink & Switch (Patchwork, Upwelling)** found track changes "visually overwhelming" for prose. Their favourite was deletions as a small glyph you hover. They avoid strikethrough.
- **Word's Simple Markup** shows clean text with a bar in the margin.
- **VS Code, Cursor, Zed** keep agent edits pending with Keep/Undo per change, but only for edits made by their own tools. A diff against disk catches everything.
- **What writers dislike:** strikethrough, highlighting their own edits, choosing a mode before editing, marks that can only be cleared a document at a time, auto-accept timers.

## How it works

**Store text, not marks.** For each entry there's one string, the *baseline*: the text as the writer last reviewed it. Every mark is derived from a diff of the baseline against the document, so marks can never touch the file and can't drift.

- **An outside change** to the open, clean entry: the text the editor held becomes the baseline (unless there already is one, so several agent passes become one review), and the new text loads.
- **The writer's typing** goes into the baseline too (mapped through the diff), so it's never marked. That includes typing next to an agent's words: if it later reverts that change, the writer's words stay.
- **Typing over or in place of changed text**, and carrying on from there, is tracked as the writer's own spans instead, since a diff can't tell where in the baseline those words would go. Retyped text comes out unmarked, as in iA. The spans are kept until an outside change writes over them, so a later diff that lines up differently doesn't mark the writer's words again.
- **A change with nothing left marked** (every word retyped or deleted, or only whitespace changed) goes into the baseline by itself. Editing through is the main way to review; accepting is a shortcut.
- **Accept** copies a change's text into the baseline. **Revert** copies the baseline's text into the document, as a normal edit that saves. Undo takes back either. Both work on exact changes, never line ranges: splicing by lines corrupted the baseline whenever a change crossed a line break.
- **Kept between sessions:** for every entry the writer opens, AE keeps the text on disk as it last had it, and any pending review. They're written whenever the editor holds what's on disk: when an entry loads, when it's saved (including the save on quit), when accepting leaves the text as it was, and as another entry opens. Opening an entry whose file differs from what AE kept shows the difference, so a change made while AE was closed, or while another entry was open, is marked. The writer's spans are carried through that difference.
- **Off, the feature leaves the editor entirely** (a CodeMirror compartment), and AE forgets everything it kept: records left from before would be out of date when it's switched back on, and would mark the writer's own edits made meanwhile as outside changes.

Why not the alternatives:

- **Ranges per character (iA's model)** can't show deletions or revert, and break when the file changes outside AE again.
- **Git as the baseline** mixes the writer's uncommitted work with the agent's, loses the marks when the agent commits, and needs git. It may be useful as a fallback for entries AE has never opened.
- **`@codemirror/merge`'s unified view** has the same core idea, but looks like code review and works on whole lines. We'd restyle all of it and still need the prose diff and the writer's spans.

### Diffing prose

A character diff turned one rewritten sentence into 42 fragments. The diff (`outside-changes/word-diff.ts`) runs in two passes: lines first, then words within each run of changed lines, with diff-match-patch's semantic cleanup. A fixed typo comes out as one word and a rewritten sentence as one block. Diffing lines first stops cleanup swallowing an untouched paragraph between two edits, and line breaks are tokens of their own so a last line that gained a newline still matches.

The diff runs on every keystroke while a review is pending. Each run's word diff is cached, so typing re-diffs only the paragraph being edited: about 1.5 ms a key in a rewritten 8,000-word document, down from about 40. diff-match-patch gives up on a minimal diff after 50 ms, which caps a single huge rewritten paragraph (25 KB) at about 50 ms a key.

### How it looks

One style: a faint tint on changed words, a small red caret where text was removed, and a thin bar in the margin beside each paragraph with something to review (moved out past the `##` on headings). Resting the pointer on a change shows what it was, with Accept and Revert (Remove for added text, Restore for removed). The tooltip shares its box and parts with Harper's. The Copyedit panel has the switch next to Harper's checks, and its footer says how many paragraphs changed, with Next and Mark all reviewed. The switch is in Preferences → Copyedit too.

### The code

- `src/lib/editor/extensions/outside-changes/`: `state.ts` (the review, settling, accept and revert, undo), `word-diff.ts`, `tooltip.ts`, `records.ts` (what's kept between sessions), `settings.ts`, `index.ts` (decorations, keeping records, following the switch, publishing to the panel), tests
- `src/lib/editor/extensions/tooltips.ts`: the hover tooltip box and parts, shared with Harper
- `src/components/editor/Editor.tsx`: tells an entry opening from its file changing on disk, and passes the review into `loadDocument`'s transaction
- `src/components/copyedit/OutsideChanges.tsx`, `src/store/outsideChangesStore.ts`, `CopyeditPane.tsx` in Preferences
- `general.outsideChanges` in the global settings (`preferences.rs`), off by default
- The agent bridge has `outsideChanges()` and `showChange(text)` for driving it from `bun run app eval`

## Phases

### Phase 1: Get the prototype into shape

- [x] Baseline model, prose diff, writer's own spans, changes clearing themselves
- [x] Kept between sessions (in localStorage for now; see phase 4)
- [x] One visual style
- [x] Tooltip per change with Accept and Revert, built on Harper's
- [x] Undo and redo for accepting and reverting
- [x] Summary in the Copyedit panel's footer, switch in the panel and in Preferences
- [x] Reviews of the code (bugs), the approach, and simplicity, and fixes for what they found
- [x] Testing in the app: agent edits, editing through, tooltip actions, undo, switching entries, reloading, switching off and on

### Phase 2: Use it for real

Danny writes with it for a few hours in different situations (an agent proofreading, rewording, drafting; several entries; switching entries; restarting) and notes what feels wrong or breaks. Fix those. Then step back and decide whether to keep this approach, and settle the decisions below.

### Phase 3: Merge outside changes into unsaved edits

This is data safety and stands on its own, so it could ship first or without the rest.

**The problem.** When a file changes on disk while the editor has unsaved typing, AE ignores the change (unsaved edits win), and the next auto-save writes over it. The agent's edit is gone and nothing says so. It's wider than the body: the save also writes back the frontmatter and MDX imports AE holds, so an agent's change to `tags` or `draft`, or an added import, is lost the same way. The window is short (typing plus the auto-save delay), but agents write in bursts while you work, and a writer editing through marks keeps the file dirty, so it will happen.

**What a three-way merge does, plainly.** AE remembers the exact text it last read from or wrote to the file: the *base*. When the file changes under unsaved typing there are three versions: the base, yours (the editor) and theirs (the disk). AE works out what you changed since the base and what they changed since the base. Where those are in different places, it applies both: your typing stays and their edit lands in the editor (marked, if outside changes is on), and auto-save writes the result. Where you both changed the same words, it's a conflict: your words stay, and theirs aren't thrown away (see below).

**What it needs:**

- **Check before writing.** The watcher's event can arrive after a save has started, so the save itself must read the file first. If it's no longer the base, merge, then write. That's what actually stops the overwrite. A gap of milliseconds remains between reading and writing.
- **Apply outside changes as small edits, not a reload.** Today a change on disk replaces the whole document and starts the undo history afresh. Applied as the diff's changes instead, kept out of the undo history, the cursor, scroll and undo survive, clean or dirty. The approach review suggests this for every outside change: the merge is then `theirs.map(ours)` in CodeMirror, and where both changed the same word both versions survive side by side, with theirs marked, so the writer resolves it by editing. That needs no conflict rules, but leaves odd text like "darkrain" to fix. node-diff3 is the alternative that flags a conflict instead. diff-match-patch's `patch_apply` silently dropped the writer's edit when both changed the same word, so not that.
- **Merge by part.** The body word by word. Frontmatter key by key, with theirs winning for any key the writer didn't edit. MDX imports: theirs.
- **An exact base.** AE writes frontmatter back through its own serialiser, so the base must be what AE wrote, per part, not what the editor shows.

**Implications:**

- Text can move under the cursor while you type: a paragraph above you changes. The cursor is mapped, so it stays put relative to your words.
- The rule "unsaved edits are never overwritten" still holds. What changes is that outside edits stop being lost.
- With outside changes on, a merged edit is marked like any other. With it off, merged edits appear silently, as they do for a clean file today.

**To decide:** what happens to their version on a conflict when outside changes is off: a toast and a recovery file, or always show it as a change.

### Phase 4: Make it shippable

- Keep the records in app data through Rust rather than localStorage (WebKit caps that at about 5 MB for everything the app keeps there, and a docs site's text can pass it). Key them by project id and relative path rather than absolute path, prune records for files the scan no longer finds, move them when AE renames an entry, and age out records with no pending review
- Palette commands for next paragraph and mark all reviewed, since with the sidebar closed there's no way to reach them
- Docs: `docs/developer/editor.md` (how the review fits with loading and saving), `app-data.md` (the records), the user docs on the website

### Later, undecided

- **Entries AE has never opened** ("agent edited eight pages"). Needs a copy of every content file's text, compared on scan and on watcher events. The cost is noise: a `git pull`, a branch switch or a find-and-replace marks dozens of entries, so it would need "mark all reviewed" for the project, and AE's own Pull counting as reviewed.
- **Frontmatter changes** show nothing today, though `title`, `description`, `draft` and dates are among the commonest agent edits. At least a footer line ("Frontmatter changed: title, draft"); at most a dot on changed fields with the old value on hover.
- **Showing changed entries in the file list** ("4 paragraphs changed" under the title).
- **The Git tab** could use the same marks to show changes since the last commit.

## Decisions to make

Several of these come from the approach review, which is in `docs/tasks-todo/temporary/review-approach.md` (not committed) with its scenarios.

- **Mark changes found when an entry opens, or offer them?** Live changes (the watcher sees a file change while it's open) are almost always the agent. Changes found on opening an entry also catch a branch switch, a pull, a stash, or a record from months ago, all of which mark the writer's own work. The approach review suggests marking only live changes and pending reviews, and for changes found on open, a footer line such as "Changed since you last opened it, 3 weeks ago · Show changes". It's marked automatically for now, so real use will show how noisy it is.
- **Ignore changes that came from git.** If the file matches git's `HEAD` after a change, it came from a checkout, pull, stash or reset, so don't mark it. An agent's edit is uncommitted when it's written.
- **Formatting-only changes** (Prettier's `*` to `_`, list markers) are marked. They could count as reviewed.
- **Hover or click for the tooltip.** Hover matches spelling and doesn't get in the way of clicking into a change to edit it.
- **The tint is the same blue as Grammar's.** Every other editor colour is taken by Harper or the part-of-speech highlights.
- **With the right sidebar closed**, the margin bars are the only sign of changes, and only in view. Enough, or does it want a quiet indicator, faded like the title bar?
- **The writer's own spans** exist only so retyped words come out unmarked, and they're the subtlest part. If that matters less than it seems, "an edited paragraph counts as reviewed when the cursor leaves it" needs only the baseline.

## Known gaps

- Undoing your own typing over an agent's word brings the word back unmarked.
- Typing glued to an agent's word ("dog" to "dogs") counts as part of its change.
- Text you type right after your own retyped words, when that's also right next to an agent's change, can go with that change when you revert it.
- An entry whose body is empty doesn't get its kept review back when it opens.
- Renaming an entry loses its kept review.
- Input methods (IME) are untested: the marks next to the text being composed are recomputed on every step.
- A caret is only hoverable within about a character of it.
