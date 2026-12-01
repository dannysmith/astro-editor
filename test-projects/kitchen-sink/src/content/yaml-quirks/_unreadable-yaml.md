---
title: "Frontmatter that can't be read
pubDate: 2026-03-03
tags:
  - indented
 - wrongly
---

The YAML isn't valid: the title's quote is never closed and a list item is indented wrongly. Good for testing that AE says it can't read the frontmatter, shows the error with its line number, lets you edit the body, and writes the broken frontmatter back exactly as it was.

Astro would refuse this file, so its name starts with `_` and the collection's pattern skips it. AE lists it, dimmed, when Show files Astro skips is on in the collection's settings.
