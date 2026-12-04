---
title: Fields the schema doesn't know about
pubDate: 2026-07-12
legacyId: 4821
oldTags:
  - from-the-wordpress-site
  - imported
seo: { noindex: true, canonical: https://example.com/old-post }
redirects:
  - from: /2019/old-post
    status: 301
  - from: /blog/old-post
    status: 302
defaults: &workshop
  room: Back workshop
  tools: shared
saturday:
  <<: *workshop
  opens: '10:00'
wednesday: *workshop
---

Keys the schema doesn't define: a number, a list, an object written inline, a list of objects, and an anchor with an alias and a `<<` merge key. Good for testing that AE keeps fields it has no schema for, shows them below the schema's fields, and never rewrites them unless they're edited.

An object written inline, like `seo`, and a list of objects, like `redirects`, are rewritten as a whole when something in them changes.
