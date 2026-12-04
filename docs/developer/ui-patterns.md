# UI patterns

How the app's UI should look and behave, and the patterns and gotchas of the component library underneath it. For colours, see `color-system.md`.

## Design principles

The app should feel like a native macOS app, in the spirit of iA Writer.

- **Keyboard-first:** every action reachable from the keyboard, with visible focus states.
- **Subtle motion:** short, quiet transitions; never jarring or decorative.
- **Consistent spacing** on a 4px/8px grid.
- **Native materials:** `body` and `#root` stay transparent so the window vibrancy (`windowEffects` in `tauri.macos.conf.json`) shows through; panels paint their own background. The theme is light, dark or the system's, as the user chooses (see `color-system.md`).
- **Native interactions:** menus, context menus, file pickers and message dialogs come from Tauri where a native one exists.
- **Typography:** iA Writer Duo/Mono with system fallbacks; the editor's sizes and measure are specified in `editor-styles.md`.

## shadcn on Base UI

Components in `src/components/ui/` come from shadcn, built on [Base UI](https://base-ui.com/), not Radix. `components.json` uses the `base-vega` style, the closest to our look, so `shadcn add` delivers Base UI versions. Examples written for Radix won't work as they are.

**Check what `shadcn add` changed.** It has imported `cn` from an npm package called `cn`, and installed it, instead of from `@/lib/utils`; revert `package.json` and `bun.lock` and fix the import if it does. Its components can also drop props: `Tabs` set `data-orientation` instead of passing `orientation` on to Base UI.

- **`render`, not `asChild`:** pass the element to render as, e.g. `<PopoverTrigger render={<Button variant="outline" />}>Pick</PopoverTrigger>`. Our own polymorphic wrappers (badge, breadcrumb link, the sidebar parts) use `useRender` + `mergeProps`; `Button` uses Base UI's Button.
- **Select labels:** pass `items` (value → label) to `Select` whenever labels differ from values, or the trigger shows the raw value. Build the list once and map it into the `SelectItem`s. `onValueChange` receives `null` when cleared.
- **State styling:** use `data-open:`, `data-closed:`, `data-checked:`, `data-disabled:` and `data-active:`. They come from `shadcn/tailwind.css` and are wrapped in `:where()`, so they lose to any plain utility setting the same property. Base UI writes boolean attributes only when true (`data-active`, not `data-active="false"`), so `data-[active=true]` selectors never match. Style a trigger whose menu is open with `data-popup-open:`, including submenu triggers.
- **Popups** render `Portal > Positioner > Popup`. `side`, `align` and their offsets go on the Positioner (the wrappers forward them). Size with `--anchor-width`, `--available-height` and `--transform-origin`.
- **Exit animations:** popups use tw-animate's `animate-in` / `animate-out` on `data-open` / `data-closed`. Base UI unmounts a popup when its exit animation ends, and a dialog's backdrop only when its popup goes. So a part with a shorter exit animation than its popup (a backdrop fade, say) snaps back into view until the unmount; give it `data-closed:fill-mode-forwards`.
- **Menus:** `DropdownMenuLabel` must sit inside a `DropdownMenuGroup`. Checkbox and radio items don't close the menu when clicked (pass `closeOnClick` to change that).
- **`ui/context-menu.tsx` isn't shadcn's ContextMenu.** It's the `FileContextMenu` class, which builds a native Tauri menu for the file list. Don't `shadcn add context-menu` over it. Every right-click menu for a file or folder (the file list's, the project list's, the Git tab's) starts with `pathMenuItems` from `lib/path-menu.ts`: Reveal in Finder, Open in IDE when one is set, and Copy Path.
- **Tabs with icons** use `ResponsiveTabsList` (`ui/responsive-tabs-list.tsx`) inside `Tabs`: each tab shows an icon and a label, or only the icon (with the label as a tooltip) when its label doesn't fit. It's CSS only: the icon and label sit in a one-line box that wraps and clips, so a label too wide for its tab wraps out of sight. That works for any width and any number of tabs, and labels go one tab at a time, longest first. WebKit has no way yet to hide them all at once when they overflow (scroll-state container queries), and measuring in JS would have to watch for tabs added after mount. The right sidebar's tab bar uses it.

## Icon buttons

Icon-only buttons, like those in the title bar, look like this:

```tsx
<Button
  variant="ghost"
  size="sm"
  className="size-7 p-0 text-icon [&_svg]:scale-100 [&_svg]:transform-gpu"
  title="Toggle Sidebar"
>
  <PanelLeft className="size-4" />
</Button>
```

- **`text-icon`** is the icon colour token. A state colour (e.g. `text-active` for an enabled mode) goes on the icon itself.
- **`[&_svg]:scale-100 [&_svg]:transform-gpu`** stops the icon shifting by a pixel when the button's state changes, which is visible when `disabled` toggles. Putting the SVG on its own compositing layer keeps its position stable. Apply it to every icon-only button, not just ones that can be disabled.
- **`title`** gives the tooltip. Add `aria-label` when the title isn't a good accessible name.

## Narrow containers

Sidebars can be dragged to their minimum width, so a component should fit any width it's given, with CSS alone.

- **Panel minimums go on the panel.** `react-resizable-panels` puts `style` on an inner div, so a `minWidth` there lays the contents out wider than the panel and they spill out. Use `minSize`, which takes pixels as `'200px'` (a bare number in a string is a percentage).
- **Let flex children shrink.** Text in a flex row needs `min-w-0` on itself or its wrapper, then `truncate` or `[overflow-wrap:anywhere]`. `Badge` doesn't shrink, so one holding user text needs `max-w-full` and its text in a `truncate` span.
- **Rearrange with a container query** when wrapping isn't enough. `FileItem` is an `@container`: with room, its badges stand beside the text, and in a narrow row they move to the date's line.
- **Text doesn't scale fluidly in the UI.** Fluid type is for the editor only.

## Forms

Every form is built from shadcn's `Field` parts, in one of three layouts:

- **Forms the writer fills in** (the frontmatter panel, the component builder) use `FormField` (`ui/form-field.tsx`): the label, the control in a box with a footer attached, the required edge and the description. It only shows what it's given, so each form works out its own footer. Frontmatter fields go through `FieldWrapper`, which turns the field's schema and value into the footer, so a change to any of it lands in one place.
- **Preferences** are rows of `Field` parts inside a `SettingsSection`.
- **Project settings** are a readout of what AE found rather than a form to fill in (below).

### Frontmatter fields

A frontmatter field's control sits in one box with a footer attached (the styleguide's "Frontmatter field constraints" section shows every state):

- **Every constraint the schema sets is shown, all the time.** `fieldGuidance` (`lib/field-guidance.ts`) turns them into the footer's text and count. A new kind of constraint goes there. Dropdowns, references and dates are the exception: the control only offers valid values, so their footer only appears for a value in the file that isn't one.
- **Constraints inform and never block.** AE is an editor, so anything can be typed and saved. A value outside its limits turns the footer amber (`--warning`). Red is for text that isn't being saved, like invalid JSON.
- **Problems don't nag mid-word.** A value on its way to being valid (a half-typed URL, a word under its minimum) only shows as a problem once focus leaves the field. Going over a limit shows at once.
- **A required field that's empty has a left edge** in `--required`, which goes once it's filled. Screen readers get "(required)" in the label either way.
- **The box belongs to `FormField`.** A control inside it gives up its own border, radius and focus ring, so any shadcn control works unchanged. Controls made of several boxes (image pickers) pass `framed={false}` and get the same footer as plain text.

### Project settings

The project settings dialog (`components/project-settings/`) shows how AE has read the open project (see `project-scan.md`), and changes only what it got wrong. It's laid out like macOS System Settings, in titled groups of rows, shown in the styleguide's "Project settings" section. It only ever shows the open project, so it reads the scan and `projectStore.projectSettings` like the rest of the app.

- **Help says what a setting is for,** or what you'll notice, not how AE works, and most settings need none.
- **Sources are shown once, where they're useful,** not as a label on every row, which would say "Default" everywhere on an untouched project. A value the user set gets a "Set by you" pill with its reset. A dropdown's first choice names an inherited or found value ("Detected: `title`", "From .astro-editor.json: …", "Project setting: …"), and choosing it resets. A value from the project's file without a dropdown to say so gets a "From .astro-editor.json" label (`controlNamesFile` on `Setting`). A default shows just its value.
- **Problems go at the top of a page,** with a button when one can fix it, rather than under the setting.
- **Statuses** come from `lib/project-settings/status.ts`, which the dialog, the file list's collection rows and the review toast share. An error means a collection can't be used properly (its folder is missing or outside the project, or its schema can't be read); a warning means AE has less to go on. The file list shows statuses all the time, so something that works isn't one: not an unknown loader, and not a field mapping with nothing to go on, since plenty of sites have no `draft` field. Nor is a problem with `.astro-editor.json`, which only the Project page shows.
- **Field mappings without a generated schema** offer the frontmatter keys the collection's files have, by the type of their values, since there are no schema fields to offer.
- **Other Collections** holds data collections and loaders AE can't read, since a custom loader often reads an API rather than files. AE doesn't edit them.
- **Settings for collections no longer in the config** are listed with a Clear button, except with the folder fallback, when the config's collections aren't known and clearing would lose settings for a config that's only broken for now.
- **The review toast:** opening a project with no settings file (a new project, or one whose old file was set aside) offers to open the dialog if anything has a status. Otherwise nothing appears.
- **The project's icon** is its favicon or its folder name's initial on one of the `--project-*` colours, picked from its path, so there's nothing to store or set. It tells Project Settings from Preferences, and projects apart in the project list.

### All three

- **Label wiring:** give a text control's label `htmlFor`, so clicking the label focuses it. Button-style controls (date, enum, reference and image pickers) instead get a `labelId` on the label and `aria-labelledby` on the button, because `htmlFor` would turn a label click into a button click and open the picker. `FieldWrapper` takes either.
- **Preference text inputs use `PreferencesTextInput`,** which keeps the value in local state while typing and commits on blur or Enter. Settings are written to disk asynchronously, and committing on every keystroke made the cursor jump.
- **Multi-line text uses `AutoExpandingTextarea`** (`ui/auto-expanding-textarea.tsx`), because WebKit doesn't support `field-sizing: content` across the macOS versions we support.

## Notifications

Toasts are Sonner, through shadcn's `ui/sonner.tsx`.

- **Import `toast` from `@/lib/toast`,** not `sonner`. It's a plain object, so `lib/` code and stores can call it outside React, and it gives errors (5s) and warnings (4s) longer default durations.
- **`ui/sonner.tsx` uses the app's `lib/theme-provider`**, not the `next-themes` package shadcn's version imports, and styles toasts with the popover tokens. Re-running `shadcn add sonner` would bring `next-themes` back.
- **Rust shows a toast with `send_toast_notification`** (`commands/project.rs`), which sends the `RustToast` event (`{ kind, message, description }`); `lib/rust-toast-bridge.ts` listens and calls `toast`. It's for side-channel feedback during a command, like the blocked-directory warning in `commands/project.rs`. Ordinary errors return a `Result`, and the caller shows the toast.
