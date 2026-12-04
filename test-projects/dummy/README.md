# Dummy

Danny's personal site, in miniature: articles, notes and projects about making software. It starts from how a real site would be written, with extra files for trying things in Astro Editor (a Markdown demonstration, a long piece of prose, a scratchpad). It's for running through AE in a few minutes to check it feels right, and for general use. Files that test one awkward case belong in `kitchen-sink`.

| Collection | Where | What it has |
| --- | --- | --- |
| `articles` | `src/content/articles`, flat | Dated file names, mostly MDX (many without components), four drafts (two from years ago), a nested `cover` object with an image, tags, `author`, `series` and `relatedArticles` references, a `slug` (`bun-cli`), a guest post on another platform, and `_a-half-finished-thought.md`, which the pattern leaves out |
| `notes` | `src/content/notes`, with `links/` and `quotes/` | Link posts with `sourceURL` and a `rating`, emoji, quotes, undated notes, a one-line note, four drafts, an MDX note with components, and images dragged in |
| `projects` | `src/content/projects` | Enums with descriptions, `icon` and `image` images, URLs, a draft. No date, so it sorts by title |
| `reading` | `src/loaders/bookshelf.ts` | Entries from code, standing in for an API, so there are no files: AE lists it under Other Collections |
| `authors`, `series` | `src/content/*.json` | `file()` data collections, referenced from articles |

Files with a particular job:

| File | For |
| --- | --- |
| `articles/2026-11-20-scratchpad.mdx`, `notes/2026-11-21-playground.md` | Quick typing tests. Recent dates keep them near the top |
| `articles/2025-06-21-three-men-in-a-boat.md` | Long prose (two public-domain chapters) with headings at every level: Copyedit, heading navigation, scrolling, selecting |
| `articles/2024-08-22-in-praise-of-plain-text.mdx` | Shorter prose with footnotes |
| `articles/2026-03-03-markdown-demonstration.md` | Every kind of link and image: remote, beside the file, `/src/assets/…`, HTML, inline, reference links, links to the site's own pages |
| `articles/2025-04-30-how-this-blog-is-made.mdx` | Most Markdown syntax and some components, including an entry prop loaded with `getEntry` |
| `articles/2026-01-09-every-component-on-this-site.mdx` | Every MDX component, with its variants, for checking the rendered site |
| `articles/2024-06-04-a-field-guide-to-css-grid.mdx` | A long article with a cover, a table of contents and components |
| `articles/2024-10-21-writing-a-cli-in-bun.md` | Code blocks in several languages |
| `articles/2025-11-18-keyboard-shortcuts-worth-learning.md` | Copyedit: a draft full of spelling, grammar and style mistakes |

Images that AE would have added are where it puts them: `src/assets/<collection>/YYYY-MM-DD-name.ext`, linked by paths relative to the file.

New articles and notes start from the templates in their folders, `articles/.astro-editor/template.mdx` and `notes/.astro-editor/template.md` (with a comment, an import and a component in the article's). AE and Finder hide them, since they're in a dot folder. The articles collection's `[^_]*` pattern would load a dotfile template like `.template.md` as an entry, but not one in a dot folder.

`src/components/mdx/` holds the components to insert with the component builder. Most are Astro, covering literal unions with defaults and slots (`Callout`), a slot and nothing else (`Center`), images (`Figure`), collection entries from a folder (`RelatedPost`) and from a JSON file (`AuthorCard`), numbers with defaults (`ProgressBar`), arrays (`ColorPalette`), JSDoc on props (`YouTube`, `PullQuote`), and plain optional strings (`BookmarkCard`). There's one each in React (`UpdateNote`, a date), Svelte (`Poll`) and Vue (`Spoiler`, runtime `defineProps`). `src/components/ui/` is the site's own header and footer, which aren't for inserting.

`.git-history.sh` makes the history for `bun run test-projects external dummy`: commits by you (your git identity) and Sam over two months including a rename, one commit not pushed, a commit of Sam's on the remote that the copy hasn't pulled (so a push is rejected until it pulls), and an uncommitted edit.

Dummy is meant to be used with these project settings:

- **Project:** Add imports for components and Reorder frontmatter both on.
- **`articles`, `notes`:** file name pattern `{YYYY-MM-DD}-{slug}`.
- **`projects`:** file name pattern `{slug}`, description field `byline`, published date field `startDate`.