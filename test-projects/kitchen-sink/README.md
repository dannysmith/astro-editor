# Kitchen sink

For agents driving the dev app: every field type and control, awkward frontmatter, all the Markdown and MDX syntax, the sorting cases and a big collection, in one site. Its realistic parts are a community bike workshop's site; the rest are test entries named for what they test. `AGENTS.md` says what's where.

Open the copy in `temp-test-projects/kitchen-sink` (`bun run test-projects reset kitchen-sink` puts it back), not this folder. It runs and builds, with a page for every entry, so a wrong import the component builder added fails `astro build`. Nobody needs to browse it.

The images are drawn for testing: each shows its own file name, size and format, so a preview shows which file was found. There's one in each format Astro reads (PNG, JPG, GIF, AVIF and SVG), in several shapes and sizes. `src/content/articles/2025-03-08-from-the-archive-the-wheels-of-chance.md` is the opening of H. G. Wells's novel, which is in the public domain, from Standard Ebooks.

`.git-history.sh` makes the history for `bun run test-projects external kitchen-sink`: one commit, pushed; a pre-commit hook that strips trailing spaces from staged Markdown and stages it again; a pre-push hook that refuses while `.block-push` exists; and someone else's work under way, a staged edit to `astro.config.mjs` and an unstaged one to this README.

After changing `src/content.config.ts`, run `bun run astro sync` here and commit the regenerated `.astro/`.
