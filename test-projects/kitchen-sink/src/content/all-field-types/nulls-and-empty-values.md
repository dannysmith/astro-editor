---
title: Nulls and empty values
pubDate: 2026-09-30
tags: []
measurements: []
gallery: []
reviewStatus: null
keywords: null
scores: null
pinned: null
replacedBy: null
sponsor: null
location:
  name: ""
  openingHours: []
---

The nullable and nullish fields are set to `null`, and the arrays are set but empty. The required `location.name` is an empty string, which Astro accepts but AE shows as missing. Good for testing how AE shows a field that's present but holds nothing, and what it writes when you give one a value or clear it again.
