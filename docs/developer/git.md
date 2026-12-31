# Git

The Git panel is an experiment: a Git tab in the right sidebar, switched on per project with the `gitPanel` project setting. It's for technical writers who have git and a local checkout: see the open entry's state, commit it with the files it uses, and push. Project Settings shows what AE found out about git for the project. While the setting is off, AE runs no git commands for that project.

## What it's for, and what it isn't

AE is for writing, so git earns a place only for the moments a writer hits while writing: has this entry changed, and is it committed; commit this finished piece with its images and nothing else; bring in what's changed upstream before committing; don't forget to push. Branches, merges and conflicts are where a writer should switch to a git tool, since getting them wrong loses work or breaks a shared repository. So the tab doesn't check out, discard, stash, make merge commits, switch or create branches, push a new branch for the first time, resolve conflicts or sign in. Nothing in it is automatic, and there's no git UI outside the tab and Project Settings, apart from toasts for a finished push or pull.

It's for two kinds of writer: someone with their own blog repository that deploys on push, and a contributor to a docs site in a folder of a library's monorepo, with other people's changes, hooks, signing and a protected `main`. So a project folder that isn't the repository's root is the normal case. Writers with no terminal or git setup would need AE to own sign-in and the clone, which is a different product.

The commit model is Markdown Monster's: only the open document is ticked, and the writer can tick more. Obsidian Git's auto-sync is where its users meet conflicts, and Front Matter CMS's single Sync button commits everything and pulls, which is wrong for a shared repository.

## Using the system `git`

AE runs the user's own `git` as a child process (`src-tauri/src/git/`), rather than a library like libgit2. Credentials (osxkeychain, `gh auth`, SSH agents), hooks, commit signing, `includeIf` configs, LFS, worktrees and submodules then behave as they do in a terminal, and AE needs no auth code. The cost is that git must be installed, which is fine for this audience. Git's config is the only source of truth: AE stores nothing about git except the setting, and when git doesn't work it shows git's own message rather than working around it.

### Finding `git` and the user's environment

An app opened from the Dock gets launchd's bare environment: a `PATH` without Homebrew or the version managers whose `node` a hook may call, and none of what the user's shell sets up, such as `SSH_AUTH_SOCK` for 1Password's SSH agent, `GIT_SSH_COMMAND`, `GNUPGHOME` or a proxy. Without those, push fails with `Permission denied (publickey)` while it works in the terminal. So `shell_env.rs` asks the user's login shell for its environment once, as VS Code does, and every git command runs with it. Changes to the user's shell setup are seen after restarting AE.

`git` is the first one on that `PATH`, the same one the terminal runs, so AE reads the same system config. On macOS, `/usr/bin/git` is a stand-in that opens Apple's installer dialog when the command line tools are missing, so AE checks for them first, and a git too old for the commands AE uses is reported as such.

`tauri dev` starts the app with the terminal's `PATH`, so a broken lookup can hide in development. Check changes to it in a release build opened from the Dock.

### Running git

Every command goes through `git::runner`, which runs it so it can't hang AE or misread its paths (`runner.rs` and `process.rs` have the details and the reasons):

- **Never interactive, and never forever.** No terminal, no prompts, and a timeout that stops the hooks and credential helpers it started too, giving git time to remove its lock files.
- **AE's paths are literal and its output readable.** A file named `a*.md` is that file, paths come back unquoted, messages are in English, and `status` never takes `index.lock` from a terminal's git.
- **Hooks run as they do in the terminal.** The commands that run hooks (`commit`, `push`, `merge`, `rebase`, `pull`) get none of those settings, since a hook inherits git's environment: a lint-staged-style hook's `'*.md'` would otherwise match only a file literally named `*.md`. They take no paths from AE, so they don't need them.
- **Success is the exit code,** never an empty stderr: git prints warnings and hints when it succeeds.

## Finding the repository

`git::repo::discover` asks git from the project folder, which looks up through parent folders, so a site in `docs/` of a monorepo is found. If the repository ignores the project's folder, the project is treated as not being in one: otherwise anything committed from a site kept in an ignored folder would land in the parent repository, which may be a different project altogether.

An entry that belongs to another repository can't be committed from the tab, which says so: one whose real path is outside the repository (a folder symlinked in), or one inside a submodule or other repository nested in it.

Every command that changes the index takes explicit paths. Never `add -A`, `commit -a`, or anything else repository-wide.

## Keeping the Git tab current

People commit from other apps while they write, often side by side, so the tab can't wait for AE to be focused again. While it's showing (`useGitRefresh`), it reads git again when:

- **The git folder changes** (`git_watch_start`), which covers commits, staging, branch switches, and pushes and fetches, which move remote refs. Our own status never writes the index, so reading git can't wake the watcher.
- **The project watcher sees a content file change,** AE's own saves included.
- **The window is focused again.** TanStack Query's own refetch on focus listens for `visibilitychange`, which switching apps doesn't fire in a desktop window, so the hooks listen for the window's `focus`.

These often come together, so they're gathered into one read. Only the refresh button spins its icon; reads that happen by themselves are quiet. The panel is inside `<Activity>`, so when the tab is hidden the watcher stops.

Images and other non-content files changed by another app aren't seen until one of those happens, since the project watcher only reports `.md` and `.mdx`. The refresh button covers it.

## Which files go with the entry

The entry's commit ticks the files it uses: the entry, files its text refers to as the editor has it, and the folder of a `folder/index.md` entry. Other content files never join, even when the entry links to them. `lib/git/entry-files.ts` says how references are matched. A file AE copied in for the entry this session stays offered, unticked, after it's taken out of the text, since it's usually still on disk (`gitPanelStore.added`). The panel works out the list in a store selector that returns only the paths, so typing doesn't re-render it.

