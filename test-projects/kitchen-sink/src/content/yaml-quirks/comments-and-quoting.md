---
# A comment above everything
title: "Comments, quotes and words YAML could misread" # a comment after a value
description: 'Single quotes, with an apostrophe: it''s escaped by doubling it'

# A blank line and a comment between fields
pubDate: 2026-08-01
draft: false
tags: [plain, "double quoted", 'single quoted']
# Fields below aren't in the schema, so they're shown at the bottom
answer: no
switch: on
looksLikeANumber: '1.5'
looksLikeABoolean: "true"
looksLikeNull: 'null'
looksLikeADate: '2024-01-15'
colon: "Time: 10:30"
hash: "Not # a comment"
---

Comments, every kind of quoting, and plain words YAML used to read as something else. Good for testing that editing one field leaves the rest exactly as written, comments included, and that values like `yes`, `on`, `1.5` and `null` stay text.

In YAML 1.2, which Astro and AE both read, `no` and `on` are text, not booleans. The quoted values would be numbers, booleans, nulls and dates without their quotes, so AE has to keep them quoted when it writes them back.
