# Version: Astro 5

The same small site as the other `version-astro-*` projects, frozen on Astro 5.18.2, the last Astro 5 release. For checking a feature still works on Astro 5 and comparing what it generates in `.astro/` with the other versions: its JSON schemas are draft-07 with everything under `definitions` (Zod 3), where 6 and 7 write flat 2020-12 schemas (Zod 4).

**Never upgrade it.** Its dependencies are pinned to exact versions and its `bun.lock` is committed. Leave it out of dependency updates.

Open the copy in `temp-test-projects/version-astro-5` (`bun run test-projects reset version-astro-5` puts it back), not this folder.

Its `src/content.config.ts` and content are kept the same as `version-astro-7`'s; its README describes them. After changing `src/content.config.ts`, run `bun run astro sync` here and commit the regenerated `.astro/`.
