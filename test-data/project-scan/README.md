# Project scan

A small site's ordinary collections (`blog`, `notes`, `docs`, `authors`, `links`) plus the loader shapes AE can't read from the content config: custom loaders, third-party ones, inline ones, and collections imported or spread into the config. It's for comparing what AE infers about each collection with what Astro writes to its data store. To try it in the app, open a copy rather than this folder, e.g. `rsync -a --exclude node_modules test-data/project-scan/ $TMPDIR/project-scan/`.

Rust tests read this project and its data store, so changing it can fail them:

- `project_scan_site_matches_the_snapshot` in `collections.rs` keeps what AE reads from every collection (its kind, folder, detected fields and schema) in `scan.txt`. After a deliberate change, or regenerating `.astro/`, rerun it with `UPDATE_SNAPSHOTS=1` and review the diff.
- `finds_unreadable_loaders_files_in_the_data_store` in `collections.rs` asserts the folders AE finds for the loaders it can't read.
- `reads_a_store_astro_wrote` in `data_store.rs` reads the committed store.

The tests scan a copy without `node_modules`, so they read the committed store even when `astro sync` or `astro build` has written a newer one to `node_modules/.astro/`.

`.astro/data-store.json` is committed with the other generated files, so the copy and the tests have a data store without anyone running Astro. After changing the content config or the content, run `bun run dev` here briefly to regenerate it, and commit what changes. The store records the dev server's port, so use the default, 4321. An agent should run `ASTRO_DEV_BACKGROUND=0 bun run dev`: otherwise Astro runs the server in the background when it detects an agent, and writes a JSON logger into the store. `bun run deps update-sites` regenerates the store along with the sites' updates.

Run `bun install`, then `bun run dev` or `bun run build`. Nothing needs the network or secrets. The home page lists every collection's entries with their files and resolved references, and each Markdown or MDX entry has a page at `/<collection>/<id>/`, so a loader that's set up wrong shows up as a missing collection or a failed build. `astro dev` writes the data store to `.astro/data-store.json`; `astro sync` and `astro build` write it to `node_modules/.astro/data-store.json`.

Three warnings are expected:

- `astro-loader-obsidian` declares its schema as a function, which Astro 7 ignores.
- Astro can't make a JSON schema for `garden`, because `ObsidianDocumentSchema` is a zod 3 schema. Its entries still validate.
- `bookmarks` doesn't exist or is empty, because its loader stores nothing.

| Collection | Loader | Files | What AE infers from the config |
| --- | --- | --- | --- |
| `blog`, `notes`, `docs` | `glob()` | `src/content/blog`, `src/content/notes`, `src/docs` | Read from the config |
| `authors`, `links` | `file()` JSON, `glob()` YAML | `src/data` | Data, read from the config |
| `journal` | Inline object loader that calls `glob()` | `writing/journal` | Unknown: looks in `src/content/journal`, which doesn't exist |
| `bookmarks` | Custom loader that stores nothing | None | Unknown. Absent from the store, like a loader that failed |
| `recipes` | `markdownFolder()` from `src/loaders`, wraps `glob()` | `src/content/recipes` | Unknown, but the `src/content/<name>` guess is right |
| `talks` | `markdownFolder()` | `talks/`, with year subfolders and MDX | Unknown: looks in `src/content/talks` |
| `pages` | `i18nLoader()` from `astro-loader-i18n`, wraps `glob()` | `src/i18n-pages/{en,de}` | Read from the config, as a glob. Starlight's `i18nLoader()` has the same name, but takes no options |
| `garden` | `ObsidianMdLoader()` from `astro-loader-obsidian` | `vault/`, file names with spaces | Unknown. Astro can't generate its JSON schema (zod 3), and its ids are slugs, not file names |
| `podcasts` | `glob()`, imported from `src/collections/podcasts.ts` | `src/podcasts` | Unknown. Its `host` references `team` |
| `team` | `jsonRecords()` from `src/loaders`, wraps `file()` | `src/data/team.json` | Unknown |
| `scrobbles` | `apiRecords()`, a stand-in for an AT Protocol or Notion loader | None | Unknown. In the store with ids and data, no files |
| `guides` | `glob()`, spread in from `src/collections/extra.ts` | `src/guides` | Missing entirely |

AE then looks in the data store for the unknown ones and finds every collection's files, except `bookmarks` and `scrobbles`, which have none. It adds `guides`, and `team` becomes a data collection.

`astro-loader-obsidian` 0.10.0 needs `hast-util-from-html` installed alongside it on Astro 7. The MDX files use their components without importing them, so the entry page passes them to `<Content components>`.
