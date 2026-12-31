# Architecture guide

How the app fits together, and why it's built the way it is. AGENTS.md states the rules in one line each; this doc gives the reasoning behind them. Area docs go deeper: `editor.md`, `saving-and-loading.md`, `schema-system.md`, `commands-and-shortcuts.md`, `ui-patterns.md`, `project-scan.md`, `app-data.md`.

## Shape

- **Rust (`src-tauri/`)** does everything that touches the filesystem: scanning projects, reading and writing files, parsing schemas, watching for changes, building native menus, and writing preferences. Commands are typed end to end with tauri-specta; `src/lib/bindings.ts` is generated, and every command returns a `Result` (`{ status: 'ok', data }` or `{ status: 'error', error }`) rather than throwing. serde_json's `preserve_order` feature is on, so objects keep their key order through commands and when frontmatter is written, nested objects included; without it they're sorted alphabetically.
- **React (`src/`)** renders the UI and holds editing state. `components/layout/Layout.tsx` wires things together: it renders the panels, registers the auto-save callback and sets up the app-wide listeners.

What the writer sees maps onto `src/components/` like this: the title bar (`layout/unified-title-bar/`), the left sidebar's collections and files (`layout/left-sidebar/`), the editor (`editor/`, a CodeMirror view), and the right sidebar's panels (`frontmatter/`, `copyedit/`, `git/`). Over them open the command palette (`command-palette/`), the component builder (`component-builder/`), Find Content (`content-linker/`), and the preferences, project settings and project list dialogs.

## State

State lives in one of three places, chosen by where the data comes from:

- **TanStack Query** for anything read from disk: collections and their schemas, directory listings, file content. Keys come from `src/lib/query-keys.ts` and are hierarchical, so invalidating a prefix (a project, or a collection's directories) refreshes everything under it.- **Zustand** for app state that several components share. The stores are split by how often they change: `editorStore` on every keystroke, `projectStore` (project, settings, watcher) rarely, `uiStore` (panels, modes) occasionally, plus small stores for single features. Splitting them is what stops typing from re-rendering the sidebar.
- **`useState`** for state one component owns: hover, open/closed, a draft value.

### Zustand rules

- **Select each value; never destructure the store.** `const { a } = useStore()` subscribes to the whole store, so the component re-renders on every change to anything in it. In the editor that meant 15+ re-renders per keystroke. ast-grep enforces this for every `use…Store` hook.
- **Use `useShallow` when a selector builds a new object or array.** Zustand compares selector results by reference, so in Zustand 5 a selector that returns a fresh object loops ("Maximum update depth exceeded"). A plain slice like `state.currentFile` keeps its reference until it changes, so `useShallow` there is harmless but not needed. Destructuring a `useShallow` selector (`const { a, b } = useStore(useShallow(s => ({ a: s.a, b: s.b })))`) is fine.
- **Use `getState()` in callbacks, effects and async code.** It reads the current value without subscribing, so callbacks stay stable and never read stale state. Commands, keyboard handlers and `lib/` code all work this way.

### Hybrid Action Hooks

Stores can't call hooks, but some actions need query data (the save needs the collection's schema for field order). So:

- **User-triggered actions** live in hooks that can reach the query client, like `useEditorActions` (save, open, create).
- **State-triggered actions** live in the store. Auto-save is scheduled by `editorStore` and runs a callback that Layout registers from `useEditorActions`.

Don't have stores fire events for hooks to poll; call the registered callback. `projectStore` does import the `queryClient` singleton to invalidate queries when settings change; that's a one-way call, which is fine.

### Direct Store Pattern

Frontmatter fields each take a field `name`, and read and write their value with `useFrontmatterValue(name)`, which selects it from the store and writes it with `updateFrontmatterField`. There's no form library. React Hook Form and Zustand together looped infinitely (the form watched values, store updates re-triggered the watch), and auto-save needs every change in the store immediately anyway. Don't lift field values or `onChange` up into a parent form.

## Directory boundaries

- **`hooks/`** holds everything that exports a `use*` function.
- **`lib/`** is plain TypeScript: business logic, utilities, classes. It may read a store with `getState()` (a one-way call with no React coupling) but never subscribe. The one exception is `lib/theme-provider.tsx`, a context provider kept with its hook.
- **`components/ui/`** is shadcn (see `ui-patterns.md`); **`components/tauri/`** holds reusable components that call Tauri APIs.

