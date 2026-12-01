---
title: Multi-line text in block strings
description: |
  A literal block keeps its line breaks.
  This is the second line.

  And this comes after a blank line.
pubDate: 2026-06-20
summary: >
  A folded block joins its lines
  into one paragraph, so this reads
  as a single long line.
footnote: |-
  The dash strips the final line break.
---

Text written as `|` literal blocks and `>` folded blocks, one with `|-` to strip the final line break. Good for testing multi-line fields: AE writes multi-line text as a `|` block, so edit `description` and check the others don't change.
