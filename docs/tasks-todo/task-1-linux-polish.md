# Linux polish

Make the Linux app look and work as well as macOS and Windows, and give Danny a quick way to smoke-test the Linux build on a Mac before a release.

A spike ran the Linux build in Docker on OrbStack: the dev build from source on arm64 Ubuntu 24.04, driven by `bun run app` inside the container, and the 1.2.1 `.deb` from GitHub on amd64 Ubuntu 24.04 under Rosetta. Both run under Xvfb with the xfwm4 window manager and a VNC server, and screenshots are taken of the whole X display, so they include the native title bar and GTK menu bar. The spike's files are in the gitignored `docs/tasks-todo/temporary/linux-smoke/`.

What the spike showed works on Linux: installing the `.deb` with apt on a bare Ubuntu, launching, the layout and panels in light and dark, fonts, the frontmatter form, the command palette (with a real Ctrl+P through GTK), Preferences, the GTK folder picker, opening a project, and `astro-editor://open` passed to the binary, through `xdg-open` with the app running, and on a cold start.

## Phase 1: fixes from the spike

- [x] **Leave the Hide items out of the Linux menu.** Hide Astro Editor, Hide Others and Show All showed disabled on Linux and held Ctrl+H and Ctrl+Alt+H. They're macOS-only now.
- [x] **Keep the content square on Linux.** `#root` and the dialog backdrop were rounded to `--app-corner-radius` outside fullscreen, which showed the window's background in the corners below the native menu bar, clearly in dark mode and behind dialogs. `useSquareCornersEffect` keeps Linux square; macOS and Windows are unchanged. Documented in `cross-platform.md`.
- [x] **Say "operating system" instead of "Mac" in Preferences' theme help.** (Committed on main.) The Git tab still says "guessed from your Mac's account" (`src/lib/git/setup.ts`).
- [ ] **Deep links from a real desktop.** The `.deb`'s desktop entry is `Exec=astro-editor` with no field code. GLib-based launchers fall back to `%f` then, which drops URLs that aren't files, so an `astro-editor://` link opened from a browser on GNOME probably starts the app without the link. (The spike's `xdg-open` worked only because the container has no desktop environment.) `tauri-bundler` 2.11.0, in `@tauri-apps/cli` 2.13.0, adds `%U` when deep-link schemes are configured, so the held Tauri 2.13 update fixes it with no config. After that update, check the `.deb`'s desktop entry ends `Exec=astro-editor %U`.

Decided against:

- **A custom `desktopTemplate`** to change the launcher category from `Development` (from `bundle.category: DeveloperTool`) to something like `Office;TextEditor;`. It would be another file to keep in step with Tauri's template, for a small gain.
- **Adding `mimeType` to the Markdown file associations** so file managers offer "Open with Astro Editor". The app ignores file paths passed on the command line on Linux (the single-instance callback drops `argv`), so it would open empty. Only worth doing together with handling them.

## Phase 2: the menu bar and window

On Linux the window has three bars: the window manager's title bar, the GTK menu bar, and our toolbar. macOS has one (the toolbar, with the menu in the system menu bar), and Windows one (the toolbar, with our caption buttons and an overflow menu, `WindowsMenu.tsx`, since its window has no decorations).

Options:

1. **Keep the GTK menu bar.** Conventional on KDE, Xfce and Cinnamon, and it gives F10 and Alt access to every item. But it costs a bar, holds the macOS-shaped "Astro Editor" menu, and GNOME apps don't have one.
2. **Hide the GTK menu bar and reuse the Windows overflow menu on Linux (recommended).** Keep the native title bar, so window controls, snapping and tiling behave as each desktop expects, and put the same "…" menu in the toolbar. That's the GNOME primary-menu pattern. `WindowsMenu` is plain React (Base UI's dropdown and app events) with nothing Windows-specific beyond its name, so it becomes a shared `AppMenu` (or similar) used by both title bars. Undo, copy and paste come from the webview; the user guide and shortcuts are in the command palette.
3. **Go frameless on Linux like Windows**, with our own caption buttons. Not recommended: button layout and placement differ between desktops, tiling window managers expect no decorations, and on Wayland we'd own resize edges and shadows.

To find out for option 2:

- How to drop the menu on Linux only: don't attach it there (`app.set_menu` attaches it to every window), or call `hide_menu()` on the window. Check whether GTK still fires a hidden menu's accelerators, which would run shortcuts twice alongside the JS hotkeys.
- That every shortcut in the native menu has a JS hotkey or CodeMirror binding. Windows already relies on this, so it should hold.
- Whether F10 should open the overflow menu, as it opens a GNOME app's primary menu.
- Linux naming in the menu: "Quit" rather than Windows' "Exit".

Other window polish to look at in this phase:

- **The native title bar and menu don't follow the app's theme.** Choosing Dark in Preferences darkens the webview only. Setting the window's theme too (Tauri's `setTheme`, which sets GTK's dark preference) would match them. Check what "System" does on a real GNOME desktop with dark style: whether WebKitGTK's `prefers-color-scheme` follows it. That needs a real desktop, not Xvfb.
- **Shortcut glyphs.** The project list's footer shows "Ctrl+⌫"; Linux and Windows users expect "Ctrl+Backspace". Check for other macOS glyphs in shortcut hints.
- **Check for Updates on a `.deb` install.** The updater supports `.deb` and `.rpm` installs (through `pkexec`), so try one real update once in a desktop VM.

## Phase 3: smoke-testing scripts

Not decided yet. The spike's approach, and what it taught:

- **Release check (the one that matters before a release):** install a release's (or test build's) amd64 `.deb` with apt in a bare Ubuntu container, then look and click around over VNC. Release builds send telemetry on launch, so cut the container's network (`docker network disconnect bridge <name>`) after installing and before the first launch; the spike sent one event before this was done (UUID `2d1b24a9`). The AppImage, which bundles its own WebKitGTK from the ubuntu-22.04 runner, wasn't tried and is the package most likely to differ.
- **Dev build with the bridge:** for working on Linux UI. Copy the checkout into a volume (not `.git`, `node_modules` or `target`), run `bun install` and `tauri:dev` inside, and drive it with `bun run app`, which works unchanged if `~/Library/Application Support` is symlinked to `~/.local/share` in the container. Screenshot with `import -window <id> -frame`; the bridge's own snapshot is macOS-only and would miss the native bars anyway. Vite's first load takes a while, so the first screenshot can be blank.
- **Lessons:** `docker` can't run in Claude's sandbox, so a script has to be run from Danny's terminal or as a bare `docker` call; stop the dev app by matching `target/debug/astro-editor`, or the new build's app hands over to the old one and quits; clicking the GTK picker and menu bar by coordinates is fragile, F10 and keyboard paths are steadier.

A possible shape, kept separate from `bun run app` (which is for the dev app on this Mac): `scripts/linux/` with the Dockerfiles and `desktop.sh`, and a `bun run linux` script with `release [tag]`, `dev`, `shots` and `down`.
