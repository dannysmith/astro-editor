# Kitchen sink: for agents

A starting point for testing Astro Editor in the dev app. Work in the copy, `temp-test-projects/kitchen-sink`: change, add and delete files freely, and `bun run test-projects reset kitchen-sink` puts it back. Open it with `bun run app open-project`.

Most files open by saying what they're good for testing, in their first paragraph or a `> Good for testing:` line, so searching the copy for a feature usually finds a file to start from. If nothing fits, copy the closest file and change it. Any file in the copy is yours to edit for the work in hand. `articles/2026-11-30-scratchpad.mdx` and `notes/2026-11-30-playground.md`, at the top of their lists, are there for when no other file suits; there's nothing special about them.

## Collections

| Collection | Folder | What's in it |
| --- | --- | --- |
| `articles` | `articles/` | A bike workshop's blog. Real prose with headings (focus and typewriter modes, heading navigation), a 7,000-word piece for scrolling, a Copyedit draft full of mistakes, code blocks in many languages, all Markdown syntax, every kind of link and image, and an MDX post using every component. Covers, references to authors and other articles |
| `notes` | `notes/`, with `tips/` and `news/` | Short notes, with the sorting cases: same-day dates, undated notes, a timestamp file name, a date only in the file name. Drafts, an emoji, a link post with a rating |
| `allFieldTypes` | `all-field-types/` | One schema with every kind of field and control, nested objects, images, references, nullable fields and Zod 4 shapes, and files showing its states: all filled, only required, nulls, required fields missing, wrong types |
| `yamlQuirks` | `yaml-quirks/` | YAML written unusually: comments, quoting, block strings, unknown keys, anchors, dates, empty and missing frontmatter, a BOM, CRLF, whitespace around the fences, and frontmatter AE can't read |
| `projects` | `work/` | A folder not named after its collection. No date, so it sorts by title, and an `order` field |
| `logbook` | `logbook/` | About 300 short dated entries, for scrolling and filtering a long list |
| `schemaless` | `schemaless/` | No schema: AE works out the fields from the files |
| `authors`, `links` | `authors.json`, `src/loaders/bookmarks.ts` | A JSON collection the others reference, and one from code, listed under Other Collections |

Files whose names start with `_` are invalid on purpose (missing required fields, wrong types, unreadable YAML). The collections' patterns leave out `_` files, so Astro skips them and the site still builds. AE lists them, dimmed, when Show files Astro skips is on in the collection's settings.

For example: to work on the frontmatter panel's image controls, open `all-field-types/everything-filled.md`. To check what the component builder writes, insert a component into an MDX file and compare it with `articles/2026-01-09-every-component.mdx`, which imports them in several of the ways sites write them.

## Components

`src/components/mdx/` has a component for each kind of prop the builder reads: Astro ones (slots, literal unions, images, collection and JSON entries, numbers, arrays, dates, booleans, JSDoc), two each in React, Svelte and Vue written different ways, and a barrel `index.ts`. `src/components/Page.astro` is outside it, so the builder shouldn't offer it.

## Checking a change

- `bun run build` here (in the copy) fails if any entry is invalid or an import is wrong.
- After changing `src/content.config.ts`, run `bun run astro sync`. In `test-projects/kitchen-sink` itself, commit the regenerated `.astro/` too.
- For the Git tab, `bun run test-projects external kitchen-sink` makes a copy outside the checkout with a git history and hooks (see `.git-history.sh`).

## Settings

Project settings live in AE's app data, not here, and a new worktree's dev app starts with none. Use these unless you're testing a setting:

- **Project:** Add imports for components on.
- **`articles`:** file name pattern `{YYYY-MM-DD}-{slug}`.

To set both at once, with the project open:

```bash
bun run app eval "window.__agentBridge.setProjectSettings({ project: { addComponentImports: true }, collections: { articles: { fileNamePattern: '{YYYY-MM-DD}-{slug}' } } })"
```