ast-grep enforces the first two (`hooks-in-hooks-dir`, `no-store-subscription-in-lib`), because `lib/` code with a React subscription (`useStore(selector)`) can't be used or tested outside React. A plain `.subscribe()` that's torn down is fine: the copyedit and Harper CodeMirror extensions follow their settings that way, unsubscribing in their plugin's `destroy`, so they run again whenever the settings change, wherever they're changed from.

## How the parts talk

- **Tauri commands** for request and response, through `@/lib/bindings`. Tauri runs each command's body on one of the async runtime's few worker threads, so a command that walks a collection or reads many files runs that work in `run_blocking` (`commands/mod.rs`). Otherwise a slow walk holds up the commands behind it, saves included.
- **Tauri events** from Rust: native menu items (handled in `useMenuEvents`), the file watcher, schema changes, quitting and toasts. Each is a type in `src-tauri/src/events.rs`, listed in `collect_events!` in `bindings.rs`, and the frontend listens through `events` from `@/lib/bindings` (`events.fileChanged.listen(…)`), so both sides agree on its name and payload. Add an event the same way.
- **DOM custom events** when code that can't call hooks (a palette command, a store) needs an action that lives in one, such as creating a file. `useDOMEventListeners` (mounted by Layout) handles them.
- **`useEditorStore.subscribe`** to push store changes into CodeMirror without re-rendering (see `editor.md`).

Commands, menus and shortcuts are covered in `commands-and-shortcuts.md`.

## Keep stateful panels mounted

Both sidebars are collapsed and expanded through `react-resizable-panels`' `collapse()` and `expand()`, not unmounted, and the same goes for anything else that's expensive to rebuild or holds state. Unmounting loses the panel sizes, the scroll position, the CodeMirror view and any local state. Prefer hiding with CSS over `{visible && <Thing />}` for those.

Something that's hidden but keeps working (a panel in a background tab) goes in React's `<Activity mode="hidden">`. It keeps its DOM and state, scroll position included, but its effects are torn down until it's shown again. Store subscriptions are effects, so **a hidden component doesn't follow the stores**; it catches up when it's shown. That catch-up has to happen before the browser paints, or it shows stale values for a moment: it does when the reveal is a store update (Zustand updates render synchronously), and a reveal from anything else needs `flushSync`. The right sidebar does both (see below).

## Right sidebar

The right sidebar holds a panel per tab: Frontmatter, Copyedit (the part-of-speech highlights and Harper's spelling, grammar and style checks), and Git, an experiment each project switches on (see `git.md`). `RIGHT_SIDEBAR_TABS` (`lib/right-sidebar.ts`) lists the tabs, and the tab bar, the ⌘2/⌘3… shortcuts and the palette commands are built from it, keeping the tabs `isRightSidebarTabAvailable` allows for the open project. When the shown tab isn't available (switching to a project without Git), the sidebar shows Frontmatter. A panel doesn't assume a file is open; it shows its own empty state.

`uiStore` holds whether it's open and on which tab, with an action for each way of showing it (the title bar button, a tab's shortcut, code that reveals a panel); their comments say which is which.

