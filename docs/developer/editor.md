# Editor

The writing surface is vanilla CodeMirror 6 (no React wrapper), parsed by Lezer's markdown grammar. This doc covers the rules for touching `Editor.tsx`, how the editor scrolls and takes focus, and how highlighting works and where it doesn't. How edits get to disk without losing anything, and how the editor follows the file on disk, is in `saving-and-loading.md`. Each extension in `src/lib/editor/extensions/` has a header comment explaining what it does and why; read those for detail.

## One Lezer, one CodeMirror

Only one copy of `@lezer/common` and of each `@codemirror/*` package may be installed. Lezer's `Tag` and tree objects from different versions aren't compatible, so a duplicate breaks highlighting at runtime without an error, and a duplicate `@codemirror/view` breaks typecheck. `package.json` pins `@lezer/common` with `overrides`, but `bun update` can still leave older copies nested under other packages. AGENTS.md has the check and the fix.

## Editor.tsx

`Editor.tsx` owns the `EditorView` by hand, and the store mirrors it rather than driving it:

- **The view is created once** (an effect with empty dependencies). Recreating it would lose undo history, selection and scroll.
- **Typing flows editor → store.** The update listener writes `editorContent` to the store, which marks the file dirty and schedules auto-save.
- **Everything else flows store → editor through `useEditorStore.subscribe`,** not a React subscription, so typing never re-renders the component. It's wrapped in `React.memo` with a comparator that always returns `true` for the same reason.
- **Store-to-editor writes set `isProgrammaticUpdate`** so the update listener doesn't mistake them for typing. Without it, loading a file would mark it dirty and save it straight back.
- **A file opening replaces the whole document and starts the undo history afresh** (`loadDocument` in `lib/editor/load-document.ts`), even when the text is what the editor already holds, so undo can't reach the previous file and nothing of it carries over. A change on disk to the open file doesn't: it comes in as edits (`lib/editor/disk-sync.ts`), which put their own text in the store. Any other store write that differs from the document replaces it too, which loses the scroll position (and typewriter mode re-centres on any edit but a change on disk), so it shouldn't happen. See the round trip in `saving-and-loading.md`.
- **Modes** (focus, typewriter, the Alt key for URL and image hover) are toggled with state effects, not by recreating extensions.

## Scrolling and focus

The editor scrolls itself: `.cm-scroller` (`view.scrollDOM`) is the scrolling element, and `MainEditor`'s container doesn't scroll. That lets CodeMirror's scroll handling work fully. It keeps the text still when lines above the view change height as they're measured, which it only does for an outer scroll container while the editor has focus. The 24px side margins are padding on `.cm-scroller`, so the scrollbar sits at the pane's edge and the margins scroll the text too.

- **Scroll with CodeMirror, not the DOM.** To scroll something into view, dispatch `EditorView.scrollIntoView` (or `scrollIntoView: true` on a transaction). Setting `scrollTop` directly is for keeping the text still when the layout changes under it, as typewriter mode does when its padding comes and goes.
- **Every scroll into view is animated** by `extensions/smooth-scroll.ts`, a `scrollHandler` that moves `.cm-scroller` a step per frame, reading the target again each frame because a long document's heights are estimates until drawn. Its frame loop has to stay outside CodeMirror's measure cycle: the cycle keeps using the scroll position it read when it started, so moving it from inside sends long jumps to the wrong place. CSS `scroll-behavior: smooth` isn't an option: WebKit would also animate CodeMirror's height corrections, and a correction mid-animation cuts it short. A file load scrolls instantly, and Reduce Motion turns animation off.
- **Typewriter mode centres a mouse selection half a second after mouseup,** not straight away. Scrolling between mousedown and mouseup makes CodeMirror read a click as a drag, and scrolling during a double-click disturbs it.
- **Focus the editor with `view.focus()`** (or `focusEditor()` from `lib/focus-utils.ts`), never by focusing `.cm-content`. WebKit 26 ignores `focus({ preventScroll: true })` and scrolls to the editor's old selection, often the top of the document. CodeMirror works around it, but only when it knows it's in Safari 26, which is why the macOS window's user agent says so (see `cross-platform.md`).
- **Don't decorate the whole document at once.** A decoration change that touches every visible line makes CodeMirror rebuild them all, and while it does the content is briefly short enough for the browser to clamp the scroll position, so the view jumps. Focus mode dims lines with a class on the content and decorates only the line holding the cursor. Provide styling-only decorations as a function (`EditorView.decorations.of(view => …)`): decorations provided directly are treated as able to change line heights, so CodeMirror re-estimates the heights of every line they change on.
- **Toolbar buttons don't take focus** (`TitleBarToolbar` cancels mousedown on its buttons), so clicking one leaves the cursor where it was.

## Highlighting

Highlighting runs through custom tags rather than `@lezer/highlight`'s built-in `tags.*`, so headings, emphasis and their syntax marks can be styled separately:

- `syntax/markdownTags.ts` defines the tags;
- `syntax/styleExtension.ts` maps Lezer nodes to them with `styleTags`;
- `syntax/highlightStyle.ts` maps tags to styles.

