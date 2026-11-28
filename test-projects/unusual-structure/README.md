# Unusual structure

An Astro site whose collections Astro Editor has to find from the content config, the loaders and Astro's data store, rather than assume `src/content/<name>`, and whose fields it can't guess. It's for trying how AE reads a project and the settings that fix what it gets wrong. Settings live in AE's app data, so trying them means setting them by hand.

Open its copy, `temp-test-projects/unusual-structure` (`bun run test-projects reset unusual-structure` makes a fresh one), not this folder.

| Collection | Where its files are | What it checks |
| --- | --- | --- |
| `posts` | `src/posts` | Content outside `src/content`. Dated file names. A draft field AE doesn't detect (`unpublished`), so it has to be set. `_idea.md` is left out by the pattern. `author` references `authors` |
| `field-notes` | `src/notes` | A quoted key that isn't the variable's name, a `new URL(…, import.meta.url)` base, and an array pattern leaving out `README.md` and `archive/` |
| `guides` | `content/guides` | A pattern prefix (`guides/**`) on a shared base, MDX only, so new files are `.mdx`. Uses components from two folders: `src/components/mdx` (the default) and `src/components/docs`. Add the second to the MDX components folders to get both |
| `projects` | `content/projects` | A folder per entry (`**/index.md`), with a cover image beside it. New files are `<date>/index.md` |
| `journal` | `src/content/journal` | No field AE detects: the title is `name`, the description `summary`, the date `created`, the draft `hidden`. Title-only file names. The pattern (`*.md`) takes only top-level files, so `archive/` is left out and new files can't go there |
| `talks` | `talks/` | A custom loader (`markdownFolder()` in `src/loaders`) AE can't read, on a folder outside `src`. AE finds its files in the data store |
| `scrapbook` | `writing/scrapbook` | A custom loader (`unrecordedFolder()`) that reads its files itself and records no file paths, so AE can't find them anywhere. Choose its folder by hand |
| `feed` | `src/content/feed` | A loader AE can't read, with no entries, so AE looks in `src/content/feed` by name and finds a file there |
| `bookmarks` | None | A loader standing in for an API, so there are no files: AE lists it under Other Collections, not as a problem |
| `authors`, `links` | `src/data` | Data collections: a `file()` JSON referenced by `posts`, and a glob of YAML |

The site icon is `public/favicon.ico`, to check AE reads ICO project icons.

The home page lists every collection's entries with their files and references, and each Markdown or MDX entry has a page, so `bun run build` checks the whole site. `feed` and `bookmarks` warn that they're empty, which is expected.

After changing `src/content.config.ts`, run `bun install` and `bun run astro sync` here and commit the regenerated `.astro/`.
