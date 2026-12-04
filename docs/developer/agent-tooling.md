# Agent tooling

Dev builds include tooling that lets coding agents (and you) see and drive the running app from the terminal: screenshots, a UI outline, clicks and typing, a component styleguide and searchable logs. None of it ships in release builds. For day-to-day usage, see the `app-control` skill (`.claude/skills/app-control/SKILL.md`) or run `bun run app help`.

## Dev identity

`bun run tauri:dev` runs `scripts/tauri-dev.sh`, which applies `src-tauri/tauri.dev.conf.json` and then an overlay for the checkout's dev slot (below). In the main checkout that gives dev builds their own identifier (`is.danny.astroeditor.dev`) and product name ("Astro Editor Dev"), so they get their own:

- app data and preferences: `~/Library/Application Support/is.danny.astroeditor.dev/`
- logs: `~/Library/Logs/is.danny.astroeditor.dev/`
- window state and single-instance socket

The installed app and the dev build can run side by side without touching each other's state. Keep window settings out of the overlay (see Tauri config in `cross-platform.md`).

The identity comes from the overlay; the agent bridge and window title depend on it being a debug build. `tauri:dev` gives you both. Debug builds skip the automatic update check, and title the window with the slot and branch, e.g. "Astro Editor (Dev · main)". They never send telemetry, which only official release builds have compiled in (see `releases.md`). The branch is the one checked out when `tauri:dev` started.

Dev builds don't register the `astro-editor://` URL scheme: macOS hands links to the installed app. To try a link in the dev app, call `window.__openUrl(url)`, from `bun run app eval` or the Web Inspector. It runs the same handler as a real link (`useDeepLink`); only the OS's part, including launching the app from a link, needs a signed build.

### Worktrees and dev slots

Each git worktree of the repo can run its own dev app alongside the others. `scripts/lib/dev-slot.ts` works out which one a checkout owns, so `tauri:dev` and `bun run app` need no flags or setup beyond `bun run setup`, and it doesn't matter what created the worktree.

| Slot | Checkout       | Identifier                    | Product name       | Vite port  |
| ---- | -------------- | ----------------------------- | ------------------ | ---------- |
| 0    | main           | `is.danny.astroeditor.dev`    | Astro Editor Dev   | 1420       |
| 1–4  | a worktree     | `is.danny.astroeditor.dev<n>` | Astro Editor Dev n | 1420 + 10n |

