# Demo

For showing Astro Editor off: the website's screenshots, live demos, screen shares and videos. It's Alex Morgan's blog about slow living, reading, travel and food, in American English. Everything in it is realistic and happy-path, with no test files or edge cases, and it changes rarely and deliberately, since public screenshots depend on its files.

Open the copy in `temp-test-projects/demo` (`bun run test-projects reset demo` puts it back), not this folder. Screenshots use the external copy with its git history (`bun run test-projects external demo`).

| Collection | Where | What it shows |
| --- | --- | --- |
| `articles` | `src/content/articles`, in topic folders plus two dated files at the top | Min and max lengths and descriptions (counters and help text), a nested `cover`, `author` and `relatedArticles` references, drafts, components in MDX |
| `notes` | `src/content/notes` | Nested `metadata` (with a date, which shows in sorting) and `coverImage`, an `emoji` field (the emoji picker), `sourceURL`, three drafts |
| `books` | `src/content/books` | Real covers, an enum, numbers, a `reviewer` reference, and draft and date fields with their own names (`draftBookReview`, `dateRead`), which the settings map |
| `wantToRead` | `src/loaders/wishlist.ts` | Entries from code, standing in for a reading app's API, so AE lists it under Other Collections |
| `authors` | `src/content/authors.json` | A `file()` collection, referenced from articles and books |

Files the website's screenshots open, so change them with care: `articles/travel/weekend-in-lisbon.md`, `articles/lifestyle/favorite-cookbooks-2024.mdx`, `articles/lifestyle/walking-to-work.md` (the Copyedit draft, with its mistakes on purpose), `books/atomic-habits.mdx`, `notes/habit-formation-podcast.md`, `notes/one-pot-pasta-recipe.mdx` (keep it as the website's VS Code screenshot on the introduction page shows it; no `metadata`, so a required nested field shows as missing) and `notes/atomic-habits-quote.md`.

Other files with a job:

| File | For |
| --- | --- |
| `articles/2026-11-25-my-winter-reading-list.mdx` | The showcase for the main screenshots and the VS Code comparison. At the top of the list: a dragged-in cover with its required `alt` left as `""` (AE shows it missing, and the build still passes), the rest of the frontmatter filled in except `slug` and `updatedDate`, several imports, and a couple of mistakes near the top for Copyedit. A draft, since Alex is still writing it |
| `notes/farmers-market-saturday.md` | A short draft at the top of notes, full of spelling, grammar and word-choice mistakes, for Copyedit |
| `notes/habit-formation-podcast.md` | The newest published note: its first two paragraphs show bold, italic and inline code |
| `articles/travel/scottish-highlands.mdx` | The long one, with headings down to h4: focus and typewriter modes, heading navigation |
| `articles/2026-10-14-a-year-of-reading.mdx` | Most of the components, including `Recommendation` with every prop filled and one each from React, Svelte and Vue |
| `articles/lifestyle/deleted-social-media.md` | Plain Markdown, nothing else |

Images that AE would have added are where it puts them, with dated names: `src/assets/articles/` (the Highlands, pottery and Lisbon photos) and `src/assets/notes/` (coffee). Covers and book covers have plain names. The photos are from Unsplash, under its licence: João Reguengos, Mehmet Bozgedik, Polina Kocheva, Nick Fewings, Matthew Feeney, Katia De Juan, Martin Bennie, Haberdoedas, Julian Hochgesang, Earl Wilcox, Viviane Okubo, Szymon Satora, Carmen Laezza and Katja Rooke and Sixteen Miles Out. Book covers are from Open Library.

`src/components/mdx/` holds the components for the component builder, with a barrel (`index.ts`) that some files import from as `@/components/mdx`. Most are Astro. `BookCard` is the one the builder screenshots fill in. `Recommendation` has as many kinds of prop as the builder reads: strings, numbers, booleans, literal unions with defaults, an array, a date, an image, entries from a content collection and from a JSON one, JSDoc and a slot. React (`UpdateNote`), Svelte (`Poll`) and Vue (`Spoiler`) have one each.

`.git-history.sh` makes the external copy's history, for the Git tab: Alex Morgan's own identity with no signing or hooks, four commits over two months with the last not pushed, the Lisbon article mid-edit with two new photos in it and a third added and taken out again, an edit to a note, and the Copyedit draft never committed.

Project settings live in AE's app data, so they survive a reset but not a new machine. Demo is meant to be used with these:

- **Project:** Add imports for components on.
- **`articles`:** file name pattern `{YYYY-MM-DD}-{slug}`.
- **`books`:** draft field `draftBookReview`, published date field `dateRead`.

After changing `src/content.config.ts`, run `bun run astro sync` here and commit the regenerated `.astro/`.
