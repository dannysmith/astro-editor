# Version: Astro 7

The same small site as the other `version-astro-*` projects, on the current Astro major, for checking a feature works on each supported version and comparing what Astro generates in `.astro/`. Its posts are based on the ones in Astro's `blog` template (MIT licence), including its dates written as `'Jul 08 2022'` and an MDX import halfway down a post.

- `blog`: a `glob()` collection whose schema has a bit of everything: lengths, dates, a boolean, an enum with a default, an image, a list, a reference and a list of references, a nested object, and nullable fields. Three posts, one a draft in MDX using `src/components/mdx/Note.astro`.
- `authors`: a `file()` collection the posts reference.

Its `src/content.config.ts` and content are the same in `version-astro-5` and `version-astro-6`, so keep them in step. Use only what every one of those Astro versions accepts: Astro 5 has Zod 3, so `z.string().url()` rather than `z.url()`.

This one tracks the current Astro major: update it like any other test project. When Astro 8 comes out:

1. Copy this folder to `version-astro-8`, and upgrade that one.
2. Freeze this one: pin its dependencies to exact versions (as `version-astro-6`'s are), and replace these steps with the "Never upgrade it" note the frozen projects have.
3. Add it to the frozen projects in `test-projects/README.md` and `FROZEN_PROJECTS` in `scripts/lib/test-projects.ts`, and point the other version READMEs at `version-astro-8`.
