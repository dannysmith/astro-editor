# Task 1: Outside changes

When an entry's file changes on disk outside Astro Editor, the writer should see, when they come back to AE, which words changed, edit their way through them, and accept or revert what's left. From [#402](https://github.com/dannysmith/astro-editor/issues/402).

This is an experiment on `experiment/ai-provenance`. A working version is in the app behind a setting (Copyedit panel → Outside changes). The aim is to get it good enough to use for real writing, use it for a while, and only then decide whether this is the approach to ship.

## Background

The motivation is AI agents. Writers increasingly have one in a terminal next to AE: proofreading a draft, rewording paragraphs, or drafting a whole piece from an outline that the writer then rewrites. AE reloads a clean file when it changes on disk, so the new words appear, but nothing says which ones they are.

AE can't know what changed a file, and the feature doesn't try to: it behaves the same whether an agent, VS Code, a sync or a script wrote the file. So beyond this section, nothing here (or in the code and UI) talks about agents. It talks about the file on disk.

What the writer needs depends on the situation:

| Situation                         | What you want to see                    | How it's resolved                         |
| --------------------------------- | --------------------------------------- | ----------------------------------------- |
| Agent proofread my draft          | Each small change, and what it replaced | Glance, accept all, revert the odd one    |
| Agent reworded some paragraphs    | Which paragraphs, and the old version   | Edit through them, or revert some         |
| Agent drafted from my outline     | Which words aren't mine yet             | Rewrite down the page                     |
| Agent touched 8 pages of a site   | Which entries changed                   | Go through them one by one                |
| I edited in VS Code / git pulled  | Ideally nothing, or one click to clear  | Accept all                                |
| The file changed while I typed    | Both sets of edits kept                 | Merge (phase 3)                           |

### What other tools do

The full research with sources is in `docs/tasks-todo/temporary/research-change-ux.md` (not committed), with iA's screenshots in `ia-reference/` next to it.

- **iA Writer Authorship** colours text you didn't write, and typing over it makes it yours, word by word. There's no accept or reject and deletions aren't shown. Authorship is stored in a block at the end of the file, which AE won't do: it would write into the writer's files.
- **Obsidian's Agent Change Review plugin** is almost exactly this design: a "last reviewed" copy of each note, your typing moves it forward, a hover with Accept and Revert, and a panel of changed notes. On install it records every note as reviewed.
- **Ink & Switch (Patchwork, Upwelling)** found track changes "visually overwhelming" for prose. Their favourite was deletions as a small glyph you hover. They avoid strikethrough.
- **Word's Simple Markup** shows clean text with a bar in the margin.
- **VS Code, Cursor, Zed** keep agent edits pending with Keep/Undo per change, but only for edits made by their own tools. A diff against disk catches everything.
- **What writers dislike:** strikethrough, highlighting their own edits, choosing a mode before editing, marks that can only be cleared a document at a time, auto-accept timers.

## Words we use

The same words in this doc, the code and the UI:

- **Outside change:** a change to an entry's file made outside AE, by anything. The UI says text "changed on disk". The feature and its switch are **Outside changes**.
- **Accepted text** (`accepted` in the code): the entry's text as the writer last accepted it. The changes are the diff between it and the document.
- **Accept** a change: its text goes into the accepted text. **Accept all** accepts every change in the entry. The writer's own typing is accepted as they type.
- **Revert** a change: the accepted text goes back into the document. The tooltip says Revert for changed text, Remove for added text and Restore for removed text.
- **The writer's own spans** (`mine`): what the writer typed over or in place of changed text, which isn't marked.
- **Record:** what AE keeps for an entry between sessions.

## How it works

**Store text, not marks.** For each entry there's the accepted text, plus the writer's own spans. Every mark is derived from a diff of the accepted text against the document, so marks can never touch the file and can't drift.

- **An outside change** to the open, clean entry: the text the editor held becomes the accepted text (unless there already is one, so several changes in a row add up), and the new text loads.
- **The writer's typing** is accepted as they type (mapped through the diff), so it's never marked. That includes typing next to changed text: if that change is later reverted, the writer's words stay. Typing where text was removed leaves the removal marked, and Restore puts the removed text back before what was typed.
- **Typing over changed text**, typing a word directly against a changed word (no space between, which a diff would join to it), typing where the writer has just deleted changed text, and carrying on from any of those, is tracked as the writer's own spans instead, since a diff can't tell where in the accepted text those words would go. Retyped text comes out unmarked, as in iA. The spans are kept until a later outside change writes over them, so a diff that lines up differently doesn't mark the writer's words again.
- **A change with nothing left marked** (every word retyped or deleted, or only whitespace changed) is accepted by itself. Editing through is the main way to deal with changes; accepting is a shortcut.
- **Accept** copies a change's text into the accepted text. **Revert** copies the accepted text back into the document, over the whole change, as a normal edit that saves. Both work on exact changes, never line ranges: splicing by lines corrupted the accepted text whenever a change crossed a line break.
- **Undo** keeps the accepted text in step: undoing accepting, reverting, or the writer's own typing puts it back as it was, so undoing typing over a changed word marks the word again.
- **The undo history holds a version of the accepted text for every edit.** It's a CodeMirror `Text`, so versions share their unchanged lines, rather than each being a copy of the entry.
- **Records:** for every entry the writer opens, AE keeps the text on disk as it last had it, and while there are changes not yet accepted, the accepted text and the writer's spans. Records are written whenever the editor holds what's on disk: when an entry loads, when it's saved (including the save on quit), when the accepted text changes but the document doesn't (accepting, or undoing it), and as another entry opens, since AE saves the entry left as it switches. Closing an entry writes nothing, since its unsaved edits are either saved first or thrown away. Opening an entry whose file differs from its record marks the difference, so a change made while AE was closed, or while another entry was open, shows. The writer's spans are carried through that difference. Renaming an entry in AE moves its record, and deleting or creating a file forgets it. Records keep to a budget of about a million characters, dropping the oldest first, so they can't crowd out the rest of what AE keeps in localStorage.
- **Off, the feature leaves the editor entirely** (a CodeMirror compartment), and AE forgets every record: records left from before would be out of date when it's switched back on, and would mark the writer's own edits made meanwhile as outside changes.

Why not the alternatives:

- **Ranges per character (iA's model)** can't show deletions or revert, and break when the file changes outside AE again.
- **Git as the accepted text** mixes the writer's uncommitted work with the outside changes, loses the marks when the other tool commits, and needs git. It may be useful as a fallback for entries AE has never opened.
- **`@codemirror/merge`'s unified view** has the same core idea, but looks like code review and works on whole lines. We'd restyle all of it and still need the prose diff and the writer's spans.

### Diffing prose

A character diff turned one rewritten sentence into 42 fragments. The diff (`outside-changes/word-diff.ts`) runs in two passes: lines first, then words within each run of changed lines, with diff-match-patch's semantic cleanup. A fixed typo comes out as one word and a rewritten sentence as one block. Diffing lines first stops cleanup swallowing an untouched paragraph between two edits, and line breaks are tokens of their own so a last line that gained a newline still matches.

Spaces are tokens of one character each, so a space the writer types next to a change never joins a space in it. Text that was only added is split after each blank line, so each inserted paragraph is a change of its own.

The diff runs on every keystroke while there are changes. Each run's word diff is cached, so typing re-diffs only the paragraph being edited: about 1.5 ms a key in a rewritten 8,000-word document, down from about 40. diff-match-patch gives up on a minimal word diff after 50 ms, which caps a single huge rewritten paragraph (25 KB) at about 50 ms a key.

### How it looks

One style: a faint tint on changed words, a small red caret where text was removed, and a thin bar in the margin beside each paragraph with changes (moved out past the `##` on headings). Resting the pointer on a change shows what it was, above the paragraph the pointer is on, with Accept and Revert. The tooltip shares its box and parts with Harper's. In the Copyedit panel, the switch sits under the part-of-speech highlights, above Harper's checks, and the footer says "3 paragraphs changed on disk" with Next (to the first mark in the next paragraph) and Accept all. The palette has Next Outside Change and Accept All Outside Changes, for when the sidebar is closed. The switch is in Preferences → Copyedit too.

### The code

- `src/lib/editor/extensions/outside-changes/`: `state.ts` (the accepted text and changes, accepting changes with nothing left marked, accept and revert, undo), `word-diff.ts`, `tooltip.ts`, `records.ts`, `settings.ts`, `index.ts` (decorations, keeping records, following the switch, publishing to the panel), tests
- `src/lib/editor/extensions/tooltips.ts`: the hover tooltip box and parts, shared with Harper
- `src/components/editor/Editor.tsx`: tells an entry opening from its file changing on disk, and passes the accepted text into `loadDocument`'s transaction
- `src/components/copyedit/OutsideChanges.tsx`, `src/store/outsideChangesStore.ts`, `CopyeditPane.tsx` in Preferences
- `general.outsideChanges` in the global settings (`preferences.rs`), off by default
- The agent bridge (the dev tool for driving the app) has `outsideChanges()` and `showChange(text)`

## Phases

### Phase 1: Get the prototype into shape

- [x] Accepted text, prose diff, writer's own spans, changes accepting themselves
- [x] Records between sessions (in localStorage for now; see phase 4)
- [x] One visual style
- [x] Tooltip per change with Accept and Revert, built on Harper's
- [x] Undo and redo for accepting, reverting and the writer's own typing
- [x] Summary in the Copyedit panel's footer, switch in the panel and in Preferences
- [x] Reviews of the code (bugs), the approach, and simplicity, and fixes for what they found
- [x] One set of words for it everywhere (see above)
- [x] Testing in the app: outside changes, editing through, tooltip actions, undo, switching entries, reloading, switching off and on
- [x] A second round of reviews (bugs, and the approach and language), and fixes

### Phase 2: Use it for real

Danny writes with it for a few hours in different situations (proofreading, rewording, drafting from an outline; several entries; switching entries; restarting) and notes what feels wrong or breaks. Fix those. Then step back and decide whether to keep this approach, and settle the decisions below.

### Phase 3: Merge outside changes into unsaved edits

This is data safety and stands on its own, so it could ship first or without the rest.

**The problem.** When the file on disk changes while the editor has unsaved typing, AE ignores the change (unsaved edits win), and the next auto-save writes over it. The outside change is gone and nothing says so. It's wider than the body: the save also writes back the frontmatter and MDX imports AE holds, so an outside change to `tags` or `draft`, or an added import, is lost the same way. The window is short (typing plus the auto-save delay), but tools that write files often write in bursts while you work, and a writer editing through marks keeps the file dirty, so it will happen.

**What a three-way merge does, plainly.** AE remembers the exact text it last read from or wrote to the file: the *base*. When the file on disk changes under unsaved typing there are three versions: the base, the editor's text, and the file on disk. AE works out what changed in the editor since the base and what changed on disk since the base. Where those are in different places, it applies both: the writer's typing stays, the change on disk lands in the editor (marked, if outside changes is on), and auto-save writes the result. Where both changed the same words, it's a conflict: the editor's words stay, and the words on disk aren't thrown away (see below).

**What it needs:**

- **Check before writing.** The watcher's event can arrive after a save has started, so the save itself must read the file first. If it's no longer the base, merge, then write. That's what actually stops the overwrite. A gap of milliseconds remains between reading and writing.
- **Apply outside changes as small edits, not a reload.** Today a change on disk replaces the whole document and starts the undo history afresh. Applied as the diff's changes instead, kept out of the undo history, the cursor, scroll and undo survive, clean or dirty. The approach review suggests this for every outside change: the merge is then the change on disk mapped through the editor's unsaved changes, in CodeMirror. Where both changed the same word, both versions survive side by side, with the one from disk marked, so the writer resolves it by editing. That needs no conflict rules, but leaves odd text like "darkrain" to fix. node-diff3 is the alternative that flags a conflict instead. diff-match-patch's `patch_apply` silently dropped the editor's edit when both changed the same word, so not that.
- **Merge by part.** The body word by word. Frontmatter key by key, with the value on disk winning for any key the writer didn't edit. MDX imports: the version on disk.
- **An exact base.** AE writes frontmatter back through its own serialiser, so the base must be what AE wrote, per part, not what the editor shows.

**Implications:**

- Text can move under the cursor while you type: a paragraph above you changes. The cursor is mapped, so it stays put relative to your words.
- The rule "unsaved edits are never overwritten" still holds. What changes is that outside changes stop being lost.
- With outside changes on, a merged change is marked like any other. With it off, merged changes appear silently, as they do for a clean file today.

**To decide:** what happens to the words on disk in a conflict when outside changes is off: a toast and a recovery file, or always show them as a change.

### Phase 4: Make it shippable

- Keep the records in app data through Rust rather than localStorage (WebKit caps that at about 5 MB for everything the app keeps there, and a docs site's text can pass it). Key them by project id and relative path rather than absolute path, prune records for files the scan no longer finds, and age out records with no changes left to accept
- Docs: `docs/developer/editor.md` (how outside changes fit with loading and saving), `app-data.md` (the records), the user docs on the website

### Later, undecided

- **Entries AE has never opened** ("eight pages changed"). Needs a copy of every content file's text, compared on scan and on watcher events. The cost is noise: a `git pull`, a branch switch or a find-and-replace marks dozens of entries, so it would need accept all for the project, and AE's own Pull counting as accepted.
- **Frontmatter changes** show nothing today, though `title`, `description`, `draft` and dates are often what changes. At least a footer line ("Frontmatter changed: title, draft"); at most a dot on changed fields with the old value on hover.
- **Showing changed entries in the file list** ("4 paragraphs changed" under the title).
- **The Git tab** could use the same marks to show changes since the last commit.

## Decisions to make

Several of these come from the approach review, which is in `docs/tasks-todo/temporary/review-approach.md` (not committed) with its scenarios.

- **Mark changes found when an entry opens, or offer them?** Changes AE sees happen while an entry is open are what this is for. Changes found on opening an entry also catch a branch switch, a pull, a stash, or a record from months ago, all of which mark the writer's own work. The approach review suggests marking only changes AE sees happen, plus changes not yet accepted, and for changes found on open, a footer line such as "Changed since you last opened it, 3 weeks ago · Show changes". It's marked automatically for now, so real use will show how noisy it is.
- **Ignore changes that came from git.** If the file matches git's `HEAD` after a change, it came from a checkout, pull, stash or reset, so don't mark it. Changes made by an editor or a tool are uncommitted when they're written.
- **Formatting-only changes** (Prettier's `*` to `_`, list markers) are marked. They could be accepted by themselves.
- **Hover or click for the tooltip.** Hover matches spelling and doesn't get in the way of clicking into a change to edit it.
- **The tint is the same blue as Grammar's.** Every other editor colour is taken by Harper or the part-of-speech highlights.
- **With the right sidebar closed**, the margin bars are the only sign of changes, and only in view. Enough, or does it want a quiet indicator, faded like the title bar?
- **The writer's own spans** exist only so retyped words come out unmarked, and they're the subtlest part. If that matters less than it seems, "an edited paragraph counts as accepted when the cursor leaves it" needs only the accepted text.

## Known gaps

- **A change on disk while the file has unsaved edits** is ignored, then saved over, so it's never marked (phase 3). Editing through keeps the file dirty for the auto-save delay after each keystroke, so a second outside change that lands then is lost.
- **Reverting a change puts back the whole of what was there,** including over words the writer retyped in it, or typed directly against it with no space between ("big" typed against "dog" goes with "dog"). Undo brings them back.
- **An entry whose body is empty** doesn't get its record back when it opens.
- **Renaming an entry outside AE** loses its record: AE sees a new entry.
- **The switch in the Copyedit panel** forgets every record in one click, with no undo.
- **Hard-wrapped prose** reflowed on disk marks the rewrapped lines, and counts each line as a paragraph.
- **Input methods (IME)** are untested: the marks next to the text being composed are recomputed on every step.
- **Records from the first commit** (which stored `baseline`) lose their changes not yet accepted.
