# Project scan

How AE works out a project's collections, where their files are and how they're set up. For what each collection's schema becomes, see `schema-system.md`; for the files AE stores, `app-data.md`. The shapes are in `src-tauri/src/models/collection.rs` (what's resolved) and `src-tauri/src/models/preferences.rs` (what's stored).

## The model

Everything AE knows about a project is one of three kinds of thing:

- **What Astro says:** read from the project on every scan and never stored.
- **What the user chose:** stored, and only when they set something.
- **What the project's `.astro-editor.json` says:** settings committed with the site, shared by everyone who edits it (see [The project's file](#the-projects-file)).

Rust combines them: `collections::scan_project` reads the content config (`content_config/`), applies the stored settings, the project's file and the conventions, and returns a `ProjectScan`. The frontend holds it in the collections query and reads it through `lib/project-scan.ts` and the hooks in `hooks/settings/`. It never resolves a setting itself. Every resolved value carries its source (`SettingSource`): set, project, project file, global, config, schema, data store, convention or missing, which is how Project Settings can say where each came from.

## What Astro says

- **Content config:** the first of `src/content.config.{mjs,js,mts,ts}` that exists, else `src/content/config.{ts,js,mjs,mts}`, in Astro's own order. It's parsed as TypeScript with swc and read statically, never run: the `collections` export, the `defineCollection()` behind each key (following local variables and renamed imports), and the loader inside it.
- **Collection:** a key in the `collections` export. The key is the name (`{ posts: blog }` is `posts`) and names `.astro/collections/<name>.schema.json`.
- **Schema:** any `schema` option counts, even one AE can't follow (imported from another file), so its status can say when `astro sync` hasn't run. What it becomes is in `schema-system.md`.

### Loaders

The loader decides where a collection's files are:

- **`glob({ base, pattern })`** loads entries from files under `base`, matched by `pattern`. A `base` or `pattern` AE can't read (computed at run time) falls back to the convention below, with a warning.
- **No loader** is a legacy collection, which Astro loads from `src/content/<name>`. When no collection has a loader, Astro also makes a collection of each undefined `src/content` folder, and so does AE.
- **Loaders that wrap `glob()`** are read as globs: Starlight's `docsLoader()`, and astro-loader-i18n's `i18nLoader()` and `i18nContentLoader()`, which take its options.
- **Data:** `file()`, Starlight's `i18nLoader()`, legacy `type: 'data'`, and globs whose pattern can only match data files. In the scan, but not the sidebar.
- **Unknown:** anything else: a custom loader, a loader written in place, or a collection whose definition couldn't be followed, like one imported from another file. AE looks for its files in the data store (below), else in `<content folder>/<name>`.

`loaderName` is the loader function's name whenever it's called by name, whether AE can read it or not, so Project Settings can say which loader a collection uses.

### The data store

For the collections AE can't follow in the config, Astro's data store (`data_store.rs`) says where it last loaded their entries from. A collection whose entries each come from their own `.md` or `.mdx` file gets the deepest folder holding them all; one whose entries come from JSON, YAML or TOML files is data. Anything else (entries without files, like an API loader's), or a collection the store doesn't have (no entries, a failed loader, or Astro hasn't run), falls back to `<content folder>/<name>`.

When the config spreads collections into its export (`{ blog, ...extra }`), AE can't see their names, so every collection in the store that the config doesn't name is added as an unknown loader.

The scan reads the store whenever it runs, but the watcher doesn't watch it: `astro dev` rewrites it on every content change, and where a collection's files are rarely changes.

### Folders

A collection's folder (`Collection.path`) is what the sidebar browses: `base` plus the pattern's fixed prefix (`blog/**/*.md` on `src/content` is `src/content/blog`). Entry ids and pattern matching stay relative to `base` (`Collection.base`), so `FileEntry.id` is `<collection>/<path from base>` and `astroEntryId` gives Astro's id.

A collection whose folder is missing, or outside the project (Astro allows that; AE only reads and writes inside it), is still in the scan with its `folderStatus`, but not in the sidebar (`isBrowsable`).

With no config, or none AE can read, every subfolder of the content folder becomes a schemaless collection (`fallback` in the scan). This is deliberate: it keeps AE useful as an editor for Markdown files on disk.

## Which files are entries

`content_config/pattern.rs` matches like Astro's tinyglobby and picomatch for the forms people write. Patterns it can't read (extglobs like `@(md|mdx)`) are reported in `patternError`, and the collection falls back to the legacy pattern.

- **Files the pattern leaves out** are hidden, or shown dimmed when the collection's `skippedFiles` setting is `dim`, because a `README.md` should never show but drafts named `_draft.md` usually should. Dimmed files open and edit like any other, but `FileEntry.is_entry` is false, so the reference pickers and the Content Finder never offer them. Files and folders starting with `.`, and `node_modules`, are always skipped.
- **New files must match the pattern,** or they'd be written and never shown. When no name could match, the new file command says so and creates nothing.

## What the user chose

A project's settings are sparse: a missing key is unset, nothing is ever seeded, and clearing a field removes it. Each setting has one home; only the asset settings and the new file type have two levels.

| Setting | Home | When unset |
| --- | --- | --- |
| Collection folder | Collection | From the loader; else from the data store; else `<content folder>/<name>` |
| Show files Astro skips (`skippedFiles`) | Collection | Hide |
| Title, description fields | Collection | A string field named `title` / `description` in the schema |
| Published date field | Collection | The first date field named `pubDate`, `date` or `publishedDate` |
| Draft field | Collection | A boolean field named `draft` |
| Default sort | Collection | Published date, newest first; else title |
| New file type | Collection → global | The global preference |
| File name pattern | Collection | `{YYYY-MM-DD}`: today's date. Applied by `lib/files/file-name-pattern.ts`; Rust picks a free name |
| Link URL pattern | Collection | A relative file path |
| Assets folder | Project → collection | `src/assets`; images go in `<assets>/<collection>/`. With a leading `./` or `../` it's relative to the entry, and images go straight in it |
| Absolute or relative image paths | Project → collection | Relative |
| MDX components folders | Project | `src/components/mdx`. A list: the component builder reads each, and a component in two of them (one inside another) once |
| Add component imports | Project | Off |
| Reorder frontmatter | Project | Off: an edit leaves keys where they are. On, an edited file's keys go in schema order, then the rest alphabetically, but only in a collection whose whole schema is known |
| Content folder | Project | `src/content` |

- **Field detection** looks in the schema by name and type. Without a schema, the conventional names apply and are read from each file's frontmatter. A schema without a matching field leaves the setting missing: no draft badge or filter, for example.
- **The pattern decides the file type** when it only matches `.md` or only `.mdx`; the setting matters only when it allows both.
- **A folder override replaces `base`,** and the pattern applies inside it, without its fixed folder prefix (`blog/**/*.md` becomes `**/*.md`), since the override replaces the folder that prefix named.
- **The content folder** is only used where the loader doesn't say: for unknown loaders and the folder fallback.
- **Default sort** is what the sidebar's Default sort mode does. The sort the writer picks in the sidebar stays per session.

### The project's file

`.astro-editor.json` at the project root is a stored project settings file without `version` and `path`, committed so everyone editing the site shares it. `project_file.rs` reads it; AE never writes it.

- **Per key, it goes under the writer's settings** and over what was read or the convention (`layered` in `collections.rs`). A collection's value, from either, beats the project's.
- **Unknown keys are ignored.** A file that isn't JSON or has a wrong type is ignored entirely, with serde's error in `ProjectScan.projectFile`. Its problems show on the Project page only, not as statuses, since AE works fully without it.
- **Its JSON Schema** (`website/public/astro-editor-config.schema.json`) is generated from the settings types by a test, which rewrites it and fails when it's out of date. The types' doc comments become its descriptions, which editors show, so write them for users.

## Rescanning

- **The watcher** watches each collection folder, `src/` and `src/content/` (for the content config, including one created later), `.astro/collections/` and the project root, not its subfolders (for `.astro-editor.json`). A change to the config, a schema or the project's file rescans the project. A collection folder that doesn't exist can't be watched; once it's created, the next periodic rescan (every 5 minutes) finds it and restarts the watcher.
- **A settings change can move a collection's files.** So after one, the open file is saved and closed if its collection's folder, base or pattern changed, and the sidebar, file listings and watcher are refreshed as for a content config change.
