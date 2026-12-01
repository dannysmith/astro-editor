+++
title = "Frontmatter in TOML"
pubDate = 2026-03-05
+++

The frontmatter is TOML, between `+++` lines, which AE doesn't read. Good for testing that AE leaves it alone and shows the file without fields.

Its name starts with `_`, so the collection's pattern skips it whichever way Astro reads it. AE lists it, dimmed, when Show files Astro skips is on in the collection's settings.
