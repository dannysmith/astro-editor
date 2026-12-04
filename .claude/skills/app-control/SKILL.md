---
name: app-control
description: See and drive the running Astro Editor dev app with `bun run app`, using screenshots in light and dark mode, a UI outline, clicking, typing, commands, the test projects, the component styleguide and searchable logs. Use whenever a change affects the UI, when checking how something looks or behaves in the real app, when reproducing a bug, or when reading the app's logs.
---

# App control

`bun run app` drives the dev app that Danny keeps running with `bun run tauri:dev`. It talks to a debug-only bridge inside the app over localhost, so it works from the sandbox, doesn't need the app focused and never steals focus. Run `bun run --silent app help` for every command and flag (`--silent` drops bun's script echo).

**Never start the dev server.** If `app status` says the app isn't running, ask Danny to start `bun run tauri:dev` in your checkout (the error names it). After Rust changes, `tauri dev` rebuilds and restarts the app by itself; poll `app status` until it answers.

**Worktrees:** every checkout has its own dev app (a dev slot), and `bun run app` always drives the one for the checkout it runs in, so you never drive another session's app. `app status` shows the slot, port and branch. The screenshots, the copies in `temp-test-projects/` and the logs are this checkout's too. The external copies in `temp-external-test-projects-for-astro-editor/`, next to the main checkout, are shared by every worktree.

## The loop for UI work

1. Get the app into the right state: `app open-project`, `app open articles/2025-06-01-markdown-syntax`, `app run toggle-left-sidebar`
2. Make the change. Vite hot-reloads the frontend
3. `app shot <name>` saves a PNG for each theme to `docs/tasks-todo/temporary/`. Read both images. Danny sees the same files
4. Check behaviour with `app state` and `app tree` rather than more screenshots where you can. Both are much cheaper to read

Always check light **and** dark (`shot` does both by default). Give shots descriptive names.

## Commands

| Command | What it does |
| --- | --- |
| `status` | App, version, window size and theme, and the checkout's slot, port and branch |
| `state` | Project, file, dirty flag, panels, modes, theme, editor selection, open dialogs and toasts |
| `tree` | Outline of the visible UI. Controls get `[n]` refs for `click @n` and `fill @n` |
| `shot [name]` | Light and dark PNGs. `--theme=light\|dark`, `--size=WxH` |
| `shots [name...]` | Retake the website's screenshots in light and dark from `scripts/app/shot-list.ts`, with a contact sheet in `docs/tasks-todo/temporary/`. Needs `bun run test-projects external demo`. `--list`, `--out=<dir>`, `--setup <name>` (add `--theme=dark` for its dark version) then `--restore` for native UI |
| `open-project [path]` | Defaults to `temp-test-projects/kitchen-sink` |
| `reset` | Recreates kitchen-sink's copy and reloads the project |
| `open <file>` | Relative to the project or its `src/content`. The extension is optional |
| `run <id>` / `run --list` | Command palette commands. The most robust way to do things |
| `type <text>` / `key <combo>` | Type at the editor cursor; send `mod+b`, `escape`, `mod+shift+p` to the focused element |
| `cursor solid` / `cursor blink` | Show the editor's cursor in screenshots. It's otherwise hidden while the window is in the background |
| `click @n \| <selector> \| --text=…` / `fill <target> <value>` | When no command does the job |
| `resize WxH` | Logical pixels. The window's minimum is 1000x700 |
| `goto <path>` / `reload` | Load another dev-server page (`goto /` returns to the app); reload the page |
| `styleguide [section...]` | Shoot styleguide sections in both themes, then return to the app |
| `diff <a> <b>` | Pixel diff of two PNGs, or of two folders of shots matched by name. Writes diff images for pairs that differ |
| `logs` / `logs --crashes` | See below |
| `eval <js>` | Escape hatch: run JS in the page. `window.__agentBridge` holds the API the commands use |

## Test projects