## Staging and committing

The tab follows git's own two steps, so what's committed is never a surprise. **Stage** saves the entry, then `git add`s the entry and the ticked files. The card then shows everything in the index, read from git across the whole repository, with anything AE didn't stage marked "staged outside AE": `git commit` takes the whole index, and a monorepo may have work staged outside the site. **Cancel** unstages the paths AE staged. **Commit** saves again, stages the same paths again (so edits saved while the card was open go in), and runs a plain `git commit`. The commit is exactly what the card shows: a file the entry starts using after Stage isn't added, but the card names it with a Stage button.

- **Plain `commit`, not `commit --only <paths>`:** with `--only`, a `pre-commit` hook that reformats and re-stages a file leaves the index holding the pre-hook version, and status shows the file changed straight after committing. After a commit, AE reloads the open entry from disk if it has no unsaved edits, since a hook may have rewritten it.
- **One entry at a time.** Only one entry can have files staged by AE, since one commit takes everything staged. With another entry's files staged, the tab says so, with Open and Cancel. Staging follows an entry AE renames, and an entry renamed this session brings its old path along, ticked: git sees a rename as a deletion and an addition, and committing only the new path would leave the deletion behind.
- **Writes run one at a time across the app,** with longer timeouts than reads, since hooks, signing and slow networks take time. None runs while git is in the middle of a merge, rebase, cherry-pick or revert: AE would otherwise finish or abort the user's own. Git's message is shown as it is: a refusing hook's output, a missing identity, a held `index.lock`.

## Pushing and pulling

The repository strip at the top of the tab has Pull and Push (`git::remote`), shown when the branch has an upstream and git isn't in the middle of something, with counts of the commits each would move.

**Push** pushes the branch, and only it, to where a plain `git push` would, and refuses where `git push` would. A draft made with `git switch -c draft origin/main` tracks `main`, and pushing it there could publish it. A rejection because the remote has commits we don't gets its own message pointing at Pull; anything else shows git's message.

**Pull** only ever does what can't go wrong, so a writer is never left with a half-done merge or rebase to sort out in a tool they may not know:

1. Fetch while the writer goes on writing, then pause editing (see "Editing pauses while git rewrites files" in `saving-and-loading.md`) and save the entry.
2. Refuse, changing nothing, if uncommitted changes touch files the upstream changed, or if the upstream would overwrite a file that's here but not tracked.
3. Only behind: fast-forward. Ahead too: rebase the writer's commits onto the upstream, putting uncommitted changes aside and back, so they're on top before pushing. Refused when there's a merge to rebase or anything staged.
4. If the rebase stops on a conflict or times out, abort it, putting everything back, and name the files both sides changed. Only AE's own rebase is ever aborted.
5. Read the entry again from disk and resume editing.

`remote.rs` has each check and why it's needed. Pull doesn't offer a merge commit, or a way through conflicts: those are for the writer's git tool.

**Project Settings** shows who commits are made as, the way git decides it, with where each value is set, and the hooks a commit or push runs. **Check remote** there tests the remote, only when pressed, since it uses the network and credentials.

## Testing

Rust tests build throwaway repositories with the real `git` (`git::test_repos`): a temp folder git can't look above, with the global and system config ignored, so they never read the developer's config or touch their repositories.

For trying it in the app, use repositories outside this checkout. This checkout is itself a git repository, and its test projects are inside it, so a Git panel opened on them would see, and could commit to, astro-editor itself. Never try it on a real site's repository either.

`bun run test-projects external <project>` makes an external copy (see `test-projects/README.md`): a git repository with the history in the project's `.git-history.sh` (the helpers are in `scripts/lib/git-history.sh`), pushed to a bare remote in `temp-external-test-projects-for-astro-editor/remotes/`, so pushing works offline. The histories count back from a fixed date, so the commits are the same whenever a copy is made. Setup commits are never signed and never run the user's hooks. `--no-git` leaves the copy with no repository at all.

| Project | What its external copy shows |
| --- | --- |
| `demo` | The website's screenshots (see `agent-tooling.md`): its own git identity with no signing or hooks, a commit to push, an article mid-edit with new images and one no longer used, and the Copyedit draft untracked |
| `dummy` | The everyday case: commits by two authors with a rename, a commit to push, a commit on the remote the copy hasn't pulled (so a push is rejected until it pulls), and an uncommitted edit |
| `kitchen-sink` | Hooks: `pre-commit` strips trailing spaces from staged Markdown and stages it again, and `pre-push` refuses while `.block-push` exists. Also someone's unrelated work: a staged `astro.config.mjs` and an unstaged `README.md` |

Play "another app" with `git -C <copy> …`, always with the full path, never `cd` and a bare `git`. To play another writer, clone the bare remote somewhere in the same folder, then commit and push there. Open a copy with `bun run app open-project <copy>`, and check `bun run app state` shows a project there before driving the app.

Some cases have no copy, since the Rust tests cover most of them. Make them by hand in the same folder when you need them:

- **A site in a subfolder of a bigger repository:** `git init` a folder, copy a test project into a subfolder of it and commit. Open the subfolder.
- **A site the parent repository ignores:** the same, with the subfolder in the parent's `.gitignore`.
- **A submodule, and detached HEAD:** make an external copy, then `git submodule add` its bare remote into another repository (with `-c protocol.file.allow=always`). Open the submodule, and `git -C <submodule> checkout --detach` for detached HEAD.
