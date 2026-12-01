# Version: Astro 7

The same small site as the other `version-astro-*` projects, on the current Astro major, for checking a feature works on each supported version and comparing what Astro generates in `.astro/`. Its posts are based on the ones in Astro's `blog` template (MIT licence), including its dates written as `'Jul 08 2022'` and an MDX import halfway down a post.

Open the copy in `temp-test-projects/version-astro-7` (`bun run test-projects reset version-astro-7` puts it back), not this folder.

- `blog`: a `glob()` collection whose schema has a bit of everything: lengths, dates, a boolean, an enum with a default, an image, a list, a reference and a list of references, a nested object, and nullable fields. Three posts, one a draft in MDX using `src/components/mdx/Note.astro`.
- `authors`: a `file()` collection the posts reference.

Its `src/content.config.ts` and content are the same in `version-astro-5` and `version-astro-6`, so keep them in step. Use only what every one of those Astro versions accepts: Astro 5 has Zod 3, so `z.string().url()` rather than `z.url()`.

This one tracks the current Astro major: update it like any other test project. When Astro 8 comes out, copy it to a frozen `version-astro-7` with exact versions (as `version-astro-6` is), and update this one to become `version-astro-8`.

After changing `src/content.config.ts`, run `bun run astro sync` here and commit the regenerated `.astro/`.
