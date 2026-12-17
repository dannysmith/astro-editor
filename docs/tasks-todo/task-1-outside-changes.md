# Task 1: Outside changes

When an entry's file changes on disk outside Astro Editor, the writer should see which words changed, edit their way through them, and accept or revert what's left. From [#402](https://github.com/dannysmith/astro-editor/issues/402), on the branch `experiment/ai-provenance` ([#425](https://github.com/dannysmith/astro-editor/pull/425)).

It's an experiment behind a setting. The plan is to get it as close as we can to what we'd ship, then make a pre-release for Danny to use for real writing for a few weeks, and only then decide whether to merge it. Phases 2 to 5 below are the work before that pre-release.

## Background

The motivation is AI agents. Writers increasingly have one in a terminal next to AE: proofreading a draft, rewording paragraphs, or drafting a whole piece from an outline that the writer then rewrites. AE reloads a clean file when it changes on disk, so the new words appear, but nothing says which ones they are.

AE can't know what changed a file, and the feature doesn't try to. It behaves the same whether an agent, VS Code, a sync tool or a script wrote the file. So beyond this section, nothing here, or in the code and UI, talks about agents. It talks about the file on disk.

What the writer needs depends on the situation:

| Situation                         | What you want to see                    | How it's resolved                                |
| --------------------------------- | --------------------------------------- | ------------------------------------------------ |
| Agent proofread my draft          | Each small change, and what it replaced | Glance, accept all, revert the odd one           |
| Agent reworded some paragraphs    | Which paragraphs, and the old version   | Edit through them, or revert some                |
| Agent drafted from my outline     | Which words aren't mine yet             | Rewrite down the page                            |
| Agent touched entries I've opened | Which words changed in each, on opening | Open them one by one                             |
| I pulled, or switched branch      | Nothing                                 | Committed text is accepted by itself (phase 5)   |
| I edited in VS Code               | Ideally nothing, or one click to clear  | Accept all                                       |
| The file changed while I typed    | Both sets of edits kept                 | Merged (phase 3)                                 |

### Where the idea came from

The main inspiration is **iA Writer's Authorship**. iA colours text you didn't write yourself, and as you type over it, it becomes yours, word by word. That's the feel we want: the writer works through changes by writing, and accepting is only a quicker way to leave a change as it is. iA's model doesn't fit AE, though. It stores who wrote what in a block at the end of the file, which in an Astro site would end up in the repo, and AE leaves the writer's files alone. It also tracks ranges of characters as they're written, which can't show deletions or put the old text back, and falls apart when the file changes on disk. There are screenshots of it in `docs/tasks-todo/temporary/ia-reference/` (not committed).

Other things that shaped it (the research with sources is in `docs/tasks-todo/temporary/research-change-ux.md`, not committed):

- **Obsidian's Agent Change Review plugin** is very close to this design: a last-reviewed copy of each note, your own typing moves it forward, a hover with Accept and Revert, and a panel of changed notes.
- **Ink & Switch** (Upwelling, Patchwork) found track changes "visually overwhelming" for prose. Their favourite way to show a deletion was a small glyph you hover over, which is where the caret comes from, and why there's no strikethrough.
- **Word's Simple Markup** shows clean text with a bar in the margin.
- **VS Code, Cursor and Zed** keep an agent's edits pending with Keep and Undo per change, but only for edits their own tools made. Comparing against disk catches everything.
- **What writers dislike:** strikethrough, their own edits highlighted, choosing a mode before editing, marks that can only be cleared a document at a time, and accepting on a timer.

## Words we use

The same words in this doc, the code and the UI:

- **Outside change:** a change to an entry's file made outside AE, by anything. The UI says text "changed on disk". The feature and its switch are **Outside changes**.
- **The document:** the entry's body as it is in the editor.
- **Accepted text** (`accepted` in the code): the entry's body as the writer last accepted it. The changes are the differences between it and the document, and they're what's marked.
- **Base** (`diskContent` in the editor store): the body as AE last read it from, or wrote it to, the file. The document differing from the base means unsaved typing; the file differing from the base means an outside change. Frontmatter has a baseline of its own (`frontmatterBaseline`), which this doesn't touch.
- **Accept** a change: its text goes into the accepted text. **Accept all** accepts every change in the entry. The writer's own typing is accepted as they type.
- **Revert** a change: the accepted text goes back into the document. The tooltip says Revert for changed text, Remove for added text and Restore for removed text.
- **The writer's own spans** (`mine`): what the writer typed over or in place of changed text, which isn't marked.
- **Record:** what AE keeps for an entry between sessions.

`docs/tasks-todo/temporary/outside-changes-explained.html` (not committed) walks through all of this with working examples.

## How it works now

This is what phases 1 to 4 built.

**Store text, not marks.** For each entry there are the changes: where the document differs from the accepted text, each kept with the accepted text it replaced. The accepted text is the document with those put back, and the marks are worked out from the changes, so marks never go into the file and can't drift.

**The changes follow what happens, rather than being diffed again.** CodeMirror says exactly what each edit did, so the diff is only needed for what AE can't see.

- **An outside change** to the open entry comes into the editor as edits, merged into any unsaved ones (`lib/editor/disk-sync.ts`, described in `docs/developer/saving-and-loading.md`). What it changed is added as changes, merged with any change it touches. The text the editor held before it becomes the accepted text (unless there already is one, so several changes in a row add up), and the writer's spans follow it, without what it wrote over. It stays out of the undo history, so undo still reaches the writer's edits from before it.
- **The writer's typing outside a change, including at its edge,** goes into the accepted text, so it's never marked, and Revert leaves it alone: "big" typed against "dog" isn't part of the change.
- **An edit inside a change, or across its edge,** stays in it as the writer's own span, stretching the change over the edit. So does typing at a change's edge that carries on from the writer's own text there, so retyping "lay" as "hound" letter by letter stays one span. Retyped text comes out unmarked, as in iA.
- **An edit that replaces or deletes the whole of a change accepts it**, and a change with nothing left marked (every word retyped, or only whitespace changed) is accepted by itself.
- **Accept** drops a change, so its text stays. **Revert** puts its accepted text back in the document, over the whole change, as a normal edit that saves.
- **Undo** puts the changes back as they were, so undoing Accept, Revert, or typing over a changed word marks it again. The accepted text is a CodeMirror `Text`, so the versions in the undo history share their unchanged lines. An undo that reaches past a change on disk finds its kept changes no longer fit, and diffs instead.
- **Records:** for every entry the writer opens, AE keeps the text on disk as it last had it, and while there are changes not yet accepted, the changes and the writer's spans. A record is written only while the editor holds what's on disk (the document is the base): on load, when the base changes, and on accepting. An entry left with unsaved edits is recorded once its save has written them. An entry opens with its changes as they were; if its file differs from its record, the difference is added as a change on disk would be, so a change made while AE was closed, or while another entry was open, still shows. Records are files in app data, one per entry (`outside-changes/<project id>/`, see `app-data.md`), read as an entry opens; a project's records for files that are gone, and old ones with nothing to accept, are forgotten as it opens. Renaming an entry in AE moves its record, and deleting or creating a file forgets it.
- **With the Git tab on,** a change on disk, or an entry opening with changes, that leaves the entry the same as git's `HEAD` is accepted (`lib/git/committed.ts`).
- **Off, the feature leaves the editor entirely** (a CodeMirror compartment), and AE forgets every record, since they'd be out of date when it's switched back on.

### Diffing prose

A character diff turned one rewritten sentence into 42 fragments. The diff (`lib/editor/prose-diff.ts`, which the merge uses too) runs diff-match-patch twice: over lines, then over words within each run of changed lines, with its semantic cleanup. A fixed typo comes out as one word and a rewritten sentence as one block. Diffing lines first stops the cleanup swallowing an untouched paragraph between two edits. Spaces are tokens of one character each, so a space typed next to a change never joins one in it, and text that was only added is split after each blank line, so each inserted paragraph is a change of its own.

The diff runs for each change on disk, when an entry opens with a changed file, and for an undo whose changes no longer fit; never per keystroke. Typing costs work in proportion to the number of changes: about 0.4 ms a key in a half-rewritten 8,000-word entry, and 0.06 ms in a single rewritten 25 KB paragraph.

### How it looks

A faint tint on changed words, a small red caret where text was removed, and a thin bar in the margin beside each paragraph with changes. Resting the pointer on a change shows what it was, above the paragraph the pointer is on, with Accept and Revert, in the same box as Harper's tooltips. In the Copyedit panel, the switch sits under the part-of-speech highlights, above Harper's checks, and the footer says "3 paragraphs changed on disk · Next · Accept all". The palette has Next Outside Change and Accept All Outside Changes. The switch is in Preferences → Copyedit too.

### The code

- `src/lib/editor/extensions/outside-changes/`: `state.ts` (the accepted text and changes, Accept, Revert, undo), `tooltip.ts`, `records.ts`, `settings.ts`, `index.ts` (marks, records, the switch, publishing to the panel), tests
- `src/lib/editor/prose-diff.ts`: the prose diff
- `src/lib/editor/disk-sync.ts`: following the file on disk and the merge, for every writer (see `saving-and-loading.md`); `save_markdown_content` in `commands/files.rs` checks the body on disk before writing
- `src/lib/editor/extensions/tooltips.ts`: the hover tooltip's box and parts, shared with Harper
- `src/components/editor/Editor.tsx`: loads an entry as it opens, passing what was kept for it into `loadDocument`'s transaction
- `src/components/copyedit/OutsideChanges.tsx`, `src/store/outsideChangesStore.ts`, `CopyeditPane.tsx` in Preferences
- `general.outsideChanges` in the global settings (`preferences.rs`), off by default
- The agent bridge has `outsideChanges()` and `showChange(text)`

### Why not the alternatives

- **Character ranges (iA's model)** can't show deletions or revert, and break when the file changes on disk again.
- **Git as the accepted text** mixes the writer's uncommitted work with the outside changes, loses the marks when the other tool commits, and needs git.
- **`@codemirror/merge`'s unified view** has the same core idea, but looks like code review and works on whole lines. We'd restyle all of it and still need the prose diff and the writer's spans.

## Decisions

- **The body only.** Frontmatter and MDX imports aren't marked or merged. Reading and writing them took a lot of work to get right, and the feature is for prose. A change on disk to frontmatter or imports while the entry has unsaved edits is still written over by the next save, as it is today.
- **Only entries AE has had open.** Showing changes in entries AE has never opened would mean keeping a copy of every content file. Not doing it.
- **Nothing in the file list or the Git tab.** The feature stays separate from git, apart from the one rule below.
- **Committed text counts as accepted** (phase 5). With the Git tab on, a change on disk that leaves the entry the same as git's `HEAD` is accepted rather than marked: once it's committed, it's settled. This covers pulls, branch switches and stashes, and also a tool that commits its own edits, which is fine. The rule belongs to the Git feature, which the outside changes code asks. With the Git tab off, or no repo, it doesn't apply.
- **Changes found when an entry opens are marked**, for now. This is the one open question: it's what you want after a tool has edited a draft while AE was closed, and noisy when the change was the writer's own. The git rule takes away most of the noise. Real use will settle it (phase 6); the alternative is to offer them ("Changed on disk since you last had it open · Show changes").
- **Formatting-only changes are marked**, like any other.
- **One switch for the whole app,** not per entry: AE doesn't keep settings for individual files, which would drift from what's on disk. Off by default.
- **Hover for the tooltip**, as for spelling, plus a keyboard command (phase 5).
- **The tint is Grammar's blue**, since every other editor colour is taken. With the right sidebar closed, the margin bars and tooltips are the only signs of changes, which is fine.
- **Retyped words come out unmarked word by word**, as in iA, which is what the writer's own spans are for.
- **Where the writer and the file both changed the same words,** both versions are kept side by side, the one from disk marked (phase 3).
- **Renaming an entry outside AE loses its record**, since AE sees a new entry. That's expected.

## Phases

### Phase 1: Prototype

- [x] Accepted text, prose diff, writer's own spans, changes accepting themselves
- [x] Records between sessions (in localStorage for now)
- [x] One visual style
- [x] Tooltip per change with Accept and Revert, built on Harper's
- [x] Undo and redo for accepting, reverting and the writer's own typing
- [x] Summary in the Copyedit panel's footer, switch in the panel and in Preferences
- [x] Reviews of the code (bugs), the approach, and simplicity, and fixes for what they found
- [x] One set of words for it everywhere
- [x] Testing in the app: outside changes, editing through, tooltip actions, undo, switching entries, reloading, switching off and on
- [x] A second round of reviews, and fixes
- [x] Pull request, with CI and CodeRabbit's review

### Phase 2: Quick fixes from CodeRabbit

CodeRabbit's review of #425 found 15 things. These five are in code the later phases keep, and are small:

- [x] The palette's outside changes commands can stay missing after a change arrives, since the palette's command list doesn't depend on the paragraph count. Put the count in the command context
- [x] Hovering a changed word right after a removal caret shows Restore for the caret. `changeAt` should prefer a marked word under the pointer, and fall back to a caret next to it
- [x] Token ids in `word-diff.ts` wrap after 65,535 distinct tokens, which garbles the diff. Treat a run with too many tokens as one change instead
- [x] The word diff cache's key can't tell `("a", "b\0c")` from `("a\0b", "c")`. Use nested maps
- [x] The agent bridge's `showChange` misses a one-character change

The rest are dealt with where the code they're about changes:

- Opening an entry whose body is empty doesn't restore its record, and an empty entry opened after another can inherit its marks, with Restore putting the other entry's text into it: fixed in phase 3, where opening an entry always resets the marks
- A record is written for the entry being left before its save has succeeded: fixed in phase 3, where records follow the base
- The writer's spans for deleted text are lost on reload, and the line diff runs on every keystroke: gone in phase 4, which has no spans for deleted text and no diff per keystroke
- An oversized record evicts every other one, a failed record move interrupts a rename, and switching off forgets records before the setting has saved: phase 5, when records move to app data
- Changes can't be accepted or reverted from the keyboard, and the tooltip's buttons ignore Enter and Space: phase 5

### Phase 3: Follow the file on disk, and merge into unsaved edits

Today a change on disk replaces the whole document. The undo history is wiped, including an Accept the writer just made; the cursor keeps its character offset rather than its place in the text, so a paragraph added above moves it; and the scroll position is lost. If the entry has unsaved edits, the change is ignored and the next save writes over it, so it's lost and nothing says so. Editing through marks keeps the entry unsaved for the auto-save delay after every keystroke, so the feature makes all of this more likely.

This phase treats the file on disk like a collaborator, the way CodeMirror applies another person's edits. It changes AE for every writer, whether or not outside changes is on, and could ship without the rest of this.

**What a three-way merge does, plainly.** When the file on disk changes while the writer has unsaved typing, there are three versions: the base, the document, and the file. AE works out what the writer changed since the base, and what changed on disk since the base. Where they changed different places, both apply: the writer's typing stays, the change on disk lands in the editor, and auto-save writes the result. Where both changed the same words, both versions are kept side by side.

- [x] **Keep a base:** the body as AE last read it from or wrote it to the file, set on loading an entry and after each successful save
- [x] **Apply a change on disk as edits.** On a watcher event, diff the base against the file's body with the prose diff to get a CodeMirror `ChangeSet`, map it through the writer's unsaved edits (the diff of the base against the document, empty when the entry is clean), and dispatch it as one transaction, annotated as an outside change and kept out of the undo history. The file's body becomes the base. The cursor and selection are mapped, the scroll position stays, and CodeMirror maps the undo history through the change rather than losing it
- [x] **Conflicts:** where both changed the same words, mapping keeps both insertions, side by side. A toast says the entry changed on disk while the writer was typing, since with outside changes off nothing else would. No conflict rules and no merge library: diff-match-patch's `patch_apply` silently dropped the writer's edit when both changed the same word
- [x] **Check before saving.** The watcher's event can arrive after a save has started. So `save_markdown_content` is given the base, and, under `ENTRY_IO`, reads the file and compares its body before writing. If it differs, it writes nothing and returns what's there; the frontend merges it as above and saves again. Frontmatter and imports are written as today
- [x] **Opening an entry** is still a load, with a fresh undo history. It always resets the outside changes state and restores that entry's record, even when its text matches what the editor already holds
- [x] **The outside change annotation** (`diskChange`) replaces `Editor.tsx`'s guess at why text loaded (`opened`, `changed`, `other`). On that transaction, the outside changes field takes the document from before it as the accepted text if there isn't one, and maps the writer's spans through it, dropping what it wrote over. `changesOnLoad` and `carryMine` stay only for an entry opening, which carries the spans from its record to the text on disk
- [x] **Records follow the base:** written when the base changes (a load, a successful save, a merge), so unsaved text is never recorded as what's on disk
- [x] **Performance:** one prose diff per change on disk, plus one of the writer's unsaved edits when the entry is dirty, and one extra read and parse of the file per save, in Rust. Nothing per keystroke
- [x] **Tests:** the merge cases (different places, the same words, the writer deleted what the file changed, the file deleted what the writer is editing), the race where a save starts before the watcher event, a clean entry keeping its cursor and scroll, undo after a change on disk undoing the writer's last edit and leaving the change, and undoing an Accept after a change on disk. Check what undoing an edit in text the file has since rewritten does, and that it can't lose text
- [x] **A developer doc for files on disk:** move "Auto-save and data safety" out of `editor.md` into `docs/developer/saving-and-loading.md`, add the base and the merge, and point to it from `editor.md`, `architecture-guide.md` and `AGENTS.md` (whose rule "Unsaved edits are never overwritten" gains "changes on disk are merged into them"). This goes in now, not with the feature's docs, since it changes how AE behaves for everyone
- [x] Update "How it works now" above
- [x] An adversarial review of the save and merge path (`temporary/review-phase3-bugs.md`, not committed), and fixes: the base is taken as a write runs, it's the body as it reads back, a failed write is undone, reads are ordered by when they started, and a change on disk the writer's edits already hold is made once

### Phase 4: Marks that follow the writer's edits

The diff runs again on every keystroke, and throws the previous changes away. CodeMirror already says exactly what the writer did; the diff is only needed for what AE can't see. Re-diffing is why the writer's spans need rules about words typed against a change, deleted changed text, and carrying on, and why Revert takes words typed directly against a change. It also lets an edit in one place move marks somewhere else: two rewritten sentences with an untouched one between them are two changes, but trim the middle sentence and the cleanup swallows it, marking the writer's own words and merging the two changes into one (`docs/tasks-todo/temporary/review3-approach.md`, not committed).

- [x] **Diff only when the changes can't be known otherwise:** a change on disk, an entry opening whose file changed since its record, and an undo whose kept changes no longer fit. Between those, the changes are kept and follow each transaction
- [x] **A change on disk adds what it changed** as changes, merged with any they touch, from the diff phase 3 already made
- [x] **The writer's edits follow one set of rules.** Typing at a change's edge is outside it, so it goes into the accepted text and Revert leaves it alone. An edit inside a change stays in it, as the writer's own span. An edit across a change's edge stretches the change over it. A change whose text is all the writer's own, or the same as its accepted text, is accepted
- [x] **The writer's spans shrink to typing inside a change.** `joinsWord`, the empty spans for deleted text and `carryMine` go. The carrying-on rule stays in a narrow form: typing at a change's edge stays in it only where the writer's own text in it ends there, or retyping the end of a change letter by letter would leave the letters after the first outside it, and Revert would leave them behind
- [x] **Undo and redo put back the changes as they were,** kept with the accepted text in the history, rather than diffing again: a diff would join words typed against a change to it. They're used only if they still fit the document; an undo past a change on disk diffs instead. The history maps what it holds through each change on disk as if it were in the document then, so the effect isn't mapped at all, which also fixed undo past a change on disk throwing
- [x] **Records keep the changes too,** for the same reason: an entry opens with its changes as they were, and a change on disk since its record is added as one would be (`carried`)
- [x] **Property tests** (fast-check) with random text, changes on disk and writer edits, checking that: text the writer typed is never marked; an edit outside a change leaves the other changes as they were; Accept all leaves the accepted text equal to the document; reverting everything leaves the document equal to the accepted text; undoing back to the load gives the load's marks; and storing a record and reopening the same text gives the same marks
- [x] **Performance:** work per keystroke in proportion to the number of changes, not the length of the entry. Drop the word diff cache if nothing needs it. Check typing in a rewritten 8,000-word entry and a single rewritten 25 KB paragraph
- [x] **If this ends up as more code and more rules than what it replaces, stop** and keep re-diffing, with the property tests. It came out about 75 lines longer (with the diff cache gone), with fewer rules, each of which gives the same answer for the same edit; the property tests hold over 300 random runs each. Kept
- [x] Update "How it works now" above

### Phase 5: Ready for a pre-release

- [x] **Records in app data, through Rust,** rather than localStorage, which WebKit caps at about 5 MB for everything the app keeps there. One file per entry in `outside-changes/<project id>/`, named by a hash of the path relative to the project, which the file holds too (`src-tauri/src/outside_changes.rs`), written on the same events as before. Reading one is a round trip, so it's read as its entry opens, which is nearly always done before the text loads; one that isn't is put back as it arrives, unless the writer has typed meanwhile. No migration: the production app never had localStorage records
- [x] **Keep records tidy:** as a project opens, forget records whose file is gone, and those with nothing to accept not written for 90 days. A record with changes not yet accepted stays while its file does. No size budget. Reset All Preferences forgets them too, since the setting goes back to off
- [x] **The record fixes from CodeRabbit:** a record that can't be moved or kept is logged and never interrupts a rename or a save, and switching the feature off forgets records only once the setting has saved
- [x] **Committed text counts as accepted** (see Decisions): with the Git tab on, a change on disk, or an entry opening with changes, that leaves the entry with nothing changed against `HEAD` is accepted, from the Git tab's own `git_state` (`lib/git/committed.ts`). Checked in the app: an accepted edit, then `git checkout` of the entry, is marked for a moment and then accepted
- [x] **Keyboard:** Show Outside Change in the palette shows the tooltip of the change at the cursor with Accept focused (Tab to Revert, Escape back to the text), and Next Outside Change shows the tooltip of the change it goes to, leaving focus in the text. The tooltip buttons, Harper's too, act on click, so Enter and Space work. No keyboard shortcut yet
- [x] **Input methods:** tested with the transactions CodeMirror makes while composing (each step replacing the last), inside a change and against one. Not yet tried with a real input method, which only the app can show
- [x] **Another round of reviews** (bugs, the approach, simplicity: `temporary/review4-bugs.md` and `review4-approach.md`, not committed), and fixes:
  - Typing just before and just after a change on disk joined into one undo step, whose undo marked the writer's text as removed on disk: a change on disk now starts a new step
  - Two removals left at one place (the text between them deleted) were accepted or reverted together, and Revert put back only one: they're joined into one
  - The open entry reloaded with different text (an MDX import typed at the top of the body reads back into the import block) went back to its record, undoing the session's accepts: it now comes in as edits, and records are only put back as an entry opens
  - A record held for an entry left with unsaved edits survived switching the feature off, and didn't follow a rename: it's forgotten and moved with the rest
  - Record reads waited for pruning, quitting didn't wait for record writes, and one failed write stopped the rest: fixed
  - Records no longer keep the accepted text, which is their text with the changes put back, so they're about half the size; `Editor.tsx` and `loadDocument` no longer know about the feature; the "already held" check in the merge is tighter; merges, retried saves, the git rule and a record put back too late are logged
- [x] **CodeRabbit's second review of #425**, and fixes:
  - An earlier save's retry after a change on disk could write after the save the writer's switch started, losing what they typed; that save could also write over the change on disk. Finding, merging and saving again is now one turn in the write queue, writing the newest text
  - An empty entry opened after another kept its marks, since the load didn't change the text
  - The merge took a change on disk that was the start of the writer's ("dog" against "dogma") as already made; only identical changes are now
  - Redo of typing, after a change on disk, cleared the marks from disk; undo and redo whose saved changes no longer fit are followed as edits
  - A review of the save rework (`temporary/review5-save.md`, not committed) found: a save asked for during a rename waited for it before queueing, so a later save could write first and the earlier one's old frontmatter landed last; undoing a Revert after a later change on disk left the text it put back unmarked; quitting didn't wait for a queued save of an entry just left; a left entry's merge could use an older base than its text; reads were ordered by the clock, which a millisecond can't split; a conflict in an entry left mid-save showed no toast. All fixed
  - Editing a frontmatter field read the whole body each keystroke; the open file's text reading back was refused while a pull paused editing; a record read while a change on disk arrived was dropped; Next didn't reach a removed last paragraph's caret; record commands ran on Tauri's async threads
- [ ] `bun run check:all`, CI, then `bun run prerelease` from the branch (see `releases.md`)

### Phase 6: Use it for real

Danny writes with the pre-release for a few weeks: proofreading, rewording, drafting from an outline, several entries, switching entries, restarting, with git and without. Note what feels wrong or breaks and fix it. Settle whether changes found when an entry opens are marked or offered. Then decide whether to ship it.

### Phase 7: Ship

Only once we've decided to:

- [ ] `docs/developer/editor.md`: bring the outside changes section up to date
- [x] `docs/developer/app-data.md`: the records (done with phase 5, since Reset All Preferences forgets them)
- [ ] `docs/developer/architecture-guide.md`, if anything in it changed
- [ ] The website: a page on outside changes, and the merge in the docs on saving
- [ ] Release notes
- [ ] Move this doc to `docs/tasks-done/` and merge #425

## Known gaps

After the phases above, these remain:

- **Frontmatter and imports** changed on disk while the entry has unsaved edits are written over by the save (see Decisions).
- **A save's check can read a file another program is halfway through writing** in place (truncating it first, as VS Code and shell redirects do). The watcher waits 500 ms after the last event, but the check doesn't, so the half-written body is merged as a deletion and the rest arrives as an insertion, leaving the writer's edits in that range as a pair side by side. Rare, since it needs a save and an outside write within milliseconds.
- **A save under way when the file is deleted in AE** can still write it back, as saves could before; a retry after a change on disk makes that moment a little longer.
- **Another program writing in the moment between a save's check and its write** is written over. AE can only order its own reads and writes.
- **Quitting gives saves five seconds,** after which Rust quits anyway (so a hung webview can't stop it), now including saves already queued for an entry just left. On a disk slow enough for that, a save can be cut off, as the open entry's own save always could.
- **Hard-wrapped prose** reflowed on disk marks the rewrapped lines, and counts each line as a paragraph.
- **Switching the feature off** forgets every record in one click, with no undo.
- **Undoing typing past a change on disk** is followed as an edit, since the changes saved with it no longer fit: it never marks the writer's text and keeps the marks from disk, but undoing typing over a changed word doesn't mark the word again. Undoing an Accept past a change on disk works the changes out with a diff, which can mark letters typed directly against a changed word.
- **A change on disk with thousands of separate edits** (a find-and-replace across a long entry) takes a while to mark, since each edit is checked against the changes so far: about a second for ten thousand.
- **Renaming an entry not open, while a project's records are being tidied as it opens,** can lose that entry's record if the tidying reaches it between the rename and the record moving.
- **Switching the feature off and on again within moments**, before the setting has saved, keeps the records; and if forgetting them fails, it's logged and they stay, to be put back when it's switched on again.
- **A conflict with the feature off** leaves both versions run together ("darkrain") with a toast that doesn't say where.
- **A record still being read when the writer starts typing** in a just-opened entry isn't put back, and its marks are lost: putting it back would take the typing for a change on disk. Reading one is a single small file, started as the entry opens, so the writer would have to type within a few milliseconds.
