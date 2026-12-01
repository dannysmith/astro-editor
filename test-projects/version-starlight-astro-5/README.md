# Version: Starlight on Astro 5

Starlight's own template as it was at 0.37.7, the last Starlight release for Astro 5, frozen on Astro 5.18.2. For checking Astro Editor works with an older Starlight site.

It's the template unchanged (including its sidebar config with a labelled `autogenerate` group, which Starlight 0.39 removed), plus `reference/components.mdx`: Starlight's components and icons in use, with a `sidebar.order`.

Astro Editor's list of Starlight's components and icons comes from whichever Starlight release it was last generated from, so it may offer a prop or icon this version doesn't have. That's expected; this project is where it shows.

**Never upgrade it.** Its dependencies are pinned to exact versions and its `bun.lock` is committed. Leave it out of dependency updates.

Open the copy in `temp-test-projects/version-starlight-astro-5` (`bun run test-projects reset version-starlight-astro-5` puts it back), not this folder.
