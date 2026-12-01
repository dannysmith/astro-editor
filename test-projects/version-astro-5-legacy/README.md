# Version: Astro 5, older collection format

The same small site as the other `version-astro-*` projects, in the content collection format from before Astro 5's content layer, frozen on Astro 5.18.2. Many sites upgraded from Astro 4 still use it, Astro 5 still accepts it, and Astro Editor supports it.

- `src/content/config.ts`, not `src/content.config.ts`
- Collections are folders in `src/content/` with a `type` and no loader: `blog` is `type: 'content'`, and `authors` is `type: 'data'`, one JSON file per author
- The schema and posts are the same as `version-astro-5`'s

**Never upgrade it.** Astro 6 dropped this format. Its dependencies are pinned to exact versions and its `bun.lock` is committed. Leave it out of dependency updates.

Open the copy in `temp-test-projects/version-astro-5-legacy` (`bun run test-projects reset version-astro-5-legacy` puts it back), not this folder.

After changing `src/content/config.ts`, run `bun run astro sync` here and commit the regenerated `.astro/`.
