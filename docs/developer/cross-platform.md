# Cross-platform

Astro Editor supports macOS, Windows and Linux, and is developed on macOS. Each platform has its own title bar component in `src/components/layout/unified-title-bar/`, chosen by `usePlatform()`: macOS draws custom traffic lights, Windows draws its own caption buttons, and Linux keeps native decorations with our toolbar below them.

## Webview versions

Each platform renders with a different engine, so CSS features have to work in all three:

- **macOS:** WKWebView, which is the system WebKit and updates with Safari. Tailwind v4 needs Safari 16.4+ and the colour tokens use `light-dark()` (Safari 17.5+), so the app needs macOS 12 Monterey or later with current Safari updates. `minimumSystemVersion` in `tauri.conf.json` is set to match.
- **Windows:** WebView2, evergreen Chromium. Anything current works.
- **Linux:** the system WebKitGTK (`libwebkit2gtk-4.1`), or the copy the AppImage bundles from the ubuntu-22.04 build runner. The distros we target (Ubuntu 22.04 and 24.04, Debian 12) ship 2.50+ in their updates, which has `light-dark()`.

Checking something in Chrome DevTools proves nothing for macOS or Linux.

## Previewing other platforms

Set `DEBUG_PLATFORM_OVERRIDE` in `src/hooks/usePlatform.ts` to `'windows'` or `'linux'` to see that platform's title bar and strings on a Mac. It only applies to dev builds. Remember it still renders in WebKit, not WebView2.

To see the real Linux app, with WebKitGTK and the native title bar and menu bar, run it in Docker with `bun run linux` (see Linux in `agent-tooling.md`).

## Tauri config

- **Platform configs are JSON Merge Patch, which replaces arrays whole.** `tauri.macos.conf.json`, `tauri.windows.conf.json` and `tauri.linux.conf.json` each carry a full `windows` entry, so a window setting changed only in `tauri.conf.json` silently does nothing on any platform. Change it in all four files. The same applies to the dev overlay (`tauri.dev.conf.json`), which is why it holds no window settings.
- **The macOS window claims to be Safari 26 in its user agent.** WKWebView's own user agent has no `Version/` token, so CodeMirror can't tell it's running in WebKit 26, which ignores `focus({ preventScroll: true })`. Without it, CodeMirror trusts `preventScroll`, and clicking into the editor when it isn't focused scrolls it to wherever its selection was, often the top. With it, CodeMirror records and restores the scroll positions around the focus instead, which works on any WebKit. Only macOS sets it: WebView2 isn't detected as Safari at all, and WebKitGTK's own user agent already has a `Version/` token. Nothing else reads the user agent.
- **Only enable a config-driven feature that every platform's config needs, and put it on the base `tauri` dependency.** `tauri-build` compares the config-driven features (`protocol-asset`, `macos-private-api`, `isolation`) on the base `tauri` entry in `Cargo.toml` with what the merged config for the platform being built needs, and fails on a mismatch in either direction. It ignores target-specific `tauri` entries when a base one exists. So `assetProtocol` lives in `tauri.conf.json` and `protocol-asset` on the base dependency. It fails in the other direction too: `macos-private-api` on the base dependency would break Linux builds, whose config doesn't enable it.

## macOS window lifecycle

Astro Editor behaves like a macOS document app: closing the window doesn't quit. The handlers are in `run()` in `src-tauri/src/lib.rs`.