`app open-project` opens `temp-test-projects/kitchen-sink`, a gitignored copy of `test-projects/kitchen-sink` that's yours to edit freely; `app reset` puts it back. It has every field type and control, odd YAML, all the Markdown and MDX syntax, sorting cases and a big collection, and its `AGENTS.md` says what's where. `test-projects/README.md` lists the others (a realistic site, a Starlight site, unusual layouts, older Astro versions), how to reset their copies, the external copies for the Git tab, and how to set a project's settings in one command, since a new worktree's dev app starts with none. Don't open or edit Danny's real projects unless he asks.

## Styleguide

`localhost:1420/styleguide.html` (the slot's port in a worktree) shows every UI component the app uses in each state, one section per page (`?section=<id>`), overlays rendered open. Use `app styleguide` (or `app styleguide select menus`) when changing shared components. To compare, shoot a baseline first (`app styleguide --out=docs/tasks-todo/temporary/baseline`), make the change, shoot again, then run `app diff docs/tasks-todo/temporary/baseline docs/tasks-todo/temporary`. It pairs each baseline shot with the newest shot of the same name, reports which are the same and boxes what changed (in image pixels, 2x on retina). Repeat shots of an unchanged page are pixel-identical, so any difference is real; look at the diff image (`docs/tasks-todo/temporary/diff/`) and the new shot to judge it. After `goto /styleguide.html?section=…`, `tree`, `click` and `key` work there too. Sections live in `src/styleguide/`; add to them when adding components.

## Logs

When something misbehaves, read the logs before guessing:

- `app logs` shows warnings and errors from the last 30 minutes, repeats collapsed
- `--source=rust|js|dev`: Rust, the webview (including `console.*`, marked `[console]`), or the `tauri:dev` terminal (Vite and cargo, including compile errors)
- `--level=debug`, `--since=2h`, `--grep=watcher`, `--limit=200`, `--full`
- `logs --crashes` summarises macOS crash reports

Reading logs doesn't need the app running.

## Linux

To see or check the app on Linux, run this checkout's dev app on Ubuntu in Docker. These call `docker`, so run them outside the sandbox:

- `bun run linux up` starts it, building the image and the app the first time (which takes a while). Run it again after changing code
- `bun run linux app <command>` runs any command above in the container. `shot` includes the native title bar and GTK menu bar
- `bun run linux down` when you're done; add `--purge` to free the disk its build uses

Danny can watch over VNC at the address `up` prints. Details in `docs/developer/agent-tooling.md`.

## Limits and gotchas

- **Native UI can't be captured or driven:** menus, the file picker, and `ask()` confirmations (e.g. deleting from the file context menu). Native dialogs wait for Danny, so don't trigger them; use `run` or the store-level actions instead
- **Vibrancy isn't captured.** Snapshots show the webview, and the layout paints its own background, so this rarely matters
- **Synthetic input:** native menu accelerators (`Cmd+1` etc.) don't fire from `key`; use `run`. Events are untrusted, so anything checking `isTrusted` ignores them
- **After editing `src/lib/agent-bridge/`, run `app reload`.** The API object is created once per page load. Also reload if HMR hasn't picked up a change
- **The window may be hidden behind others.** That's fine: snapshots still render. It's why `idle` doesn't wait on animation frames, and why every command runs inside `withFrames` (Base UI popups wait on frames to open, take focus and unmount). Plain `eval` doesn't, so drive popups with `click` and `key` rather than dispatching events from `eval`, or wrap the snippet in `await window.__agentBridge.withFrames(async () => …)`. A popup that opened while the page loaded (the styleguide's open overlays) won't take focus until the window is visible

## How it works

The internals, and how to add a command, are in `docs/developer/agent-tooling.md`. In short:

- `src-tauri/src/agent_bridge/`: debug-only HTTP server on `127.0.0.1` with a per-run token in `agent-bridge.json` in the dev app data folder. Endpoints are eval, native WKWebView snapshot, and window size, appearance and navigation
- `src/lib/agent-bridge/`: the `window.__agentBridge` API. `page.ts` works on any page; `api.ts` adds the app actions
- `scripts/app/`: the CLI
