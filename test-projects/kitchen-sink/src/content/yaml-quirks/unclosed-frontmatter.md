---
title: This line is in the body

The opening `---` is never closed, so this file has no frontmatter: Astro and AE both read the `---` as a horizontal rule in the body and the line after it as text. Good for testing that AE doesn't mistake it for frontmatter or try to save fields into it.
