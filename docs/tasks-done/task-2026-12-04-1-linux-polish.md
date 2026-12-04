# Linux polish

Make the Linux app look and work as well as macOS and Windows, and give agents an easy way to run and check the Linux dev build on a Mac.

A spike ran the Linux build in Docker on OrbStack: the dev build from source on arm64 Ubuntu 24.04, driven by `bun run app` inside the container, and the 1.2.1 `.deb` from GitHub on amd64 Ubuntu 24.04 under Rosetta. Both ran under Xvfb with the xfwm4 window manager and a VNC server, with screenshots of the X window, so they include the native title bar and GTK menu bar. The release build sends telemetry on launch, so a container testing one needs its network cut after installing; the spike sent one event before that was done (UUID `2d1b24a9`).

What the spike showed works on Linux: installing the `.deb` with apt on a bare Ubuntu, launching, the layout and panels in light and dark, fonts, the frontmatter form, the command palette (with a real Ctrl+P through GTK), Preferences, the GTK folder picker, opening a project, and `astro-editor://open` passed to the binary, through `xdg-open` with the app running, and on a cold start.

## Phase 1: fixes from the spike

- [x] **Leave the Hide items out of the Linux menu.** Hide Astro Editor, Hide Others and Show All showed disabled on Linux and held Ctrl+H and Ctrl+Alt+H. They're macOS-only now.
- [x] **Keep the content square on Linux.** `#root` and the dialog backdrop were rounded to `--app-corner-radius` outside fullscreen, which showed the window's background in the corners below the native menu bar, clearly in dark mode and behind dialogs. `useSquareCornersEffect` keeps Linux square; macOS and Windows are unchanged. Documented in `cross-platform.md`.
- [x] **Say "operating system" instead of "Mac" in Preferences' theme help.** The Git tab still says "guessed from your Mac's account" (`src/lib/git/setup.ts`).
- [x] **Deep links from a real desktop.** Handed to the Tauri 2.13 update: it's in the holds table of the latest dependency doc. The `.deb`'s desktop entry is `Exec=astro-editor` with no field code. GLib-based launchers fall back to `%f` then, which drops URLs that aren't files, so an `astro-editor://` link opened from a browser on GNOME probably starts the app without the link. (The spike's `xdg-open` worked only because the container has no desktop environment.) `tauri-bundler` 2.11.0, in `@tauri-apps/cli` 2.13.0, adds `%U` when deep-link schemes are configured, so the held Tauri 2.13 update fixes it with no config. After that update, check the `.deb`'s desktop entry ends `Exec=astro-editor %U`.

Decided against:

- **A custom `desktopTemplate`** to change the launcher category from `Development` (from `bundle.category: DeveloperTool`) to something like `Office;TextEditor;`. It would be another file to keep in step with Tauri's template, for a small gain.
- **Adding `mimeType` to the Markdown file associations** so file managers offer "Open with Astro Editor". The app ignores file paths passed on the command line on Linux (the single-instance callback drops `argv`), so it would open empty. Only worth doing together with handling them.


## Phase 2: running the dev app on Linux

- [x] `bun run linux up|app|down` (`scripts/linux.ts`, with the container in `scripts/linux/`): the dev build in Docker, driven by `bun run app` inside it, watchable over VNC. Documented in `agent-tooling.md` and the `app-control` skill, and agents use it only when Danny asks.

The menu bar idea (hiding GTK's and reusing the Windows overflow menu) is #424.
- [x] `bun run app` works on Linux: the bridge file, project registry and logs come from the platform's folders (`scripts/lib/app-dirs.ts`), `tauri:dev` writes `tauri-dev.log` there too, and `shot` captures the X window.

Left out: a check of the release packages (the amd64 `.deb` and AppImage) before a release. Worth adding if a Linux packaging problem ever slips through.
