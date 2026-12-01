---
title: The same field twice
pubDate: 2026-03-04
title: A second title
---

`title` appears twice. That's not valid YAML for Astro, which fails the build, so AE treats it as frontmatter it can't read. Good for testing that error.

Astro would refuse this file, so its name starts with `_` and the collection's pattern skips it. AE lists it, dimmed, when Show files Astro skips is on in the collection's settings.