- **The identifier** gives each slot its own app data (and so agent bridge file), logs and single-instance socket. Two dev apps with the same identifier would share preferences, and the second would hand over to the first and quit. WKWebView storage (theme, panel sizes) is keyed by origin, so the port separates it too.
- **The main checkout** is the one whose `git rev-parse --git-dir` is the shared `--git-common-dir`. It's always slot 0 and needs no file.
- **A worktree** gets its slot from `bun run setup` (`scripts/setup.ts`), which takes the lowest one no other worktree has and whose Vite port is free (a removed worktree's dev app may still be running), and writes it to `dev-slot.local` (gitignored by `*.local`). Removing the worktree frees it. A slot file that doesn't hold 1–4 counts as no slot. `tauri:dev` in a worktree without one stops and says to run setup, rather than clash with slot 0.
- **Setup** also empties the slot's app data when it claims it (before writing the slot file, so an interrupted run does it again), so a reused slot doesn't start with the last branch's preferences or recovery files, and clones the main checkout's `src-tauri/target/` and `.serena/` with `cp -cR` (APFS copy-on-write). Cargo doesn't hash absolute paths, so the first build in a new worktree recompiles only the app crate. Don't share one `CARGO_TARGET_DIR` instead: builds would queue on Cargo's lock and replace each other's running binary.
- **`tauri:dev`** passes the slot's identifier, product name and `build.devUrl` as a second `--config`, and the port to Vite in `ASTRO_EDITOR_DEV_PORT` (the HMR port in `vite.config.ts` is only used with `TAURI_DEV_HOST`). The window title arrives in `ASTRO_EDITOR_DEV_TITLE`.

Worktrees go next to the main checkout, not inside it, or the main checkout's Vite watcher and Vitest would pick up their files. `.config/wt.toml` makes [worktrunk](https://worktrunk.dev) run setup when it creates one: `wt switch -c <branch> --base origin/main` (after `git fetch origin main`) makes `../astro-editor.<branch>` from the latest `main`, sets it up and moves there. `CONTRIBUTING.md` has the commands for listing and removing worktrees. Claude's own `claude -w` puts worktrees in `.claude/worktrees/`, so keep it for throwaway subagent work. Each worktree's dev app is started by hand with `bun run tauri:dev` in a terminal of its own.

The sandbox in `.claude/settings.json` lists each slot's app data folder (`is.danny.astroeditor.dev` to `.dev4`) so agents in any slot can reach their app's bridge file. They're listed one by one because a `*` pattern there matches the folder but not the files inside it. Keep the list in step with `MAX_SLOT`.

## Agent bridge

Three parts, all debug-only:

- **`src-tauri/src/agent_bridge/`**: an HTTP server on `127.0.0.1` (port 1422, or a random one if that's taken) with endpoints for eval, snapshot, window (size, appearance and navigation) and health. On startup it writes `{ port, token, pid }` to `agent-bridge.json` in the app data folder, and removes it on exit. Requests must send the token in `x-agent-bridge-token`, so a web page open in a browser can't call it.
  - **Eval:** wraps the snippet in an async function. `eval_with_callback` can't await, so the result is stored on `window.__agentBridgeResults` and polled for.
  - **Snapshots:** use `WKWebView.takeSnapshot`. It needs no Screen Recording permission, doesn't raise or focus the window, and works while the window is hidden. It captures the webview only, so native menus, dialogs and the vibrancy blur are missing. macOS only; elsewhere the endpoint returns an error, and on Linux `bun run app shot` captures the X window instead (see Linux below).
- **`src/lib/agent-bridge/`**: the `window.__agentBridge` API the CLI calls through eval:
  - `page.ts` works on any page: theme, `idle`, shot mode (transitions and caret off while screenshotting), `tree`, `click`, `fill` and `key`;
  - `api.ts` adds the app's actions: open project or file, run commands, type, state;
  - `AgentBridge` (in `components/agent-bridge/`) installs it, and `Layout` renders that only when `import.meta.env.DEV`.
- **`scripts/app/`**: the `bun run app` CLI (`cli.ts`). `bridge.ts` calls the bridge and the page API, `shots.ts` takes screenshots, `logs.ts` reads the logs, and `diff.ts` compares screenshots (pixelmatch).

To add an app action, add a method to `createAgentApi` (or `createPageApi` if it's useful on any page) and a CLI command in `scripts/app/cli.ts` that calls it with `callApi`. Prefer reusing app code (command palette commands, store actions, `openFileByPath`) over simulating clicks.

**Hidden windows:** when the dev window is behind other windows, WebKit stops `requestAnimationFrame`, throttles timers, and doesn't fire media-query changes or start transitions until it next renders. The bridge works around it:

- `idle()` falls back to timeouts and finishes animations, and `shot` sets the page theme directly instead of relying on `prefers-color-scheme`.
- Base UI waits for an animation frame before opening a popup from a click, moving focus into it and unmounting it after it closes, so the CLI runs every API call inside `withFrames()`: during the call, frame requests also fire from a short timeout. Outside bridge calls nothing changes.
- `tree`, `click` and `fill` wait for idle first, because an overlay that has just opened sits at opacity 0 until its animation is finished.

## Website screenshots

`bun run app shots` retakes the website's screenshots from the list in `scripts/app/shot-list.ts`, each in light and dark (`<name>.screenshot.png` and `<name>.screenshot.dark.png`, which the website pairs up), into `website/src/assets`. Each entry gives the window size, open file, panels and the steps that set it up. Name shots to take only those, and use `--out=<dir>` to look at them before replacing anything. Every run also writes contact sheets of what it took to `docs/tasks-todo/temporary/` (`contact-sheet.png`, or several if one would be too tall), for checking a run at a glance. Afterwards the app goes back to the project, file, window, panels and settings it had.

- **Most shots use `demo`'s external copy,** made with `bun run test-projects external demo`. Every worktree shares it (see `git.md`), so don't remake it while another session is taking shots. Its git history gives the Git tab something to show, and it has its own identity with no signing or hooks, because Project Settings shows them and these images are public. The script sets the project settings demo is meant to have. Remake the copy if a shot fails part way through staging. A shot can name another project instead: the Starlight ones use `temp-test-projects/starlight`, since only a Starlight site lists Starlight's components.
- **Unchanged shots come out byte for byte the same,** so retaking them all only changes the files whose pictures changed, and git history only grows by those. For that, the shots set the app's clock to `HISTORY_DATE` (in `scripts/lib/test-projects.ts`), the day demo's git history counts back from, so relative times and today's date read the same whenever they're taken, and each waits for images to decode and scrolling to stop. A few shots that scroll the editor to the cursor still land a few pixels apart now and then.
- **Window sizes:** most shots use the home page's main image's window (`DEFAULT_SIZE`) and panel widths. Shots of an overlay use a smaller window so the overlay fills most of the frame, rather than being cropped. Crops are for zooming in on one part, cut from a full-size shot. Snapshots have no window shadow, so one is added afterwards (`images.ts`).
- **Native UI can't be captured.** For menus, native dialogs and vibrancy, `bun run app shots --setup <name>` gets the app into a shot's state and stops so you can take it on the Mac; add `--theme=dark` for its dark version. `bun run app shots --restore` then puts the app back. Steps can't use a native file picker either, so they set what picking would have.
- **Changing the app's state needs a bridge method, not a `js` step.** After Vite hot-reloads a module, an `import()` from a `js` step gets a second copy of it, so a store changed that way never reaches the UI.
- **The README header and OG image are composed from shots:** after `bun run app shots main-demo-image-alternate main-demo-image-distractionless og-window`, `node scripts/compose-images.mjs` in `website/` renders them as web pages in Playwright's Chromium. Its header says how to point it at shots taken elsewhere.

## Styleguide

`styleguide.html` and `src/styleguide/` make up a second Vite entry. Vite only builds `index.html`, so it never ships. It shows every UI component the app uses, in each state. One section per page (`?section=<id>`) fits the dev window, so each can be screenshotted whole; overlays are rendered open on their own pages. `bun run app styleguide` shoots every section in both themes. The styleguide runs inside the dev app's webview, so Tauri calls work; it also opens in a browser at `localhost:1420/styleguide.html` (or the slot's port in a worktree).

When you add or change a shared component, add it to a section in `src/styleguide/sections.tsx`. Repeat snapshots of an unchanged page are pixel-identical, so `bun run app diff` can compare shots from before and after a change exactly; the `app-control` skill has the workflow.

## Logs

Rust's `log` macros and the frontend's `@tauri-apps/plugin-log` calls both go through the log plugin, configured in `run()` in `src-tauri/src/lib.rs`. It writes to stdout, the log file and (except on Linux) the webview console. How to log from code is in `architecture-guide.md`.

### Release logs

The installed app writes `Astro Editor.log` to:

- **macOS:** `~/Library/Logs/is.danny.astroeditor/`
- **Windows:** `%LOCALAPPDATA%\is.danny.astroeditor\logs\`
- **Linux:** `~/.local/share/is.danny.astroeditor/logs/`

When the file reaches 5 MB it's renamed with its date and a new one starts; the two most recent old files are kept. The plugin's default (40 KB, then delete the file) would leave a support log nearly empty.

Each area tags its lines (`Astro Editor [PROJECT_SCAN] …`, and `[JS_ERROR]` for uncaught frontend errors). Grep the code for `Astro Editor [` to see the tags in use, and reuse one before adding one.

What to ask users for when they report a problem is on the website's troubleshooting page (`website/src/content/docs/reference/troubleshooting.mdx`), with the tags a user is likely to search for; keep its paths and tags in step with this section.

### Dev logs

Dev logs go to `~/Library/Logs/is.danny.astroeditor.dev/` (`.dev<n>` for a worktree's slot), or `~/.local/share/is.danny.astroeditor.dev/logs/` on Linux:

- **`Astro Editor Dev.log`:** Rust `log` output and webview logging. In dev builds `console.*` is forwarded there too, marked `[console]` (`lib/agent-bridge/console.ts`). It rotates like the release log.
- **`tauri-dev.log`:** the `tauri:dev` terminal output (Vite and cargo), replaced on each run

`bun run app logs` searches both. See the skill for the flags.

## Linux

`bun run linux` (`scripts/linux.ts`) runs the checkout's dev app on Ubuntu in a Docker container, for seeing how the app looks and works on Linux without a Linux machine. It's for checking Linux UI and behaviour while working on it, not for CI.

- **`up`** builds the image from `scripts/linux/` (Ubuntu 24.04 with CI's WebKitGTK dependencies, Rust, Bun, Node, Ubuntu's fonts, Xvfb, the xfwm4 window manager and a VNC server), starts the container, copies the checkout in with rsync, runs `bun install` and `test-projects missing`, and restarts `tauri:dev`. Run it again after changing code. The copy leaves out `.git`, `node_modules`, `target` and the test project copies; the container has its own, so it never writes to the checkout. Its copy is a git repo with no commits on the checkout's branch, which is all `dev-slot.ts` needs: inside, it's a main checkout, slot 0.
- **`app <command>`** runs `bun run app` in the container, so everything in the `app-control` skill works there. `app shot` captures the X window with ImageMagick, so shots include the native title bar and GTK menu bar (which stay light in the dark shot: the container's desktop theme is light). `docs/tasks-todo/temporary/` is mounted into the container, so shots land in the checkout as usual.
- **`down`** removes the container. Its volume keeps the Rust build and `node_modules`, so the next `up` doesn't start from scratch; `--purge` removes it, and the image and crate cache when no other checkout's container uses them.
- **VNC:** `vnc://localhost:<5900 + slot>` in Screen Sharing, password `astro`, to watch or use the app while an agent drives it.

Each checkout gets its own container, named by its dev slot (`astro-editor-linux-<slot>`). The image is arm64 on Apple Silicon, while releases are amd64; rendering is the same, packaging isn't, so this doesn't test the release packages. It's X11 with a simple window manager, not a full GNOME or KDE desktop on Wayland.

The script calls `docker`, which Claude's sandbox blocks, so agents run it outside the sandbox.
