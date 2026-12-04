---
title: Values of the wrong type
pubDate: next Tuesday
status: abandoned
priority: high
price: -20
rating: five
weightKg: 75
draft: yes please
website: not a URL
tags: just-one-string
measurements:
  - wide
  - 28
coordinates:
  - 51.46
embed:
  kind: podcast
  url: https://example.com
author: nobody-by-this-id
---

Every value here has the wrong type or breaks its field's rules: a date that isn't one, an enum value the schema doesn't list, words in number fields, a number out of range, a string where a list belongs, a tuple one item short and a reference to an author who doesn't exist. Good for testing what AE shows for each, and that it leaves values it can't use alone rather than losing them.

Astro would refuse this file, so its name starts with `_` and the collection's pattern skips it. AE lists it, dimmed, when Show files Astro skips is on in the collection's settings.
