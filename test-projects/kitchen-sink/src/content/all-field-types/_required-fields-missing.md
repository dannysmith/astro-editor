---
subtitle: No title, no date, and a location without its name
location:
  address:
    city: Brixton
workshop:
  tools:
    - Truing stand
---

The required `title` and `pubDate` are missing, and so are the required fields inside `location` and `workshop`, which are set without them. Good for testing how AE marks required fields that are empty.

Astro would refuse this file, so its name starts with `_` and the collection's pattern skips it. AE lists it, dimmed, when Show files Astro skips is on in the collection's settings.
