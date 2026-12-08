# App data

What the app stores on the user's machine, where, and the rules that keep it safe. How a project's collections and settings are worked out from those settings and the project itself is in `project-scan.md`. For the shapes, read `src-tauri/src/models/preferences.rs`.

## Where it lives

Everything is in Tauri's `AppLocalData` folder, named after the bundle identifier:

- **macOS:** `~/Library/Application Support/is.danny.astroeditor/`
- **Windows:** `%LOCALAPPDATA%\is.danny.astroeditor\`
- **Linux:** `~/.local/share/is.danny.astroeditor/` (or under `$XDG_DATA_HOME`)

Dev builds use `is.danny.astroeditor.dev` instead, so they never read or write the installed app's data (see `agent-tooling.md`).

Inside it:

- `preferences/global-settings.json`: app-wide settings (theme, IDE command, auto-save delay, appearance, the Copyedit panel's highlights and checks, and so on).
- `preferences/project-registry.json`: every project ever opened (id, name, path, dates, the entry open when it was last left) and which was open last.
- `preferences/projects/{id}.json`: one project's settings, and its path.
- `themes/`: colour themes the user adds, as CSS files. Never created by AE. See `color-system.md`.
- `outside-changes/{id}/`: while the experimental Outside changes setting is on, a record of each entry the writer opens in that project, one file each, named by a hash of the entry's path within the project (`outside_changes.rs`). AE forgets a record when its file is gone, and one with nothing to accept after 90 days; switching the setting off forgets them all.
- `recovery/` and `crash-reports/`: see [Recovery files](#recovery-files).
- `telemetry.json`: the anonymous install ID. Official release builds only.
- `window-state.json`: the main window's size and position (`window_state.rs`).

**Reset All Preferences** (Preferences → Advanced) saves the open file, then deletes `preferences/`, `window-state.json` and `outside-changes/` (the setting goes back to off) and restarts the app. It keeps recovery files, which may hold the only copy of unsaved text, crash reports and the telemetry ID.

The webview's localStorage holds only per-machine conveniences that are fine to lose: panel sizes, a copy of the theme and colour theme so they apply before settings load, a skipped update version, and the Copyedit issues the user ignored. Reset All Preferences clears the ones that are settings. Logs live elsewhere; see `agent-tooling.md`.

## Settings files

`preferences.rs` reads and writes all three files. A project can also commit settings in its own `.astro-editor.json`, which AE reads but never writes (see `project-scan.md`).

- **A crash can't leave an empty file.** Writes go through a temporary file, synced to disk before it's renamed over the old one.
- **A file that can't be read or doesn't parse is never overwritten.** Only a missing file counts as empty. Any other is set aside as `<name>.broken-<timestamp>.json`, the app carries on with defaults, and a toast says so. If it can't be set aside, nothing replaces it.
- **Global settings and the registry are read over their defaults,** so a setting added since a file was written gets its default.
- **Project files are version 3.** An older one is set aside when first read and the project starts with no settings; nothing migrates them.
- **Settings go in the store before they're saved,** so a second change made while the first saves builds on it. Global settings writes are chained, so the file ends with the latest (a colour picker sends one per drag step).

## Projects

- **Projects are identified by their canonical path.** New projects get an id from their folder name and a random suffix, which never changes. There's no guessing from `package.json` names: opening a moved project's new folder registers a new project, and the old entry shows as missing in the project list until it's located or removed. Each settings file records the project's path, so a lost registry could be rebuilt by hand.
- **The project list** (`components/project-list/`) is the only place AE checks that projects' folders exist. Locate… keeps the entry's id and settings, so a moved project keeps them. Removing an entry deletes its settings and never touches the project. The list won't remove the open project, whose settings would be written again on the next change.
- **Switching projects saves the open file first,** including edits typed while the new project registers, since closing the file would lose them. If that save fails, AE stays on the current project and the toast offers Switch Anyway (`saveBeforeSwitching` in `projectStore.ts`).
- **Each project remembers its open entry** (`lastEntry`, relative to the project so it survives Locate…), and opening the project reopens it once the scan is in (`lib/projects/last-entry.ts`). A file that's gone or left its collection opens nothing, and a file opened meanwhile, like a deep link's, wins.

## Recovery files

When a save throws, the `catch` in `saveCurrentFile` (`useEditorActions.ts`) writes the unsaved content to `recovery/` (`{timestamp}-{name}.recovery.json` and `.recovery.md`) and a report to `crash-reports/` (`{timestamp}-crash.json`), keeps the file marked dirty, and shows an error toast.

That's all it is: a fallback dump for failed saves. Nothing is written on an actual crash, force quit or power loss. There's no UI to restore from these files, and nothing cleans them up. The real protection against losing work is auto-save's maximum delay; see `saving-and-loading.md`.