- **Close hides the window.** `CloseRequested` (Cmd+W, the Close menu item) saves the window state and hides the main window instead of closing it. The custom traffic-light close button calls `hide()` directly, so the state it leaves is saved when the app exits. Cmd+Q and the Quit menu item still quit. On Windows and Linux, closing the window quits, after saving.
- **Quitting goes through `applicationShouldTerminate:`.** Cmd+Q, the Dock, logout and shutdown all send `terminate:`, which Tauri doesn't surface and tao's app delegate doesn't handle, so `commands/quit.rs` adds that method to tao's delegate class at startup and holds the quit until the frontend has saved (see `editor.md`). The Quit menu item is AppKit's own (`PredefinedMenuItem::quit`), so there's one path. Never send `terminate:`, or answer it, from inside a tao event callback (a custom menu item's handler, a Tauri command, `run_on_main_thread` called on the main thread): AppKit waits for the answer inside the callback, tao handles nothing until the callback returns, and the main thread hangs. `quit.rs` answers through the GCD main queue for this reason, and exits the process if quitting still hasn't finished a few seconds after its timeout. If a tao update starts implementing the method itself, adding it fails and the app logs a warning; quitting would then skip the save.
- **The dock icon reopens it.** `RunEvent::Reopen` shows the window when there are no visible windows. Hiding doesn't change its size or position, so nothing is restored.
- **Teardown belongs in `RunEvent::Exit`.** It fires before the process exits, unlike `ExitRequested`, which doesn't fire for Cmd+Q on macOS ([tauri#9198](https://github.com/tauri-apps/tauri/issues/9198)). Don't use `prevent_exit()`: with something handling window moves, as `window_state.rs` does, it can cause an endless `windowDidMove` loop.

## Native menu and shortcuts

The native menu is built in `setup()` in `src-tauri/src/lib.rs` on every platform:

- **macOS:** the system menu bar.
- **Windows:** built but not drawn, because the window has `decorations: false`. The title bar's overflow menu (`WindowsMenu.tsx`) stands in for it, and the JS hotkeys and CodeMirror keymaps handle every shortcut. The native accelerators shouldn't fire while the webview has focus: Tauri only checks them against messages in the app's own message loop, and WebView2's key presses don't pass through it.
- **Linux:** a GTK menu bar below the native title bar. A shortcut bound both there and in JS runs once.

**Accelerators use `CmdOrCtrl`, never `Cmd`, `Command`, `Super` or `Meta`.** Windows menus only support Ctrl, Alt and Shift, and muda fails the whole menu on any other modifier. The menu is built in `setup()`, so the app panics before its window opens. Gate a macOS-only shortcut on the platform, like Enter Full Screen's Ctrl+Cmd+F; Windows and Linux use F11, a JS hotkey in `useKeyboardShortcuts`.

A bad accelerator compiles everywhere and only fails when the app starts on Windows, which is why CI launches the Windows build (see `releases.md`).

## Gotchas

- **The title bar toolbar needs `transform-gpu` to fade.** Without it, WebKit leaves the children of `TitleBarToolbar` out of its opacity transition when the distraction-free bars hide, so they stay visible and then vanish at once. Putting the container on its own compositing layer fixes it.
- **Rounded corners are for windows the webview fills.** `--app-corner-radius` rounds `#root` and the dialog backdrop to match the window's corners on macOS, and on Windows outside fullscreen. On Linux the webview sits below the native title bar and menu bar, so `useSquareCornersEffect` keeps it square there; rounding showed the window's background in the corners.
- **The webview log target is off on Linux.** It deadlocks inside `setup()` on WebKitGTK, so the window never appears. Rust logs still reach stdout and the log file; they just don't show in the webview console.
- **Canonicalise paths with `dunce::canonicalize`, never std's.** On Windows, `std::fs::canonicalize` returns `\\?\C:\…`, which then fails to match the paths the frontend, the dialogs and the registry hold. Clippy's `disallowed-methods` (`src-tauri/clippy.toml`) rejects std's. On macOS and Linux the two are the same.
- **Paths reach the frontend with `/`.** Serialised paths go through `serialize_path` (`utils/path.rs`), which turns Windows' `\` into `/`, so the frontend can split on `/`. A command that returns a path as a plain string has to do the same with `normalize_path_for_serialization`. The registry stores project paths that way too (`canonical_path` in `preferences.rs`); entries stored with `\` still match, are listed with `/`, and are rewritten when the project is next opened. Paths from the dialog plugin in TypeScript keep `\`; compare them with `pathInProject` (`lib/project-settings/status.ts`), which takes either.
