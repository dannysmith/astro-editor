# Version: Astro 6

The same small site as the other `version-astro-*` projects, frozen on Astro 6.4.8, the last Astro 6 release. For checking a feature still works on Astro 6 and comparing what it generates in `.astro/` with the other versions: 6 and 7 generate identical JSON schemas, so this mostly matters for differences in Astro itself.

**Never upgrade it.** Its dependencies are pinned to exact versions and its `bun.lock` is committed. Leave it out of dependency updates.

Its `src/content.config.ts` and content are kept the same as `version-astro-7`'s; its README describes them.