**Contextual mark rules don't fire.** Since `@lezer/highlight` 1.2.3, `@lezer/markdown`'s built-in rule (every mark → `tags.processingInstruction`) is checked before ours, so a rule like `'ATXHeading1/HeaderMark'` in `styleExtension.ts` is silently ignored. `extensions/syntax-mark-decorations.ts` works around this by walking the tree and decorating heading, emphasis and strong marks directly, and `theme.ts` gives those classes `inherit !important` to beat the inner highlight spans. Style any new contextual mark the same way.

`styleTags` also only applies to the exact node, not its children, which is why whole-blockquote styling is a line decoration (`blockquote-style.ts`).

**MDX files are parsed as MDX.** `syntax/language.ts` holds the Markdown language in a compartment, and `Editor.tsx` switches it with `setEditorLanguage` when a file opens. In an `.mdx` file, `syntax/mdx.ts` reads a line holding only JSX tags (which may span lines) as an `HTMLBlock` of just those tags, so a component's contents parse as Markdown, as MDX renders them; it also drops indented code, which MDX doesn't have. In a `.md` file CommonMark's HTML blocks stay, since Astro doesn't render Markdown inside raw HTML either. Reusing `HTMLBlock` keeps tag highlighting and Harper's masking working unchanged. MDX tags are parsed as JSX, so attribute expressions highlight, except a tag starting `</`, which JSX can't parse without its opening tag and goes to HTML.

**Code in fenced blocks** is parsed in the fence's language (`syntax/codeLanguages.ts`: `@codemirror/language-data`, loaded lazily, plus Astro as TSX and Svelte as HTML), and coloured by the standard `tags.*` rules in `highlightStyle.ts`, each with its own `--editor-color-code-*` token. It's only shown highlighted in the block holding the cursor: `code-block-background.ts` adds `cm-codeblock-active` to that block's lines, and `theme.ts` resets the colour and weight of code spans in every other block. lang-markdown mounts code (and HTML) as overlay trees, which `Tree.iterate` doesn't enter, so extensions that walk the tree for Markdown nodes never see a heading or emphasis inside a ```` ```markdown ```` fence. Only the parser of a nested language is used, not its extensions, so no completions or auto-closing tags come with it.

Colours and type come from `editor-styles.md` and the `--editor-color-*` tokens in `App.css` (see `color-system.md`).

## Spelling, grammar and style checks

The Copyedit panel's checks run [Harper](https://writewithharper.com) through `@codemirror/lint`. The code is in `extensions/harper/`, and each file's header says what it does. Things to know before changing it:

- **Harper checks a masked copy of the document.** `prose.ts` replaces everything that isn't prose (code, URLs, tags, MDX) with a private-use character, keeping the document's length, so Harper's offsets are document positions. New Markdown or MDX syntax that isn't prose needs masking there, or Harper will check it.
- **Harper runs in its own worker** (`harper.worker.ts`), which answers with plain data. The main thread never loads harper.js or its WebAssembly, so don't import harper.js values outside the worker (types are fine).
- **A fix only applies while the issue covers the text it was raised on** (`issues.ts`). Checks are a second or more behind typing, so anything that edits the document from an issue has to go through `applyFix`.
- **Hover tooltips share a box.** CodeMirror shows every hover tooltip at a position as sections of one box, so Harper's and an outside change's can show together. `extensions/tooltips.ts` styles the box and the parts both use (the kind of thing at the top, quiet actions at the foot). The lint package's own tooltip is emptied with `tooltipFilter` but still adds an empty section, which is hidden.

## Outside changes (experimental)

Behind the Outside changes switch, `extensions/outside-changes/` marks the text of the open entry that changed on disk since the writer last accepted it. Each file's header says what it does. Where it meets loading and saving:

- **It follows changes on disk** through their `diskChange` transaction (see `saving-and-loading.md`), whether or not the entry has unsaved edits: the text from before it becomes the accepted text, and what it changed is marked.
- **It puts back what was kept for an entry just after it loads,** from its record in app data, which is read as the entry opens. `Editor.tsx` and `loadDocument` don't know about it.
- **It keeps a record per entry** whenever the editor holds what's on disk (the document is the base): on load, when the base changes, and on accepting. An entry left with unsaved edits is recorded once its save has written them (`entrySaved`, called by `saveFile`). Deleting or creating a file forgets its record (`lib/files/delete.ts`, `useCreateFileMutation`), and renaming moves it (`lib/files/rename.ts`).

## Pasting and dropping

`lib/editor/paste/` and `lib/editor/dragdrop/`. Drops come from Tauri's drag-drop event as file paths; pastes come from WebKit's `paste` event. Both save into the collection's assets through `add_to_assets` in `commands/files.rs`, which converts HEIC to JPEG (`heic.rs`), because Astro can't use it.

- **Images on the clipboard arrive as files** in `clipboardData.files`: screenshots and images from Preview as `image.png`, Photos' as a UUID-named JPEG, Finder's with their names. Copy Image in a browser also gives HTML that's only the `<img>`, which is where the alt text comes from.
- **Copied rich text is converted from its HTML structure only** (`html-to-markdown.ts`). WebKit strips Word's list markup before the page sees it, so Word's lists and headings, which are only bullets, indents and fonts, paste as paragraphs. That's deliberate: guessing structure from styling is where converters grow. The test fixtures are real pastes from Safari, Chrome, TextEdit and Word.
- **⇧⌘V (paste as plain text) gets no paste event** from WebKit, so it reads the clipboard through the clipboard plugin in Rust; `navigator.clipboard.readText()` would show a permission prompt.