To add a tab, add it to `RIGHT_SIDEBAR_TABS`, map its id to the panel in `RightSidebar.tsx` (a typed `Record`, so a tab can't lack one), and add its View menu item in `lib.rs` (`toggle_right_sidebar_tab_<id>`, with its shortcut). The Git tab has no menu item while it's an experiment, since the native menu can't follow a project setting without more work.

**Each panel is shown from the sidebar's real width, not `rightSidebarVisible`.** The store flag changes a render before Layout expands the panel, and a panel shown then would measure itself at zero width (textarea heights, scrolling to an item). So Layout sets `rightSidebarExpanded` from the panel's `onResize`, inside `flushSync` so a reopened panel catches up with the stores before it's painted. While collapsed, the sidebar is `inert`, and focus in a panel that's about to be hidden moves to the editor.

### Linking a panel to the editor

A panel that lists things in the document and follows the cursor, like the Copyedit panel's list of Harper's issues (`lib/editor/extensions/harper/`):

- **Anything with document positions lives in CodeMirror state,** because positions have to be mapped through edits (`tr.changes`). Harper's issues are `@codemirror/lint` diagnostics, which the lint package maps for us.
- **Give each item an id that outlives an update,** and have the panel refer to items by it, never by their place in the list. The panel's copy is only as fresh as the last publish, so a position can point at a different item after an edit. Harper's ids come from Harper's hash of the issue and the text around it, so an issue keeps its id while its text is unchanged.
- **Editor → panel:** a view plugin publishes what the panel shows to a small feature store, such as the issues and the id of the one at the cursor, only when it changes. Reuse the published object for an item that hasn't changed, so the React Compiler skips its row. Each row selects a boolean (`s => s.activeIssue === id`), so moving the cursor re-renders two rows, not the list. The active row scrolls itself into view in an effect, which `<Activity>` pauses while the panel is hidden.
- **Panel → editor:** a plain `lib/` function finds the item by id with `getCurrentEditorView()`, then dispatches the selection with `EditorView.scrollIntoView`. An action that edits the document checks the text is still what the item was made from first.
- **Not DOM events,** which are for actions that need a hook.

## React Compiler

The React Compiler compiles everything in `src/`, so don't add `useMemo`, `useCallback` or `React.memo` unless profiling shows a need. It doesn't change the Zustand rules: selectors and `getState()` still decide what re-renders.

- **A component the compiler can't handle is silently left uncompiled.** That's one that breaks the Rules of React, and also one that uses syntax the compiler doesn't support yet: `try`/`finally`, `throw` inside `try`, or a conditional, logical or optional chaining expression (`?:`, `&&`, `||`, `??`, `?.`) inside `try`, anywhere in the component, event handlers included. A lint suppression hides a violation, not the bailout. `bun run compiler:check` (part of `check:all`) fails on any bailout except the vendored shadcn `calendar.tsx`.
- **The usual fix is to move async work out of the component** into a plain function, which the compiler doesn't touch: in `lib/` if it's shared or domain logic (`copyImageToAssets`, `resolveImageSrc`), otherwise at module level in the same file (`saveCurrentFile` in `useEditorActions.ts`). Reading data belongs in a TanStack query rather than an effect with a cancelled flag. Short handlers can use `.catch()` instead of `try`.
- **Compiling a component for the first time can change its behaviour** if its render reads something the compiler can't see change: `getState()`, `Date.now()`, module-level state. It memoises the first value. Read those in callbacks and effects only.
- **Lint names:** the rules are configured as `react/*` in `.oxlintrc.json`, but suppression comments use the `react-hooks/*` alias.

## Logging

Log through `@tauri-apps/plugin-log` (`error as logError`, `warn as logWarn`, `info`, `debug`), usually fire-and-forget with `void`. Release builds strip `console.*`, so a `console.error` never reaches a user's log; `no-console` is a lint error in `src/` for that reason. Release builds log at debug level too, so anything that fires on every keystroke, save or event goes behind `import.meta.env.DEV`. Prefix messages with `Astro Editor [TAG]` where an area has a tag. Where the logs end up is in `agent-tooling.md`.

## Security boundaries

- **CSP** (`src-tauri/tauri.conf.json`): a frontend `fetch` to a new origin needs adding to `connect-src` (origin only); images may load from `https:`. Requests made from Rust aren't affected. `script-src 'wasm-unsafe-eval'` lets Harper's worker compile its WebAssembly; without it, the Copyedit panel's checks can't run.
- **File access:** the asset protocol scope is `**`, because projects can live anywhere, so the Rust commands are the boundary. They check paths with `validate_project_path` before reading or writing.

## Deliberate choices

Decisions a newcomer might be tempted to undo, and why not to:

- **Vanilla CodeMirror, not a React wrapper.** Custom decorations, transactions and the store sync need direct access to the view.
- **Astro's generated JSON schemas are the source of truth** for frontmatter fields; parsing Zod is limited to what the JSON loses. See `schema-system.md`.
- **YAML is read in one place, the way Astro reads it.** `src-tauri/src/yaml.rs` holds the only serde-saphyr calls (Clippy's `disallowed-methods` keeps them there), so frontmatter, the sidebar listings and `file()` collections can't read the same text differently. serde-saphyr is pinned to an exact version because its defaults have changed between minor versions; upgrade it only after the frontmatter corpus tests and the comparison with Astro pass (`test-data/frontmatter/README.md`). YAML is written by our own renderer, `frontmatter/write.rs`, which splices edits into the user's text (see `saving-and-loading.md`).
- **shadcn on Base UI, not Radix.** It's shadcn's default, and its Combobox needs Base UI anyway. See `ui-patterns.md`.
- **Every colour is a `light-dark()` token** in `App.css`. See `color-system.md`.
- **Native menus and context menus** come from Tauri, not HTML, so they behave like macOS menus.
- **Writer mode only.** Publishing, previews, code editing and managing a repository are out of scope; a feature touches them only to solve a problem a writer hits while writing, as the Git tab does. See the product principles in AGENTS.md.
